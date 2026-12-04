import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildJournalOrderSql } from './journal-order-sql.js';

const scope = {
  accountKey: 41, companyKey: 18, allHoldingCompanies: false, withSubAccounts: true,
  includeInternal: false, dateBegin: '2025-01-01', dateEnd: '2025-12-31',
};

it('uses the focused entry keys and does not group a period total by day', () => {
  const sql = buildJournalOrderSql(scope, [41, 42], 'NONE');
  assert.match(sql, /e\.accountkey IN \(41, 42\)/);
  assert.match(sql, /e\.entrydate < DATE '2026-01-01'/);
  assert.match(sql, /GROUP BY e\.accountkey, ce\.accountkey/);
  assert.match(sql, /operation\.isinternal = 1/);
  assert.doesNotMatch(sql, /v_entry_pairs/);
});

it('pushes monthly grouping into SQL and respects explicit internal movements', () => {
  const sql = buildJournalOrderSql({ ...scope, includeInternal: true }, [41], 'MONTH');
  assert.match(sql, /DATEADD\(1 - EXTRACT\(DAY FROM e\.entrydate\)/);
  assert.match(sql, /GROUP BY 1, e\.accountkey, ce\.accountkey/);
  assert.doesNotMatch(sql, /isinternal/);
});
