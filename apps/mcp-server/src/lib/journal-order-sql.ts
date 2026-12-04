import { companyPredicate } from '@mcp-nexus/accounting-sql';
import { gedeminNonInternalMovement, type AccountReviewScope } from './account-review-sql.js';
import { nextSaldoDate } from './saldo-date.js';

export type JournalGrouping = 'ENTRYDATE' | 'MONTH' | 'NONE';

export function journalAccountKeysSql(scope: Pick<AccountReviewScope, 'accountKey' | 'withSubAccounts'>) {
  const restriction = scope.withSubAccounts
    ? 'a.lb >= root.lb AND a.rb <= root.rb'
    : 'a.id = root.id';
  return `SELECT a.id FROM ac_account a JOIN ac_account root ON root.id = ${scope.accountKey}
    WHERE ${restriction}`;
}

/** Drive the join from entries on the requested branch and aggregate at the requested grain. */
export function buildJournalOrderSql(
  args: AccountReviewScope,
  accountKeys: number[],
  groupBy: JournalGrouping
): string {
  const dateExpression = groupBy === 'NONE'
    ? 'CAST(NULL AS DATE)'
    : groupBy === 'MONTH'
      ? 'DATEADD(1 - EXTRACT(DAY FROM e.entrydate) DAY TO CAST(e.entrydate AS DATE))'
      : 'CAST(e.entrydate AS DATE)';
  const groupByDate = groupBy === 'NONE' ? '' : '1, ';
  return `WITH turns AS (
    SELECT ${dateExpression} AS entrydate, e.accountkey, ce.accountkey AS corrkey,
      SUM(CASE WHEN ce.issimple = 0 THEN ce.creditncu ELSE e.debitncu END) AS debit,
      SUM(CASE WHEN ce.issimple = 0 THEN ce.debitncu ELSE e.creditncu END) AS credit
    FROM ac_entry e
    LEFT JOIN ac_entry ce ON ce.recordkey = e.recordkey
      AND ce.accountpart = CASE e.accountpart WHEN 'D' THEN 'C' WHEN 'C' THEN 'D' END
    WHERE e.accountkey IN (${accountKeys.join(', ') || 'NULL'})
      AND e.entrydate >= DATE '${args.dateBegin}' AND e.entrydate < DATE '${nextSaldoDate(args.dateEnd)}'
      AND ${companyPredicate('e', args)}
      ${args.includeInternal ? '' : `AND ${gedeminNonInternalMovement('e')}`}
    GROUP BY ${groupByDate}e.accountkey, ce.accountkey
  )
  SELECT t.entrydate, a.alias, ca.alias AS corr_alias,
    CAST(CAST(t.debit AS NUMERIC(18,4)) AS VARCHAR(40)) AS ncu_debit,
    CAST(CAST(t.credit AS NUMERIC(18,4)) AS VARCHAR(40)) AS ncu_credit
  FROM turns t
  JOIN ac_account a ON a.id = t.accountkey
  LEFT JOIN ac_account ca ON ca.id = t.corrkey
  WHERE t.debit <> 0 OR t.credit <> 0
  ORDER BY 1, 2, 3`;
}
