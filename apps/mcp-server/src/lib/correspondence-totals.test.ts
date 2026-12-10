import assert from 'node:assert/strict';
import { it } from 'node:test';
import { compareSettlementMonths, correspondenceTotals, groupCorrespondence, customerSettlementBasis, customerSettlementFlows, retainedEarningsClosing } from './correspondence-totals.js';

it('computes later minus earlier from two complete months using exact signed amounts', () => {
  const rows = [
    { month:'2024-02', customerSettlements:{salesNcu:'900719925474099.0001', paymentsNcu:'2.4999'} },
    { month:'2023-12', customerSettlements:{salesNcu:'900719925474099.0002', paymentsNcu:'1.4999'} },
  ];
  assert.deepEqual(compareSettlementMonths(rows, '2023-12-01', '2024-02-29'), {
    fromMonth:'2023-12', toMonth:'2024-02', salesChangeNcu:'-0.0001', paymentsChangeNcu:'1',
  });
  assert.equal(compareSettlementMonths(rows, '2023-12-02', '2024-02-29'), undefined);
  assert.equal(compareSettlementMonths(rows, '2023-12-01', '2024-02-28'), undefined);
  assert.equal(compareSettlementMonths(rows, '2024-01-01', '2024-02-29'), undefined);
});

it('includes every bank carrying the same correspondent before ranking', () => {
  const rows = ['7815310.74','29871028.11','266236.23','2020581.18'].map(ncuDebit => ({
    corrAlias: '62.1', corrAccountName: 'Расчёты за товар', ncuDebit, ncuCredit: '0',
  }));
  assert.equal(correspondenceTotals(rows)[0]?.ncuDebit, '39973156.26');
  const unrelated = { ...rows[0]!, corrAlias: '76', ncuCredit: '100' };
  const [total] = groupCorrespondence([...rows, unrelated], [{ label: 'Расчёты', accountKeys: [1], aliases: new Set(['62.1']) }]);
  assert.equal(total?.netDebitNcu, '39973156.26');
});

it('uses cash, FX, special accounts and transfers in transit for customer payments', () => {
  const aliases = [
    ['62', 'Расчеты с покупателями и заказчиками'],
    ['50','Касса'], ['51','Расчетный счет'], ['52','Валютный счет'], ['55','Специальные счета в банках'],
    ['57','Переводы в пути'], ['90.1','Выручка от реализации'], ['76','Прочие расчеты'],
  ];
  const byId = new Map(aliases.map(([alias, name], i) => [i+1, { alias: alias!, name: name!, offbalance: 0, left: i*2+1, right: i*2+2 }]));
  const basis = customerSettlementBasis({ byId, byAlias: new Map(), offbalanceByAlias: new Map() }, 1)!;
  const rows = ['3850','39977146.76','7731938.42','1262790','150','0','718051.8857'].map((ncuCredit, i) => ({
    corrAlias: aliases[i+1]![0]!, corrAccountName: '', ncuDebit: i === 5 ? '48364015.54' : '0', ncuCredit,
  }));
  const result = customerSettlementFlows(rows, basis);
  assert.equal(result.paymentsNcu, '48975875.18');
  assert.equal(result.salesNcu, '48364015.54');
  assert.deepEqual(result.cashAccounts, ['50','51','52','55','57']);
});

it('reports the signed closing movement, excluding other correspondents', () => {
  const result = retainedEarningsClosing('Прибыли и убытки', [
    { corrAlias:'84.4', corrAccountName:'Нераспределенная прибыль отчетного года', ncuDebit:'5000000', ncuCredit:'998964.3986' },
    { corrAlias:'90.9', corrAccountName:'Операционный результат', ncuDebit:'1', ncuCredit:'20000' },
  ]);
  assert.equal(result?.netTransferredNcu, '4001035.6014');
});
