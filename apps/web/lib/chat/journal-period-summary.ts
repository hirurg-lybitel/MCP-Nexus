import { translate } from '@/lib/i18n/get-messages';
import { localeToBcp47, type Locale } from '@/lib/i18n/types';

export const JOURNAL_TOTALS_MARKER = '[[journal_totals]]';
export const JOURNAL_TOTALS_INSTRUCTION =
  'The web client inserts the journal report’s exact period totals into the final answer. ' +
  'Place [[journal_totals]] on its own line. Leave all whole-period debit, credit and net amounts to that block. ' +
  'Add any other findings the user requested separately. For a simple turnover report, the block and the displayed rows suffice.';

function isAmount(value: unknown): value is `${number}` {
  return typeof value === 'string' && /^-?\d+(?:\.\d{1,4})?$/.test(value);
}

export function journalPeriodSummary(result: string, locale: Locale): string | undefined {
  let report;
  try {
    report = JSON.parse(result);
  } catch {
    return;
  }
  const totals = report?.periodTotals;
  if (report?.error || report?.isError || !isAmount(totals?.ncuDebit) ||
      !isAmount(totals?.ncuCredit) || !isAmount(totals?.netDebitNcu)) return;

  const format = new Intl.NumberFormat(localeToBcp47(locale), { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const heading = [report.accountAlias ?? report.accountKey, report.companyName].filter(Boolean).join(' · ');
  return translate(locale, 'chat.journalPeriodTotals', {
    account: heading,
    begin: report.dateBegin,
    end: report.dateEnd,
    debit: format.format(totals.ncuDebit),
    credit: format.format(totals.ncuCredit),
    net: format.format(totals.netDebitNcu),
  });
}

export function renderJournalTotals(content: string, summaries: ReadonlySet<string>): string {
  if (!summaries.size) return content;
  const block = [...summaries].join('\n\n');
  // An answer that ignores the template may contain handwritten totals.
  return content.includes(JOURNAL_TOTALS_MARKER)
    ? content.replace(JOURNAL_TOTALS_MARKER, () => block).replaceAll(JOURNAL_TOTALS_MARKER, '').trim()
    : block;
}
