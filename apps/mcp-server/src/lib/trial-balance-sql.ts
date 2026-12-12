import { companyPredicate, vAccountsCte } from '@mcp-nexus/accounting-sql';
import { gedeminNonInternalMovement } from './account-review-sql.js';
import { nextSaldoDate } from './saldo-date.js';

type TrialScope = {
  accountKey: number;
  companyKey: number;
  allHoldingCompanies: boolean;
  includeInternal: boolean;
  dateBegin: string;
  dateEnd: string;
};

export type ExpandedAccountGroup = { accountKeys: number[]; fields: string[] };

/** Match the turnover columns of the trial balance without reconstructing either balance. */
function periodMovements(args: TrialScope, accountRestriction = ''): string {
  const internalFilter = args.includeInternal ? '' : `AND ${gedeminNonInternalMovement('e')}`;
  return `SELECT e.accountkey, SUM(e.debitncu) AS debit, SUM(e.creditncu) AS credit
  FROM ac_entry e
  WHERE e.entrydate >= DATE '${args.dateBegin}' AND e.entrydate < DATE '${nextSaldoDate(args.dateEnd)}'
    AND ${companyPredicate('e', args)}
    ${accountRestriction}
    ${internalFilter}
  GROUP BY e.accountkey`;
}

export function buildAccountTurnoversSql(args: TrialScope): string {
  return `WITH ${vAccountsCte({ chartRootId: args.accountKey })},
turns AS (
  ${periodMovements(args)}
)
SELECT a.id AS account_id, a.alias AS account_alias, a.name AS account_name, a.offbalance,
  CAST(t.debit AS VARCHAR(40)) AS debit, CAST(t.credit AS VARCHAR(40)) AS credit
FROM turns t JOIN v_accounts a ON a.id = t.accountkey
WHERE t.debit <> 0 OR t.credit <> 0
ORDER BY a.alias, a.id`;
}

export function trialBalanceAnalyticsSql(accountKey: number): string {
  return `WITH ${vAccountsCte({ chartRootId: accountKey })}
SELECT a.id AS accountkey, rf.fieldname
FROM v_accounts a
LEFT JOIN ac_accanalyticsext aa ON aa.accountkey = a.id AND a.activity = 'B'
LEFT JOIN at_relation_fields rf ON rf.id = aa.valuekey
ORDER BY 1, 2`;
}

export function groupExpandedAccounts(rows: unknown[]): { accountKeys: number[]; expandedGroups: ExpandedAccountGroup[] } {
  const accounts = new Map<number, string[]>();
  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const id = Number(row.ACCOUNTKEY ?? row.accountkey);
    const rawField = row.FIELDNAME ?? row.fieldname;
    const field = rawField == null ? null : String(rawField).trim().toUpperCase();
    if (!Number.isSafeInteger(id) || id <= 0 || (field !== null && !/^[A-Z_][A-Z0-9_$]*$/.test(field))) {
      throw new Error('Unsupported trial balance analytics metadata');
    }
    const fields = accounts.get(id) ?? [];
    if (field !== null) fields.push(field);
    accounts.set(id, fields);
  }
  const groups = new Map<string, ExpandedAccountGroup>();
  for (const [id, fields] of accounts) {
    if (!fields.length) continue;
    const ordered = [...new Set(fields)].sort();
    const key = ordered.join(',');
    const group = groups.get(key) ?? { accountKeys: [], fields: ordered };
    group.accountKeys.push(id);
    groups.set(key, group);
  }
  return { accountKeys: [...accounts.keys()], expandedGroups: [...groups.values()] };
}

