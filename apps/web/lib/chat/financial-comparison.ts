import type { ChatCompletionMessageFunctionToolCall } from 'openai/resources/chat/completions';
import { translate } from '@/lib/i18n/get-messages';
import { localeToBcp47, type Locale } from '@/lib/i18n/types';

type Window = { begin: string; end: string; opening: string };
type Intent = { kind: 'balances'; periods: Window[] } | { kind: 'settlements'; account: string; months: [string, string] };

function isoDate(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

export function previousCalendarPeriod(today: string, months: 1 | 3): Window {
  const [year, month] = today.split('-').map(Number);
  const boundary = Math.floor((month - 1) / months) * months;
  return { begin: isoDate(year, boundary - months, 1), end: isoDate(year, boundary, 0), opening: isoDate(year, boundary - months, 0) };
}

const monthForms = ['январ[ья]', 'феврал[ья]', 'март[а]?', 'апрел[ья]', 'ма[йя]', 'июн[ья]', 'июл[ья]', 'август[а]?',
  'сентябр[ья]', 'октябр[ья]', 'ноябр[ья]', 'декабр[ья]'];
const monthPair = new RegExp('^(' + monthForms.join('|') + ')(?:\\s+(\\d{4}))?\\s+(?:и|с)\\s+(' +
  monthForms.join('|') + ')\\s+(\\d{4})(?:\\s+г(?:ода|од|\\.)?)?$', 'u');

/** Give compound and follow-up requests the same default boundaries while leaving explicit as-of dates to the conversation. */
export function calendarComparisonHint(question: string, today: string) {
  if (!/(?:последн|предыдущ|прошл|мінул|апошн|last|previous)/iu.test(question) ||
      !/(?:месяц|квартал|month|quarter)/iu.test(question)) return '';
  return '\nDefault completed calendar periods as of today only, unless another anchor or window is requested: ' +
    ([1, 3] as const).map(months => {
      const p = previousCalendarPeriod(today, months);
      return (months === 1 ? 'month' : 'quarter') + ' ' + p.begin + ' through ' + p.end + ' (opening snapshot ' + p.opening + ')';
    }).join(', ') + '.';
}

// Only a standalone comparison is fully answered by the report. Leave additional questions and explicit scopes to the assistant.
export function financialComparisonIntent(question: string, today: string): Intent | undefined {
  const text = question.trim().toLowerCase().replace(/ё/g, 'е').replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  const balance = /^(?:как (?:изменились|изменял(?:ся|ись))|сравни(?:те)?|покажи(?:те)? (?:изменение|динамику)) (?:денежные )?остат(?:ки|ок)(?: (?:денег|денежных средств))? на расчетн(?:ом счете|ых счетах) за (?:последний|прошлый|предыдущий)(?: (?:полный|завершенный))? (месяц|квартал)(?:\s*(?:\/|и)\s*(?:(?:последний|прошлый|предыдущий) )?(месяц|квартал))?$/u.exec(text);
  if (balance) {
    const units = new Set(balance.slice(1).filter(Boolean));
    return { kind: 'balances', periods: [...units].map(unit => previousCalendarPeriod(today, unit === 'месяц' ? 1 : 3)) };
  }
  const sales = /^(?:сравни(?:те)?|сопоставь(?:те)?) обороты по (?:счету )?(\d+(?:\.\d+)*) за (.+?)\s*[:,—–-]\s*(?:отгрузк[аиу]|реализаци[юя])\s+(?:vs\.?|и|и денежные|против)\s+(?:оплат[ыау]|поступления)$/u.exec(text);
  if (!sales) return;
  const pair = monthPair.exec(sales[2]);
  if (!pair) return;
  function month(name: string, year: string) {
    return year + '-' + String(monthForms.findIndex(form => new RegExp('^' + form + '$').test(name)) + 1).padStart(2, '0');
  }
  const a = month(pair[1], pair[2] ?? pair[4]), b = month(pair[3], pair[4]);
  if (a === b) return;
  return { kind: 'settlements', account: sales[1], months: a < b ? [a, b] : [b, a] };
}

function endOfMonth(month: string) {
  const [year, number] = month.split('-').map(Number);
  return isoDate(year, number, 0);
}

type Balance = { dateBegin: string; dateEnd: string; previous: { simpleNcu: string }; current: { simpleNcu: string }; change: { simpleNcu: string } };
type Flow = { salesNcu: string; paymentsNcu: string; paymentsMinusSalesNcu: string };
type JournalRow = { month?: string; ncuDebit: string; ncuCredit: string; customerSettlements?: Flow };
type Delta = { fromMonth: string; toMonth: string; salesChangeNcu: string; paymentsChangeNcu: string };

export class FinancialComparison {
  private readonly balances = new Map<string, Balance>();
  private scope?: string;
  private answer?: string;
  readonly tool: string;
  readonly instruction: string;

  constructor(private readonly intent: Intent, private readonly locale: Locale) {
    if (intent.kind === 'balances') {
      this.tool = 'get_balance';
      this.instruction = 'Resolve the current bank account in the active chart. Use get_balance. Last month/quarter means the last fully completed calendar period. Required opening and closing snapshots: ' +
        intent.periods.map(p => p.opening + ' → ' + p.end).join(', ') + '.';
    } else {
      this.tool = 'get_journal_order';
      this.instruction = 'Resolve account ' + intent.account + ' and use get_journal_order grouped by MONTH. Compare ' +
        intent.months.join(' → ') + '. Use settlementComparison for later minus earlier, and each row’s customerSettlements for payments minus sales.';
    }
  }

  /** Keep the model's resolved account/company, and bind dates before the tool call enters the conversation. */
  bindCalls(calls: ChatCompletionMessageFunctionToolCall[]) {
    const seen = new Set<string>();
    return calls.flatMap(call => {
      if (call.function.name !== this.tool) return [call];
      let input;
      try { input = JSON.parse(call.function.arguments); } catch { return [call]; }
      if (!input || typeof input !== 'object' || !input.accountKey) return [call];
      const { dateBegin: _begin, dateEnd: _end, compareFrom: _from, ...scope } = input;
      const key = JSON.stringify(scope);
      if (seen.has(key)) return [];
      seen.add(key);
      const intent = this.intent;
      const args = intent.kind === 'balances'
        ? intent.periods.map(p => ({ ...scope, summaryOnly: true, compareFrom: p.opening, dateEnd: p.end }))
        : [{ ...scope, dateBegin: intent.months[0] + '-01', dateEnd: endOfMonth(intent.months[1]), groupBy: 'MONTH' }];
      return args.map((item, index) => ({ ...call, id: index ? 'period_' + crypto.getRandomValues(new Uint32Array(4)).join('-') : call.id,
        function: { ...call.function, arguments: JSON.stringify(item) } }));
    });
  }

  capture(tool: string, raw: string) {
    if (tool !== this.tool) return;
    let r;
    try { r = JSON.parse(raw); } catch { return; }
    if (!r?.companyKey || !r.accountKey || r.error || r.withSubAccounts === false) return;
    const intent = this.intent;
    const locale = localeToBcp47(this.locale);
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 4, minimumFractionDigits: 2 });
    const amount = (v: string) => number.format(v as `${number}`);
    const signed = (v: string) => (v[0] !== '-' && !/^0(?:\.0+)?$/.test(v) ? '+' : '') + amount(v);
    const monthName = (m: string) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
    const money = (values: unknown[]) => values.every(v => typeof v === 'string' && /^-?\d+(?:\.\d{1,4})?$/.test(v));
    const t = (key: string, vars: Record<string, string>) => translate(this.locale, 'chat.' + key, vars);
    const lines = [t('comparisonHeading', { account: String(r.accountAlias), company: String(r.companyName ?? r.companyKey) })];
    if (intent.kind === 'balances') {
      const pair: Balance | undefined = r.comparison;
      if (r.accountAlias !== '51' || r.fieldName !== 'ACCOUNTKEY' || !pair ||
          !intent.periods.some(p => pair.dateBegin === p.opening && pair.dateEnd === p.end) ||
          !money([pair.previous?.simpleNcu, pair.current?.simpleNcu, pair.change?.simpleNcu])) return;
      const scope = JSON.stringify([r.companyKey, r.accountKey, r.appliedFilters?.currKey, r.appliedFilters?.allHoldingCompanies]);
      if (scope !== this.scope) { this.balances.clear(); this.scope = scope; }
      this.balances.set(pair.dateBegin + '/' + pair.dateEnd, pair);
      for (const p of intent.periods) {
        const b = this.balances.get(p.opening + '/' + p.end);
        if (!b) return;
        const period = p.begin.slice(0,7) === p.end.slice(0,7) ? monthName(p.begin.slice(0,7)) :
          t('calendarQuarter', { quarter: String(Math.ceil(Number(p.end.slice(5,7)) / 3)), year: p.end.slice(0,4) });
        lines.push(t('cashPeriodChange', { period, begin: p.begin, end: p.end, opening: amount(b.previous.simpleNcu),
          closing: amount(b.current.simpleNcu), change: signed(b.change.simpleNcu) }));
      }
    } else {
      const d: Delta | undefined = r.settlementComparison;
      const [from, to] = intent.months;
      if (r.accountAlias !== intent.account || r.groupBy !== 'MONTH' || r.dateBegin !== from + '-01' || r.dateEnd !== endOfMonth(to) ||
          d?.fromMonth !== from || d.toMonth !== to || !money([d.salesChangeNcu, d.paymentsChangeNcu]) || !Array.isArray(r.rows)) return;
      for (const m of intent.months) {
        const row: JournalRow | undefined = r.rows.find((row: JournalRow) => row.month === m);
        const f = row?.customerSettlements;
        if (!row || !f || !money([row.ncuDebit, row.ncuCredit, f.salesNcu, f.paymentsNcu, f.paymentsMinusSalesNcu])) return;
        lines.push(t('settlementMonth', { month: monthName(m), debit: amount(row.ncuDebit), credit: amount(row.ncuCredit),
          sales: amount(f.salesNcu), payments: amount(f.paymentsNcu), gap: signed(f.paymentsMinusSalesNcu) }));
      }
      const describe = (v: string) => {
        const key = /^-?0(?:\.0+)?$/.test(v) ? 'changeUnchanged' : v.startsWith('-') ? 'changeDecrease' : 'changeIncrease';
        return t(key, { value: signed(v) });
      };
      lines.push(t('settlementChange', { from: monthName(from), to: monthName(to), sales: describe(d.salesChangeNcu), payments: describe(d.paymentsChangeNcu) }));
    }
    this.answer = lines.join('\n\n');
  }

  get result() { return this.answer; }
}
