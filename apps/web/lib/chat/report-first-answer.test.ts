import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simpleCoverageDate, reportRequirements } from './report-intent';
import { accountingReportViews, parseAccountingToolTable } from './parse-accounting-table';
import { documentCostSummary } from './document-cost-summary';
import { reportReceipt } from './report-receipt';

test('turnover uses the exact report totals and shows only movement columns', () => {
  const report = {
    companyName: 'Example', dateBegin: '2024-02-01', dateEnd: '2024-02-29',
    accountAliases: ['03'], rowCount: 1, totals: { debit: '123.4567', credit: '87.0001' },
    accounts: [{ ACCOUNT_ID: 501, ACCOUNT_NAME: 'Example', ACCOUNT_ALIAS: '03', DEBIT: '123.4567', CREDIT: '87.0001' }],
  };
  const table = parseAccountingToolTable('get_account_turnovers', report);
  assert.deepEqual(table?.columns.map(column => column.key), ['ACCOUNT_ALIAS', 'ACCOUNT_NAME', 'DEBIT', 'CREDIT']);
  const receipt = reportReceipt('get_account_turnovers', JSON.stringify(report), 'en');
  assert.match(receipt!, /Example · 03 · 2024-02-01 – 2024-02-29/);
  assert.match(receipt!, /Debit 123\.4567, credit 87\.0001/);
  assert.equal(reportReceipt('get_account_turnovers', JSON.stringify({ ...report, totals: {} }), 'en'), undefined);
});

test('direct coverage requires an unambiguous date, default scope and a single request', () => {
  const q = 'Хватает ли денег на расчётных счетах на 31.12.2025, чтобы закрыть все текущие долги поставщикам и по налогам/расчётам с бюджетом?';
  assert.equal(simpleCoverageDate(q), '2025-12-31');
  for (const other of [q.replace('31.12','31.02'), q.replace('долги','долги в евро'), q + ' И по зарплате?', q.replace('счетах','счетах ООО «А»')]) assert.equal(simpleCoverageDate(other), undefined);
  assert.ok(reportRequirements('Какая выручка и прибыль за 2024 год?').some(r => r.option === 'includeAnnualClosing'));
  assert.ok(!reportRequirements('Какая выручка и прибыль по счету 90 за 2024 год?').some(r => r.option === 'includeAnnualClosing'));
});

test('both journal rankings use their own report order and amount column', () => {
  const one={corrAlias:'01',corrAccountName:'One',ncuDebit:'7',ncuCredit:'40'};
  const two={corrAlias:'02',corrAccountName:'Two',ncuDebit:'13',ncuCredit:'2'};
  const raw=JSON.stringify({accountAlias:'51', rows:[{correspondence:[one,two],topDebit:[two,one],topCredit:[one,two]}]});
  const views=accountingReportViews('get_journal_order',raw,null,true);
  assert.equal(views.find(v=>v.suffix==='-topDebit')?.data.rows[0]?.corrAlias,'02');
  assert.equal(views.find(v=>v.suffix==='-topCredit')?.data.rows[0]?.corrAlias,'01');
  assert.equal(views.find(v=>v.suffix==='-topCredit')?.data.rows[0]?.ncuDebit,undefined);
});

test('cost unit values describe the matched unit group and item figures stay on their own line', () => {
  const p={dateBegin:'2025-01-01',dateEnd:'2025-01-31'};
  const raw=JSON.stringify({companyName:'Farm', accountLabels:['Production'], baseline:p, comparison:p,
    rows:[{analyticsValue:'7',analyticsName:'Materials',baselineNcu:'80',comparisonNcu:'125',differenceNcu:'45'}],
    documentEvidence:[{analyticsValue:'7',source:'materials',unit:'kg',matchedLines:{baselineQuantity:'40',comparisonQuantity:'50',quantityChange:'10',baselineValuePerUnit:'2',comparisonValuePerUnit:'2.5'},
      leadingItem:{name:'Item A',baselineQuantity:'0',comparisonQuantity:'5',baselineAmountNcu:'0',comparisonAmountNcu:'35'}}]});
  const text=documentCostSummary(raw,'en')!;
  assert.match(text,/this group per kg: 2 → 2.5/);
  assert.match(text,/Item A, 0 → 5 kg, amount 0 → 35/);
  assert.match(text,/actual physical output/);
});

test('an annual loss keeps its sign and is distinguished from the operating result', () => {
  const text=reportReceipt('get_account_analysis',JSON.stringify({companyName:'Firm',dateBegin:'2024-01-01',dateEnd:'2024-12-31',
    annualClosing:{accountAlias:'99',accounts:['84'],netTransferredNcu:'-2.25'},operatingSummary:{totalsByRoleNcu:{revenue:'100'},transferToProfitAndLossNcu:'21'}}),'en');
  assert.match(text!,/operating result 21.00, net profit \(loss\) -2.25/);
});

