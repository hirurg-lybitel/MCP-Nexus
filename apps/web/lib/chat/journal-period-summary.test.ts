import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JOURNAL_TOTALS_MARKER, journalPeriodSummary, renderJournalTotals } from './journal-period-summary';

const report = {
  companyName: 'Broiler', accountAlias: '51', dateBegin: '2026-01-01', dateEnd: '2026-06-30',
  periodTotals: { ncuDebit: '472200188.701', ncuCredit: '474238035.94', netDebitNcu: '-2037847.239' },
  rows: [{ ncuDebit: '4', ncuCredit: '8' }],
};

it('binds the answer to the report totals, including their sign and precision', () => {
  const summary = journalPeriodSummary(JSON.stringify(report), 'ru')!;
  const blocks = new Set([summary]);
  const oldAnswer = 'Поступления 471 566 188,701. Списания 473 095 035,940.';
  assert.equal(renderJournalTotals(oldAnswer, blocks), summary);
  const answer = renderJournalTotals('По месяцам данные в таблице.\n\n' + JOURNAL_TOTALS_MARKER, blocks);
  assert.match(answer, /По месяцам/);
  assert.match(answer.replace(/\s/g, ''), /472200188,701.*474238035,94.*-2037847,239/);
  assert.doesNotMatch(answer, /journal_totals/);
});

it('preserves decimals above the safe integer range and never infers missing totals', () => {
  const big = { ...report, periodTotals: { ...report.periodTotals, ncuDebit: '90071992547409.9001' } };
  assert.match(journalPeriodSummary(JSON.stringify(big), 'en')!, /90,071,992,547,409\.9001/);
  assert.equal(journalPeriodSummary(JSON.stringify({ rows: report.rows }), 'ru'), undefined);
  assert.equal(journalPeriodSummary(JSON.stringify({ ...report, error: 'failed' }), 'ru'), undefined);
  assert.equal(renderJournalTotals('Another report', new Set()), 'Another report');
});
