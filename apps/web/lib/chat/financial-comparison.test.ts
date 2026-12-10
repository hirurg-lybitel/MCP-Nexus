import assert from 'node:assert/strict';
import { test } from 'node:test';
import { financialComparisonIntent, FinancialComparison, previousCalendarPeriod } from './financial-comparison';

const cash = 'Как изменились остатки денег на расчётных счетах за последний месяц / квартал?';
const flows = 'Сравни обороты по 62 за ноябрь и декабрь 2025: отгрузка vs оплаты.';

test('closed periods use the opening snapshot and calendar end, including leap days and year boundaries', () => {
  assert.deepEqual(previousCalendarPeriod('2024-03-31', 1), {begin:'2024-02-01',end:'2024-02-29',opening:'2024-01-31'});
  assert.deepEqual(previousCalendarPeriod('2026-01-01', 3), {begin:'2025-10-01',end:'2025-12-31',opening:'2025-09-30'});
  const request = new FinancialComparison(financialComparisonIntent(cash, '2026-12-10')!, 'ru');
  const call = { id:'first',type:'function' as const,function:{name:'get_balance',arguments:JSON.stringify({companyKey:8,accountKey:9,dateEnd:'2026-12-10'})}};
  const calls = request.bindCalls([call,call]);
  assert.equal(new Set(calls.map(c=>c.id)).size,2);
  assert.deepEqual(calls.map(c=>JSON.parse(c.function.arguments)), [
    {companyKey:8,accountKey:9,summaryOnly:true,compareFrom:'2026-10-31',dateEnd:'2026-11-30'},
    {companyKey:8,accountKey:9,summaryOnly:true,compareFrom:'2026-06-30',dateEnd:'2026-09-30'},
  ]);
  const capture = (dateBegin:string,dateEnd:string,companyKey:number) => request.capture('get_balance', JSON.stringify({
    companyKey,accountKey:9,accountAlias:'51',fieldName:'ACCOUNTKEY',
    comparison:{dateBegin,dateEnd,previous:{simpleNcu:'1'},current:{simpleNcu:'1'},change:{simpleNcu:'0'}},
  }));
  capture('2026-10-31','2026-11-30',8);
  capture('2026-06-30','2026-09-30',10);
  assert.equal(request.result,undefined);
  capture('2026-10-31','2026-11-30',10);
  assert.match(request.result ?? '',/2026-07-01 — 2026-09-30/);
});

test('renders signed report changes in chronological order independently of the order of the rows or words', () => {
  const request = new FinancialComparison(financialComparisonIntent(flows.replace('ноябрь и декабрь','декабрь и ноябрь'),'2026-12-10')!,'ru');
  const rows = ['2025-12','2025-11'].map(month=>({month,ncuDebit:'7',ncuCredit:'8',customerSettlements:{
    salesNcu:month.endsWith('12')?'0':'1',paymentsNcu:'2',paymentsMinusSalesNcu:month.endsWith('12')?'2':'1',
  }}));
  const report = {companyKey:8,accountKey:9,accountAlias:'62',dateBegin:'2025-11-01',dateEnd:'2025-12-31',groupBy:'MONTH',rows,
    settlementComparison:{fromMonth:'2025-11',toMonth:'2025-12',salesChangeNcu:'-1',paymentsChangeNcu:'0'}};
  request.capture('get_journal_order', JSON.stringify(report));
  assert.match(request.result ?? '', /ноябрь 2025 г\. → декабрь 2025 г\./);
  assert.match(request.result ?? '',/отгрузка: \*\*снижение \(-1,00\)\*\*, оплаты: \*\*без изменений \(0,00\)\*\*/);
});

test('keeps additional questions and explicit rolling or noncalendar periods in the general conversation', () => {
  for (const other of [cash.replace('последний месяц / квартал','последние 30 дней'),cash + ' Почему?',
    cash.replace('квартал','финансовый квартал'),flows + ' Дай рекомендации.',flows.replace('ноябрь и декабрь','1–15 декабря')]) {
    assert.equal(financialComparisonIntent(other,'2026-12-10'),undefined);
  }
  assert.deepEqual(financialComparisonIntent(flows.replace('ноябрь и декабрь 2025','декабрь 2024 и январь 2025'),'2026-12-10'),
    {kind:'settlements',account:'62',months:['2024-12','2025-01']});
});
