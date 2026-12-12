import { localeToBcp47, type Locale } from '@/lib/i18n/types';
import { translate } from '@/lib/i18n/get-messages';

export function reportReceipt(name: string, raw: string, locale: Locale): string | undefined {
  const r = JSON.parse(raw);
  if (!r || r.error) return;
  const format = new Intl.NumberFormat(localeToBcp47(locale), {minimumFractionDigits: 2, maximumFractionDigits: 4});
  const money = (s: string) => format.format(s as `${number}`);
  const valid = (...values: unknown[]) => values.every(v => typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v));
  const tr = (key: string, vars: Record<string, string | number>) => translate(locale, 'chat.' + key, vars);
  if (name === 'get_account_turnovers' && Array.isArray(r.accounts) && r.accounts.length === r.rowCount) {
    if (!r.companyName || !r.dateBegin || !r.dateEnd || !valid(r.totals?.debit, r.totals?.credit)) return;
    const scope = r.accountAliases?.length ? ' · ' + r.accountAliases.join(', ') : '';
    return tr('turnoverReceipt', {
      company: r.companyName, scope, begin: r.dateBegin, end: r.dateEnd,
      debit: money(r.totals.debit), credit: money(r.totals.credit),
    });
  }
  if (name === 'get_trial_balance' && r.totals && Array.isArray(r.accounts) && r.accounts.length === r.rowCount) {
    const t = r.totals;
    if (!r.source || !valid(t.begin_debit,t.begin_credit,t.debit,t.credit,t.end_debit,t.end_credit)) return;
    return tr('trialReceipt', { company: r.companyName, begin: r.dateBegin, end: r.dateEnd, source: r.source, count: r.rowCount,
      bd: money(t.begin_debit), bc: money(t.begin_credit), d: money(t.debit), c: money(t.credit), ed: money(t.end_debit), ec: money(t.end_credit) });
  }
  if (name === 'compare_cash_coverage' && r.coverage) {
    const c = r.coverage;
    if (!valid(c.availableNcu,c.requiredNcu,c.differenceNcu)) return;
    return tr('cashCoverageReceipt', { company: r.companyName, date: r.dateEnd, available: money(c.availableNcu),
      required: money(c.requiredNcu), difference: money(c.differenceNcu),
      status: tr(c.status === 'shortfall' ? 'cashShortfall' : 'cashCovered', {}) });
  }
  if (name === 'get_account_analysis' && r.annualClosing) {
    const net = r.annualClosing.netTransferredNcu, op = r.operatingSummary;
    if (!valid(net, op?.totalsByRoleNcu?.revenue, op?.transferToProfitAndLossNcu)) return;
    return tr('annualClosingReceipt', { company: r.companyName, begin: r.dateBegin, end: r.dateEnd,
      gross: money(op.totalsByRoleNcu.revenue), operating: money(op.transferToProfitAndLossNcu), net: money(net),
      accounts: [r.annualClosing.accountAlias, ...r.annualClosing.accounts].join(' → ') });
  }
}

