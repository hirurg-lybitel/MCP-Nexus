import { companyPredicate } from '@mcp-nexus/accounting-sql';
import { gedeminNonInternalMovement } from './account-review-sql.js';
import { nextSaldoDate } from './saldo-date.js';

export type Period = { dateBegin: string; dateEnd: string };

export type TurnoverScope = {
  accountKeys: number[];
  companyKey: number;
  allHoldingCompanies: boolean;
  includeInternal: boolean;
  side: 'debit' | 'credit';
  baseline: Period;
  comparison: Period;
};

export function inPeriod(period: Period) {
  return `e.entrydate >= DATE '${period.dateBegin}' AND e.entrydate < DATE '${nextSaldoDate(period.dateEnd)}'`;
}

export function movementFilter(scope: TurnoverScope) {
  return `e.accountkey IN (${scope.accountKeys.join(', ')})
    AND ${companyPredicate('e', scope)}
    AND e.accountpart = '${scope.side === 'debit' ? 'D' : 'C'}'
    AND ((${inPeriod(scope.baseline)}) OR (${inPeriod(scope.comparison)}))
    ${scope.includeInternal ? '' : `AND ${gedeminNonInternalMovement('e')}`}`;
}

// fieldName comes only from validated AC_ENTRY metadata.
export function analyticsValueSampleSql(scope: TurnoverScope, fieldName: string) {
  return `SELECT FIRST 1 CAST(e."${fieldName}" AS VARCHAR(255)) AS EXAMPLE_VALUE
FROM ac_entry e
WHERE e."${fieldName}" IS NOT NULL AND ${movementFilter(scope)}`;
}

export function compareAnalyticsTurnoversSql(scope: TurnoverScope, fieldName: string, limit: number) {
  const amount = scope.side === 'debit' ? 'e.debitncu' : 'e.creditncu';
  return `WITH amounts AS (
  SELECT e."${fieldName}" AS article,
    SUM(CASE WHEN ${inPeriod(scope.baseline)} THEN ${amount} ELSE 0 END) AS base_amt,
    SUM(CASE WHEN ${inPeriod(scope.comparison)} THEN ${amount} ELSE 0 END) AS comp_amt
  FROM ac_entry e
  WHERE ${movementFilter(scope)}
  GROUP BY e."${fieldName}"
), totals AS (
  SELECT COALESCE(SUM(base_amt), 0) AS base_amt, COALESCE(SUM(comp_amt), 0) AS comp_amt,
    COALESCE(SUM(CASE WHEN article IS NULL THEN base_amt ELSE 0 END), 0) AS base_unassigned,
    COALESCE(SUM(CASE WHEN article IS NULL THEN comp_amt ELSE 0 END), 0) AS comp_unassigned
  FROM amounts
), leaders AS (
  SELECT FIRST ${limit} article, base_amt, comp_amt, comp_amt - base_amt AS delta_amt
  FROM amounts
  WHERE article IS NOT NULL AND comp_amt > base_amt
  ORDER BY delta_amt DESC, article
)
SELECT CAST(l.article AS VARCHAR(255)) AS ARTICLE,
  CAST(l.base_amt AS VARCHAR(45)) AS BASE_AMT, CAST(l.comp_amt AS VARCHAR(45)) AS COMP_AMT,
  CAST(l.delta_amt AS VARCHAR(45)) AS DELTA_AMT,
  CAST(t.base_amt AS VARCHAR(45)) AS BASE_TOTAL, CAST(t.comp_amt AS VARCHAR(45)) AS COMP_TOTAL,
  CAST(t.base_unassigned AS VARCHAR(45)) AS BASE_UNASSIGNED,
  CAST(t.comp_unassigned AS VARCHAR(45)) AS COMP_UNASSIGNED
FROM totals t LEFT JOIN leaders l ON 1 = 1
ORDER BY l.delta_amt DESC, l.article`;
}
