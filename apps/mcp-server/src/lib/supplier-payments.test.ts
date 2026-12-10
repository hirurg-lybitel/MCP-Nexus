import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { bankAccountsForPayments, lastBankPaymentSql } from './supplier-payments.js';
import type { AccountMeta } from './account-names.js';

test('payment history includes bank children, excluding cash and off-balance copies', () => {
  const bank = { name: 'Расчетные счета', alias: '51', left: 2, right: 7, offbalance: 0 };
  const byId = new Map<number, AccountMeta>([[1, bank],
    [2, { ...bank, name: 'Банк', alias: '51.1', left: 3, right: 4 }],
    [3, { ...bank, offbalance: 1 }], [4, { ...bank, name: 'Касса', left: 8, right: 9 }]]);
  assert.deepEqual(bankAccountsForPayments({ byId, byAlias: new Map(), offbalanceByAlias: new Map() }).map(([id]) => id), [1, 2]);
});

test('requires a positive supplier debit and same-record, same-company positive bank credit', () => {
  const query = lastBankPaymentSql({ fieldName: 'USR$PARTNER', accountKeys: [12], companyKeys: [5, 6],
    bankKeys: [20, 21], contactIds: [88, 98], dateBegin: '2025-01-01', dateEnd: '2026-12-10' });
  for (const fragment of ['e.accountkey IN (12)', 'e.companykey IN (5, 6)', 'e.USR$PARTNER IN (88, 98)',
    "e.accountpart = 'D' AND e.debitncu > 0", "b.accountpart = 'C' AND b.creditncu > 0", 'b.recordkey = e.recordkey',
    'b.companykey = e.companykey', 'b.accountkey IN (20, 21)', "e.entrydate < DATE '2026-12-11'"]) assert.ok(query.includes(fragment), fragment);
});
