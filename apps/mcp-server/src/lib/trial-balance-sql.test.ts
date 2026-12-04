import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildHistoricalTrialBalanceSql, groupExpandedAccounts } from './trial-balance-sql.js';

it('preserves the separate analytics grain for expanded accounts in historical OSV', () => {
  const scope = groupExpandedAccounts([
    { ACCOUNTKEY: 100, FIELDNAME: null },
    { ACCOUNTKEY: 101, FIELDNAME: 'USR$CUSTOMER' },
    { ACCOUNTKEY: 102, FIELDNAME: 'USR$CONTRACT' },
    { ACCOUNTKEY: 101, FIELDNAME: 'USR$CONTRACT' },
    { ACCOUNTKEY: 102, FIELDNAME: 'USR$CUSTOMER' },
  ]);
  assert.deepEqual(scope.accountKeys, [100, 101, 102]);
  assert.deepEqual(scope.expandedGroups, [{ accountKeys: [101, 102], fields: ['USR$CONTRACT', 'USR$CUSTOMER'] }]);
  const sql = buildHistoricalTrialBalanceSql({
    accountKey: 10, companyKey: 20, allHoldingCompanies: true, includeInternal: false,
    dateBegin: '2023-01-01', dateEnd: '2023-01-31',
  }, '2026-01-01', scope);
  assert.match(sql, /e\.entrydate < DATE '2023-02-01'/);
  assert.match(sql, /e\.entrydate < DATE '2026-01-01'/);
  assert.match(sql, /CASE WHEN e\.accountkey IN \(101, 102\) THEN e\.USR\$CONTRACT END AS analytics_0/);
  assert.match(sql, /GROUP BY accountkey, account_company, analytics_0, analytics_1/);
  assert.match(sql, /operation\.isinternal = 1/);
  assert.match(sql, /CAST\(CAST\(begin_debit AS NUMERIC\(18,4\)\) AS VARCHAR\(40\)\)/);
});
