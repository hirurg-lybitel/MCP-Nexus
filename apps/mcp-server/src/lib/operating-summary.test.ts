import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { AccountMeta, AccountNameIndex } from './account-names.js';
import { summarizeOperatingMovements } from './operating-summary.js';

it('uses named branches and excludes closing movements with arbitrary account codes', () => {
  const accounts: Array<[number, AccountMeta]> = [
    [1, { alias: 'A', name: 'Current activity', offbalance: 0, left: 1, right: 12 }],
    [2, { alias: 'A.2', name: 'Выручка', offbalance: 0, parent: 1, left: 2, right: 5 }],
    [3, { alias: 'A.2.1', name: 'Продукция', offbalance: 0, parent: 2, left: 3, right: 4 }],
    [4, { alias: 'A.4', name: 'Прибыль/убыток от реализации', offbalance: 0, parent: 1, left: 6, right: 7 }],
    [5, { alias: 'A.9', name: 'Себестоимость', offbalance: 0, parent: 1, left: 8, right: 9 }],
    [6, { alias: 'P', name: 'Прибыли и убытки', offbalance: 0, left: 13, right: 16 }],
    [7, { alias: 'P.1', name: 'Распределение', offbalance: 0, parent: 6, left: 14, right: 15 }],
  ];
  const index: AccountNameIndex = { byId: new Map(accounts), byAlias: new Map(), offbalanceByAlias: new Map() };
  const summary = summarizeOperatingMovements([1], index, [
    { alias: 'A.2.1', corrAlias: 'Customer', ncuDebit: '0', ncuCredit: '110.1234' },
    { alias: 'A.2.1', corrAlias: 'A.4', ncuDebit: '110.1234', ncuCredit: '0' },
    { alias: 'A.9', corrAlias: 'Inventory', ncuDebit: '80', ncuCredit: '0' },
    { alias: 'A.4', corrAlias: 'P.1', ncuDebit: '35.1234', ncuCredit: '5' },
  ]);
  assert.deepEqual(summary?.totalsByRoleNcu, { revenue: '110.1234', salesCost: '80' });
  assert.equal(summary?.transferToProfitAndLossNcu, '30.1234');
  assert.equal(summary?.branchRows[0]?.accountAlias, 'A.2');
});
