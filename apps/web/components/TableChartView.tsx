'use client';

import { useMemo, type CSSProperties } from 'react';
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

  const values = points.map(({ value }) => value ?? 0);
  const { zero, bars } = barChartScale(values, 0, 100);
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const axisFormat = new Intl.NumberFormat(localeToBcp47(locale), { notation: 'compact', maximumSignificantDigits: 3 });
  const measure = columns.find((col) => col.key === spec.valueKey)?.label ?? spec.valueKey;

  return (
    <figure className="bar-figure" aria-label={measure} style={{ '--zero': zero + '%' } as CSSProperties}>
      <figcaption>{measure}</figcaption>
      <div className="bar-grid">
        {points.map(({ label, value }, index) => {
          const bar = bars[index]!;
          const amount = value == null ? '—' : numberFormat.format(value);
          return (
            <div className="bar-row" key={index}>
              <span className="bar-category">{label}</span>
              <span aria-hidden="true" className="bar-track">
                <span className="chart-bar" data-negative={value != null && value < 0}
                  style={{ left: bar.x + '%', width: bar.width + '%' }} />
              </span>
              <span className="bar-value" title={value != null ? String(value) : undefined}>
                {value != null && amount.length > 20 ? value.toExponential(3) : amount}
              </span>
            </div>
          );
        })}
        <div className="bar-axis" aria-hidden="true">
          {minimum < 0 && zero >= 18 && <span className="axis-min">{axisFormat.format(minimum)}</span>}
          <span className="axis-zero" style={{ left: zero + '%', transform: 'translateX(-' + zero + '%)' }}>0</span>
          {maximum > 0 && zero <= 82 && <span className="axis-max">{axisFormat.format(maximum)}</span>}
        </div>
      </div>
    </figure>
  );
}
