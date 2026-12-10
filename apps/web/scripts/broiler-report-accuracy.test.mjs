import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

// Opt in with the MCP URL of the Broiler reference dataset and MCP_API_KEY.
const endpoint = process.env.BROILER_ACCURACY_TEST_URL;
describe('Broiler accounting reports through the web client SDK', { skip: !endpoint }, () => {
  const client = new Client({ name: 'broiler-report-regression', version: '1' });
  let chart;
  const december = { dateBegin: '2025-12-01', dateEnd: '2025-12-31' };

  async function report(name, args) {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 240_000 });
    const data = result.structuredContent;
    assert.ok(data && !result.isError, data?.code || name);
    return data;
  }
  function account(alias) {
    const row = chart.accounts.find(item => item.alias === alias && !item.offbalance);
    assert.ok(row, 'Expected balance-sheet account ' + alias);
    return row.id;
  }
  before(async () => {
    assert.ok(process.env.MCP_API_KEY, 'Set MCP_API_KEY for the test endpoint');
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { authorization: 'Bearer ' + process.env.MCP_API_KEY } },
    }));
    await client.listTools(); // Enable the same output-schema validation used by the browser.
    chart = await report('get_chart_of_accounts', { includeGroups: true });
    assert.match(chart.companyName, /Витебская бройлерная птицефабрика/i);
  });
  after(async () => { await client.close(); });

  it('reconciles all six monthly rows and the exact period totals for account 51', async () => {
    const value = await report('get_journal_order', { accountKey: account('51'), groupBy: 'MONTH',
      dateBegin: '2026-01-01', dateEnd: '2026-06-30' });
    assert.deepEqual(value.rows.map(r => [r.month,r.ncuDebit,r.ncuCredit]), [
      ['2026-01','61646290.44','61536596.67'], ['2026-02','70581107.93','74511348.13'],
      ['2026-03','78388988.45','76868343.06'], ['2026-04','74346068.93','75441642.48'],
      ['2026-05','86310582.501','83876858.8'], ['2026-06','100927150.45','102003246.8'],
    ]);
    assert.deepEqual(value.periodTotals, { ncuDebit:'472200188.701', ncuCredit:'474238035.94', netDebitNcu:'-2037847.239' });
  });
  it('includes all four banks carrying customer receipts', async () => {
    const value = await report('get_account_analysis', { ...december, accountKey: account('51') });
    const banks = value.rows.filter(r => r.corrAlias === '62.1' && r.ncuDebit !== '0').map(r => r.alias).sort();
    assert.deepEqual(banks, ['51.2','51.4','51.7','51.8']);
    assert.equal(value.correspondenceTotals.find(r => r.corrAlias === '62.1')?.ncuDebit, '39973156.26');
  });
  it('distinguishes sales and payments from gross account turnover in both months', async () => {
    const value = await report('get_journal_order', { accountKey: account('62'), groupBy: 'MONTH',
      dateBegin: '2025-11-01', dateEnd: december.dateEnd });
    assert.deepEqual(value.rows.map(r => [r.ncuDebit,r.ncuCredit,r.customerSettlements.salesNcu,r.customerSettlements.paymentsNcu]), [
      ['42797835.5112','38369811.0876','40361351.37','37510728.75'],
      ['48718639.3688','49693927.0657','48364015.54','48975875.18'],
    ]);
  });
  it('selects balance-sheet materials, production and supplier advances without overlapping children', async () => {
    const value = await report('summarize_balances', { dateEnd:'2026-12-10', preset:'materials_wip_supplier_advances' });
    assert.deepEqual(value.rows.map(r => [r.accountAlias,r.balanceNcu]), [
      ['10','123841264.2287'],['20','14214544.0039'],['60','4747536.004'],
    ]);
    assert.equal(value.totalNcu,'142803344.2366');
  });
  it('selects the customer directory and returns ten named debtors for 62.1', async () => {
    const value = await report('get_analytics_balance', { accountKey:account('62.1'), dateEnd:december.dateEnd,
      dimension:'counterparty',side:'debit',limit:10 });
    assert.equal(value.refTable,'GD_CONTACT');
    assert.deepEqual(value.rows.map(r => r.debitNcu), [
      '2363626.013','2042957.8205','1959696.11','1560088.84','1517444.75',
      '1241994.13','1097532.2179','1080683.86','948395.81','894171.096',
    ]);
    assert.ok(value.rows.every(r => r.analyticsName && r.analyticsName !== String(r.analyticsId)));
  });
  it('ranks five collection contacts from two dates and preserves all four expanded totals', async () => {
    const scope = { dateEnd:december.dateEnd,dimension:'counterparty',side:'debit',limit:5 };
    const customers = await report('get_analytics_balance', { ...scope, accountKey:account('62'), compareFrom:'2025-11-30' });
    const suppliers = await report('get_analytics_balance', { ...scope, accountKey:account('60') });
    assert.deepEqual([customers.totals.debitNcu,customers.totals.creditNcu,suppliers.totals.debitNcu,suppliers.totals.creditNcu],
      ['31460105.0036','1582203.4145','11782172.5619','30594970.5395']);
    assert.equal(customers.comparison.change.debitNcu,'-856510.6897');
    assert.equal(new Set(customers.priorityContacts.map(r=>r.analyticsId)).size,5);
    assert.ok(customers.priorityContacts.some(r=>r.criterion==='growth' && r.growthNcu==='653117.35'));
  });
  it('finds last outgoing bank payments among open suppliers as of the report date', async () => {
    const reportData = await report('get_analytics_balance', { accountKey:account('60'),
      dateEnd:'2026-12-10', side:'credit', includeLastBankPayment:true });
    const { dateBegin, dateEnd, checkedCreditors, creditorsWithPayment, oldestConfirmed } = reportData.paymentHistory;
    assert.deepEqual([dateBegin,dateEnd,checkedCreditors,creditorsWithPayment],['2025-01-01','2026-12-10',100,92]);
    assert.deepEqual(oldestConfirmed.map(row => row.lastBankPaymentDate),
      ['2025-02-26','2025-03-13','2026-01-22','2026-03-17','2026-03-18']);
    assert.equal(oldestConfirmed[0].analyticsName,'ООО "К-Роботикс"');
  });
  it('uses the dated register snapshot and deduplicates entries before ranking', async () => {
    const snapshot = await report('get_overdue_snapshot',{dateEnd:'2026-12-10',limit:3});
    assert.equal(snapshot.snapshotDate,'2026-11-22');
    assert.deepEqual(snapshot.rows.map(row => [row.overdueNcu,row.daysOverdue]),[
      ['262144',372],['146912.09',29],['47842.3701',15],
    ]);
  });
  it('ranks article increases in the main production branch', async () => {
    const r = await report('compare_analytics_turnovers',{ preset:'main_production', side:'debit', limit:3,
      baseline:{dateBegin:'2025-11-01',dateEnd:'2025-11-30'}, comparison:december });
    assert.deepEqual(r.accountKeys,[account('20')]);
    assert.deepEqual(r.rows.map(row=>row.differenceNcu),['408726.9933','311551.4698','242783.1216']);
  });
  it('limits supplier and budget coverage to current bank cash, suppliers and taxes', async () => {
    const r = await report('compare_cash_coverage',{ preset:'current_bank_suppliers_taxes', dateEnd:'2025-12-31' });
    assert.deepEqual(r.rows.map(row=>row.accountAlias),['51','60','68']);
    assert.equal(r.coverage.differenceNcu,'-17589651.5597');
  });
  it('separates operating cost accumulation and internal transfers from expense recognition on sales', async () => {
    const r = await report('get_trial_balance',{ preset:'operating_costs', ...december });
    assert.deepEqual(r.transferBreakdown.accountAliases,['20','25','26','44']);
    assert.deepEqual([r.transferBreakdown.grossDebitNcu,r.transferBreakdown.internalDebitNcu,r.transferBreakdown.externalDebitNcu],
      ['118577412.6643','4841023.7347','113736388.9296']);
  });
});
