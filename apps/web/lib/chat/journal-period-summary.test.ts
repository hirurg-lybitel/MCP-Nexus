import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JOURNAL_TOTALS_MARKER, collectReportAmounts, journalPeriodSummary, renderJournalTotals } from './journal-period-summary';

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

it('preserves independent findings when the model omits the marker', () => {
  const answer = renderJournalTotals('Уточнить срок у покупателя.\n\nВсего списано 789,30 BYN.', new Set(['Итог из отчёта']));
  assert.equal(answer, 'Уточнить срок у покупателя.\n\nИтог из отчёта');
});

it('retains independently sourced bank findings on missing-marker fallback', () => {
  const amounts = new Set<string>();
  collectReportAmounts('{"rows":[{"ncuDebit":"39973156.26","accountKey":99}]}', amounts);
  const findings = 'Поступления от покупателей — 39 973 156,26 BYN.';
  assert.equal(renderJournalTotals(findings + '\n\nВсего поступило 12 345,67 BYN.', new Set(['Итог из журнала']), amounts),
    findings + '\n\nИтог из журнала');
});

it('keeps the journal heading on a separate line when the model attaches the marker to prose', () => {
  assert.equal(renderJournalTotals('Forecast.' + JOURNAL_TOTALS_MARKER + 'Details.', new Set(['Report'])),
    'Forecast.\n\nReport\n\nDetails.');
});