export function buildHistoricalTrialBalanceSql(
  args: TrialScope,
  closeDate: string,
  scope: ReturnType<typeof groupExpandedAccounts>
): string {
  const endExclusive = nextSaldoDate(args.dateEnd);
  const entryCompany = companyPredicate('e', args);
  const balanceCompany = companyPredicate('b', args);
  const { accountKeys, expandedGroups } = scope;
  const keys = accountKeys.join(', ') || 'NULL';
  const expandedKeys = expandedGroups.flatMap((group) => group.accountKeys).join(', ') || 'NULL';
  const accountsByField = new Map<string, number[]>();
  for (const group of expandedGroups) {
    for (const field of group.fields) {
      accountsByField.set(field, [...(accountsByField.get(field) ?? []), ...group.accountKeys]);
    }
  }
  const separateCompanies = args.allHoldingCompanies && expandedGroups.length > 0;
  const analyticsKeys = (alias: string) => [
    ...(separateCompanies ? [
      `CASE WHEN ${alias}.accountkey IN (${expandedKeys}) THEN ${alias}.companykey END AS account_company`,
    ] : []),
    ...[...accountsByField].map(([field, ids], i) =>
      `CASE WHEN ${alias}.accountkey IN (${ids.join(', ')}) THEN ${alias}.${field} END AS analytics_${i}`),
  ].map((column) => `, ${column}`).join('');
  const balanceFields = [
    'accountkey',
    ...(separateCompanies ? ['account_company'] : []),
    ...[...accountsByField.keys()].map((_, i) => `analytics_${i}`),
  ];
  const positionKeys = balanceFields.map((_, i) => i + 1).join(', ');
  const balanceGrain = balanceFields.join(', ');
  const sideSums = (name: string) => `SUM(CASE WHEN ${name} > 0 THEN ${name} ELSE 0 END),
    SUM(CASE WHEN ${name} < 0 THEN -${name} ELSE 0 END)`;
  // For a whole chart the date scan is cheaper than an account index lookup
  // for every posting. Apply the chart restriction to the aggregated account IDs.
  const wideChart = accountKeys.length >= 100;
  const accountRestriction = (alias: string) => wideChart ? '' : `AND ${alias}.accountkey IN (${keys})`;
  // Keep the historical sorts bounded and use one constant sign per cutoff
  // window. The outer grouping combines the partial sums before splitting sides.
  const edges = new Set([args.dateBegin, endExclusive, closeDate]);
  const sortedEdges = [...edges].sort();
  for (let year = Number(sortedEdges[0].slice(0, 4)); year <= Number(sortedEdges.at(-1)!.slice(0, 4)); year++) {
    for (const month of ['01', '07']) {
      const date = `${String(year).padStart(4, '0')}-${month}-01`;
      if (date > sortedEdges[0] && date < sortedEdges.at(-1)!) edges.add(date);
    }
  }
  const points = [...edges].sort();
  const adjustmentParts = points.slice(0, -1).map((from, i) => {
    const until = points[i + 1];
    const movement = (cutoff: string) => {
      const sign = Number(from < cutoff) - Number(from < closeDate);
      return sign === 0 ? '0' : `${sign < 0 ? '-' : ''}SUM(e.debitncu - e.creditncu)`;
    };
    return `UNION ALL
  SELECT e.accountkey${analyticsKeys('e')}, ${movement(args.dateBegin)}, ${movement(endExclusive)}
  FROM ac_entry e WHERE ${entryCompany} ${accountRestriction('e')}
    AND e.entrydate >= DATE '${from}' AND e.entrydate < DATE '${until}'
  GROUP BY ${positionKeys}`;
  });

  return `WITH balance_parts AS (
  SELECT b.accountkey${analyticsKeys('b')}, SUM(b.debitncu - b.creditncu) AS opening,
    SUM(b.debitncu - b.creditncu) AS closing
  FROM ac_entry_balance b WHERE ${balanceCompany} ${accountRestriction('b')}
  GROUP BY ${positionKeys}
  ${adjustmentParts.join('\n')}
),
balances (accountkey, begin_debit, begin_credit, end_debit, end_credit, expanded) AS (
  SELECT accountkey, ${sideSums('opening')}, ${sideSums('closing')},
    CASE WHEN accountkey IN (${expandedKeys}) THEN 1 ELSE 0 END
  FROM (
    SELECT accountkey, SUM(opening) AS opening, SUM(closing) AS closing
    FROM balance_parts GROUP BY ${balanceGrain}
  ) grouped GROUP BY accountkey
),
turns AS (
  ${periodMovements(args, accountRestriction('e'))}
),
totals AS (
  SELECT accountkey, SUM(COALESCE(begin_debit, 0)) AS begin_debit, SUM(COALESCE(begin_credit, 0)) AS begin_credit,
    SUM(COALESCE(debit, 0)) AS debit, SUM(COALESCE(credit, 0)) AS credit,
    SUM(COALESCE(end_debit, 0)) AS end_debit, SUM(COALESCE(end_credit, 0)) AS end_credit,
    MAX(expanded) AS expanded,
    SUM(COALESCE(begin_debit, 0) - COALESCE(begin_credit, 0) + COALESCE(debit, 0) - COALESCE(credit, 0)) AS net
  FROM (
    SELECT accountkey, begin_debit, begin_credit, end_debit, end_credit, expanded, 0 AS debit, 0 AS credit FROM balances
    UNION ALL
    SELECT accountkey, 0, 0, 0, 0, 0, debit, credit FROM turns
  ) movement GROUP BY accountkey
)
SELECT a.alias AS account_alias, a.name AS account_name, a.id AS account_id, a.offbalance,
  CAST(CAST(begin_debit AS NUMERIC(18,4)) AS VARCHAR(40)) AS begin_debit,
  CAST(CAST(begin_credit AS NUMERIC(18,4)) AS VARCHAR(40)) AS begin_credit,
  CAST(CAST(debit AS NUMERIC(18,4)) AS VARCHAR(40)) AS debit,
  CAST(CAST(credit AS NUMERIC(18,4)) AS VARCHAR(40)) AS credit,
  CAST(CAST(CASE WHEN expanded = 1 THEN end_debit WHEN net > 0 THEN net ELSE 0 END AS NUMERIC(18,4)) AS VARCHAR(40)) AS end_debit,
  CAST(CAST(CASE WHEN expanded = 1 THEN end_credit WHEN net < 0 THEN -net ELSE 0 END AS NUMERIC(18,4)) AS VARCHAR(40)) AS end_credit
FROM totals t JOIN ac_account a ON a.id = t.accountkey
WHERE t.accountkey IN (${keys})
  AND (begin_debit <> 0 OR begin_credit <> 0 OR debit <> 0 OR credit <> 0 OR end_debit <> 0 OR end_credit <> 0)
ORDER BY 1`;
}
