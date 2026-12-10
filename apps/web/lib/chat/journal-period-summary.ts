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

function canonicalAmount(value: string) {
  return value.replace(/^[-−]/, sign => sign === '−' ? '-' : sign)
    .replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

/** Retain exact monetary cells for checking independent findings if the model omits the totals marker. */
export function collectReportAmounts(result: string, amounts: Set<string>) {
  let payload: unknown;
  try { payload = JSON.parse(result); } catch { return; }
  function visit(value: unknown, key: string) {
    if (Array.isArray(value)) {
      for (const row of value) visit(row, key);
    } else if (value && typeof value === 'object') {
      for (const [field, cell] of Object.entries(value)) visit(cell, field);
    } else if ((typeof value === 'string' || typeof value === 'number') &&
        /ncu|amount|debit|credit|saldo/i.test(key) && isAmount(String(value))) {
      amounts.add(canonicalAmount(String(value)));
    }
  }
  visit(payload, '');
}

function independentlyVerified(paragraph: string, amounts: ReadonlySet<string>) {
  const prose = paragraph.replace(/\b(?:\d{4}-\d\d-\d\d|\d\d[./]\d\d[./]\d{4})\b/g, '');
  const numbers = [...prose.matchAll(/[−-]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d+)?/g)]
    .map(match => match[0])
    .filter(token => /[ \u00a0\u202f]|\d{5}|[,.]\d{2,}/.test(token));
  return numbers.length > 0 && numbers.every(token =>
    amounts.has(canonicalAmount(token.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'))));
}

export function renderJournalTotals(content: string, summaries: ReadonlySet<string>, amounts: ReadonlySet<string> = new Set()): string {
  if (!summaries.size) return content;
  const block = [...summaries].join('\n\n');
  if (content.includes(JOURNAL_TOTALS_MARKER)) {
    const [before, ...after] = content.split(JOURNAL_TOTALS_MARKER);
    return [before.trimEnd(), block, after.join('').trimStart()].filter(Boolean).join('\n\n').trim();
  }
  // With no marker, replace prose containing handwritten monetary totals. Retain independent findings.
  const findings = content.split(/\n\s*\n/).filter(paragraph => {
    const mentionsTotals = /итог|оборот|всего|поступлен|списан|чистое изменен|total|turnover|receipts|outflow|inflow|net change|паступлен|спісан/iu.test(paragraph);
    const containsAmount = /(?:\d[\s\u00a0\u202f.,']\d|\d+\s*(?:BYN|руб|млн|тыс|million)|\b\d{3,}\b)/iu.test(paragraph);
    return !(mentionsTotals && containsAmount) || independentlyVerified(paragraph, amounts);
  });
  return [...findings.filter(value => value.trim()), block].join('\n\n').trim();
}
