'use client';

import { useMemo } from 'react';
import { barChartScale, chartValueToNumber, type ChartSpec } from '@/lib/chat/table-chart-detect';
import { useTranslations } from '@/lib/i18n/use-translations';
import { localeToBcp47 } from '@/lib/i18n/types';
import type { TableColumn } from '@/types';

interface TableChartViewProps {
  spec: Extract<ChartSpec, { chartable: true }>;
  columns: TableColumn[];
  rows: Record<string, unknown>[];
}

export default function TableChartView({ spec, columns, rows }: TableChartViewProps) {
  const { locale } = useTranslations();
  const numberFormat = useMemo(
    () => new Intl.NumberFormat(localeToBcp47(locale), { maximumFractionDigits: 6 }),
    [locale]
  );
  const points = useMemo(() => rows.map((row, index) => {
    const category = spec.labelKey ? row[spec.labelKey] : String(index + 1);
    const value = chartValueToNumber(row[spec.valueKey]);
    return {
      label: category == null || category === '' ? `#${index + 1}` : String(category),
      value: Number.isFinite(value) ? value : null,
    };
  }), [rows, spec]);

  const { zero, bars } = barChartScale(points.map(({ value }) => value ?? 0), 0, 100);
  const measure = columns.find((col) => col.key === spec.valueKey)?.label ?? spec.valueKey;

  return (
    <figure aria-label={measure} className="@container rounded-xl border border-slate-700/70 bg-slate-950/35 px-3 py-4 sm:px-5">
      <figcaption className="mb-2 text-sm font-medium text-slate-300">{measure}</figcaption>
      <ul className="@md:grid @md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(7ch,max-content)] @md:gap-x-5">
        {points.map(({ label, value }, index) => {
          const bar = bars[index]!;
          const amount = value == null ? '—' : numberFormat.format(value);
          return (
            <li
              key={`${label}-${index}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-slate-700/35 py-3 last:border-0 @md:col-span-full @md:grid-cols-subgrid"
            >
              <span className="min-w-0 break-words text-sm leading-snug text-slate-200">{label}</span>
              <span
                aria-hidden="true"
                className="relative col-span-2 row-start-2 h-5 @md:col-span-1 @md:col-start-2 @md:row-start-1"
              >
                <span className="absolute inset-x-0 top-1/2 h-px bg-slate-700/65" />
                <span
                  className="absolute inset-y-0 w-px bg-slate-400/70"
                  style={{ left: `${zero}%` }}
                />
                <span
                  className={`chart-bar absolute inset-y-1 rounded-sm ${value != null && value < 0 ? 'origin-right bg-amber-400/85' : 'origin-left bg-teal-400/85'}`}
                  style={{ left: `${bar.x}%`, width: `${bar.width}%` }}
                />
              </span>
              <span className="col-start-2 row-start-1 break-all text-right text-base font-semibold tabular-nums text-slate-50 @md:col-start-3" title={amount}>
                {value != null && amount.length > 20 ? value.toExponential(3) : amount}
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
