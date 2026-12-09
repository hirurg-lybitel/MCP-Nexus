import assert from 'node:assert/strict';
import { it } from 'node:test';
import { journalPeriodTotals, pivotJournal } from './journal-order.js';

it('returns the same decimal period totals for daily, monthly and ungrouped journal rows', () => {
  const entries = [
    { entryDate: '2026-01-03', corrAlias: '60', ncuDebit: '90071992547409.9001', ncuCredit: '1' },
    { entryDate: '2026-01-04', corrAlias: '60', ncuDebit: '-0.0002', ncuCredit: '2' },
    { entryDate: '2026-05-04', corrAlias: '62', ncuDebit: '0.001', ncuCredit: '3.02' },
  ];
  for (const grouping of ['ENTRYDATE', 'MONTH', 'NONE'] as const) {
    assert.deepEqual(journalPeriodTotals(pivotJournal(entries, grouping)), {
      ncuDebit: '90071992547409.9009', ncuCredit: '6.02', netDebitNcu: '90071992547403.8809',
    });
  }
  assert.deepEqual(journalPeriodTotals([]), { ncuDebit: '0', ncuCredit: '0', netDebitNcu: '0' });
});
