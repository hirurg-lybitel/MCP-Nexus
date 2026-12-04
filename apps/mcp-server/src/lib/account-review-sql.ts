import { companyPredicate } from '@mcp-nexus/accounting-sql';
import { balanceSnapshotWindow } from './balance-snapshot-date.js';

export type AccountReviewScope = {
  accountKey: number;
  companyKey: number;
  allHoldingCompanies: boolean;
  withSubAccounts: boolean;
  includeInternal: boolean;
  dateBegin: string;
  dateEnd: string;
};

/** Both sides inherit their transaction key from AC_RECORD in Gedemin. */
export function gedeminNonInternalMovement(entry: string): string {
  return `CASE WHEN ${entry}.transactionkey IN (SELECT tr.id FROM ac_transaction tr WHERE tr.isinternal = 1)
  THEN NOT EXISTS (
    SELECT 1
    FROM ac_entry other
    JOIN ac_transaction operation ON operation.id = other.transactionkey
    WHERE other.recordkey = ${entry}.recordkey
      AND other.accountpart = CASE ${entry}.accountpart WHEN 'D' THEN 'C' WHEN 'C' THEN 'D' END
      AND other.accountkey = ${entry}.accountkey
      AND operation.isinternal = 1
      AND other.creditncu = ${entry}.debitncu AND other.debitncu = ${entry}.creditncu
      AND other.creditcurr = ${entry}.debitcurr AND other.debitcurr = ${entry}.creditcurr
  ) ELSE TRUE END`;
}

export function accountReviewAccountsSql(
  args: Pick<AccountReviewScope, 'accountKey' | 'withSubAccounts'>,
  additionalAccounts: number[] = []
): string {
  const roots = [args.accountKey, ...additionalAccounts].join(', ');
  return args.withSubAccounts
    ? `SELECT DISTINCT a.id FROM ac_account a JOIN ac_account root ON root.id IN (${roots})
       WHERE a.lb >= root.lb AND a.rb <= root.rb AND a.accounttype IN ('A', 'S') AND a.id <> 300003`
    : `SELECT a.id FROM ac_account a WHERE a.id IN (${roots}) AND a.id <> 300003`;
}

export function buildAccountReviewSql(args: AccountReviewScope, closeDate: string, accountKeys: number[]): string {
  const { begin, end, from, until, opening, closing } = balanceSnapshotWindow(args.dateBegin, args.dateEnd, closeDate);
  const keys = accountKeys.length ? accountKeys.join(', ') : 'NULL';
  const entryCompany = companyPredicate('e', args);

  return `WITH turns AS (
  SELECT e.accountkey, ce.accountkey AS corrkey,
    SUM(CASE WHEN ce.issimple = 0 THEN ce.creditncu ELSE e.debitncu END) AS debit,
    SUM(CASE WHEN ce.issimple = 0 THEN ce.debitncu ELSE e.creditncu END) AS credit
  FROM ac_entry e
  LEFT JOIN ac_entry ce ON ce.recordkey = e.recordkey
    AND ce.accountpart = CASE e.accountpart WHEN 'D' THEN 'C' WHEN 'C' THEN 'D' END
  WHERE e.accountkey IN (${keys}) AND e.entrydate >= ${begin} AND e.entrydate < ${end}
    AND ${entryCompany}
    ${args.includeInternal ? '' : `AND ${gedeminNonInternalMovement('e')}`}
  GROUP BY e.accountkey, ce.accountkey
),
balance_parts AS (
  SELECT SUM(b.debitncu - b.creditncu) AS opening, SUM(b.debitncu - b.creditncu) AS closing
  FROM ac_entry_balance b WHERE b.accountkey IN (${keys}) AND ${companyPredicate('b', args)}
  UNION ALL
  SELECT ${opening}, ${closing}
  FROM ac_entry e
  WHERE e.accountkey IN (${keys}) AND e.entrydate >= ${from} AND e.entrydate < ${until} AND ${entryCompany}
)
SELECT 0 AS row_kind, CAST(NULL AS VARCHAR(20)) AS alias, CAST(NULL AS VARCHAR(20)) AS corralias,
  CAST(NULL AS VARCHAR(40)) AS ncu_debit, CAST(NULL AS VARCHAR(40)) AS ncu_credit,
  CAST(CAST(COALESCE(SUM(opening),0) AS NUMERIC(18,4)) AS VARCHAR(40)) AS opening,
  CAST(CAST(COALESCE(SUM(closing),0) AS NUMERIC(18,4)) AS VARCHAR(40)) AS closing FROM balance_parts
UNION ALL
SELECT 1, a.alias, ca.alias, CAST(CAST(t.debit AS NUMERIC(18,4)) AS VARCHAR(40)),
  CAST(CAST(t.credit AS NUMERIC(18,4)) AS VARCHAR(40)), NULL, NULL
FROM turns t JOIN ac_account a ON a.id = t.accountkey LEFT JOIN ac_account ca ON ca.id = t.corrkey
WHERE t.debit <> 0 OR t.credit <> 0
ORDER BY 1, 2, 3`;
}
