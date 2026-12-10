import { translate } from '@/lib/i18n/get-messages';
import { localeToBcp47, type Locale } from '@/lib/i18n/types';

type Article = { analyticsValue: string; analyticsName: string; baselineNcu: string; comparisonNcu: string; differenceNcu: string };
type Evidence = {
  source: string; analyticsValue: string; unit: string;
  matchedLines: { baselineQuantity: string; comparisonQuantity: string; quantityChange: string; baselineValuePerUnit: string | null; comparisonValuePerUnit: string | null };
  leadingItem: { name: string; baselineQuantity: string; comparisonQuantity: string; baselineAmountNcu: string; comparisonAmountNcu: string };
};

export function documentCostSummary(raw: string, locale: Locale) {
  const r = JSON.parse(raw);
  if (r.error || !Array.isArray(r.rows) || !r.rows.length || !Array.isArray(r.documentEvidence)) return;
  const tr = (key: string, vars: Record<string, string> = {}) => translate(locale, 'chat.' + key, vars);
  const number = new Intl.NumberFormat(localeToBcp47(locale), { maximumFractionDigits: 6 });
  const fmt = (v: string) => number.format(v as `${number}`);
  const signed = (v: string) => (/^[1-9]|^0\.\d*[1-9]/.test(v) ? '+' : '') + fmt(v);
  const period = (p: {dateBegin: string; dateEnd: string}) => p.dateBegin + ' – ' + p.dateEnd;
  const sections = [tr('costPeriods', { company: r.companyName, accounts: r.accountLabels.join(', '), from: period(r.baseline), to: period(r.comparison) })];
  for (const article of r.rows as Article[]) {
    const lines = ['**' + article.analyticsName + '**. ' + tr('costMovement', {
      from: fmt(article.baselineNcu), to: fmt(article.comparisonNcu), change: signed(article.differenceNcu),
    })];
    // The server orders matched groups by their current amount. Quantities in different units are not additive.
    const group = (r.documentEvidence as Evidence[]).find(e => e.analyticsValue === article.analyticsValue);
    if (group) {
      const g = group.matchedLines, item = group.leadingItem;
      const unit = /^(м3|m3)$/iu.test(group.unit) ? 'м³' : group.unit;
      lines.push(tr('costQuantity', { unit, from: fmt(g.baselineQuantity), to: fmt(g.comparisonQuantity), change: signed(g.quantityChange) }));
      if (g.baselineValuePerUnit !== null && g.comparisonValuePerUnit !== null) {
        lines.push(tr('costUnitValue', { unit, from: fmt(g.baselineValuePerUnit), to: fmt(g.comparisonValuePerUnit) }));
      }
      if (group.source === 'materials') {
        lines.push(tr('costItem', { name: item.name, unit, from: fmt(item.baselineQuantity), to: fmt(item.comparisonQuantity),
          before: fmt(item.baselineAmountNcu), after: fmt(item.comparisonAmountNcu) }));
      }
      const check = group.source === 'distribution' ? 'costCheckDistribution' :
        /^(кг|kg|т|тонн)$/iu.test(unit) ? 'costCheckConsumption' : 'costCheckItems';
      lines.push(tr(check));
    } else {
      lines.push(tr('costNoDocuments'));
    }
    sections.push(lines.join(' '));
  }
  sections.push(tr('costOutputBoundary'));
  return sections.join('\n\n');
}

