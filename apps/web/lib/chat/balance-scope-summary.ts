import { translate } from '@/lib/i18n/get-messages';
import { localeToBcp47, type Locale } from '@/lib/i18n/types';

type Amounts = { debitNcu: string; creditNcu: string };
type BalancePair = { account: string; company: string; date: string; accountTotals?: Amounts; dimensions: Map<string, Amounts> };

export class BalanceScopeSummary {
  private readonly pairs = new Map<string, BalancePair>();

  capture(tool: string, result: string) {
    if (tool !== 'get_balance' && tool !== 'get_analytics_balance') return;
    let report;
    try { report = JSON.parse(result); } catch { return; }
    const amounts = report?.totals;
    if (report?.error || !report?.accountKey || !report.companyKey || !report.dateEnd ||
        !/^-?\d+(?:\.\d+)?$/.test(amounts?.debitNcu) || !/^-?\d+(?:\.\d+)?$/.test(amounts?.creditNcu)) return;
    const filters = report.appliedFilters ?? {};
    if (filters.currKey || (tool === 'get_balance' && report.fieldName !== 'ACCOUNTKEY')) return;
    const key = JSON.stringify([report.companyKey, report.accountKey, report.dateEnd,
      report.withSubAccounts, Boolean(filters.allHoldingCompanies)]);
    const pair: BalancePair = this.pairs.get(key) ?? { account: String(report.accountAlias ?? report.accountKey),
      company: String(report.companyName ?? report.companyKey), date: String(report.dateEnd), dimensions: new Map() };
    if (tool === 'get_balance') pair.accountTotals = amounts;
    else if (report.fieldLabel) pair.dimensions.set(report.fieldLabel, amounts);
    this.pairs.set(key, pair);
  }

  render(locale: Locale) {
    const lines: string[] = [];
    const format = new Intl.NumberFormat(localeToBcp47(locale), {minimumFractionDigits:2, maximumFractionDigits:4});
    for (const pair of this.pairs.values()) {
      const ledger = pair.accountTotals;
      if (!ledger) continue;
      for (const [field, analytical] of pair.dimensions) {
        if (ledger.debitNcu === analytical.debitNcu && ledger.creditNcu === analytical.creditNcu) continue;
        lines.push(translate(locale, 'chat.balanceScopeSummary', { account:pair.account, company:pair.company, date:pair.date, field,
          ledgerDebit:format.format(ledger.debitNcu as `${number}`), ledgerCredit:format.format(ledger.creditNcu as `${number}`),
          analyticsDebit:format.format(analytical.debitNcu as `${number}`), analyticsCredit:format.format(analytical.creditNcu as `${number}`) }));
      }
    }
    return lines.join('\n\n');
  }
}
