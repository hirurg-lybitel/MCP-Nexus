'use client';

import { useMemo } from 'react';
import type { TableColumn } from '@/types';
import {
  barChartScale,
  chartValueToNumber,
  type ChartSpec,
} from '@/lib/chat/table-chart-detect';
import { useLocaleStore } from '@/stores/useLocaleStore';
import { localeToBcp47 } from '@/lib/i18n/types';

interface TableChartViewProps {
  spec: Extract<ChartSpec, { chartable: true }>;
  columns: TableColumn[];
  rows: Record<string, unknown>[];
}

const BAR_HEIGHT = 28;
const BAR_GAP = 6;
const LABEL_WIDTH = 120;
const CHART_PADDING = 8;
const VIEW_WIDTH = 680;

export default function TableChartView({
  spec,
  columns,
  rows,
}: TableChartViewProps) {
  const locale = useLocaleStore((s) => s.locale);
  const bcp47 = localeToBcp47(locale);

  const labelCol = spec.labelKey
    ? columns.find((c) => c.key === spec.labelKey)
    : undefined;
  const valueCol = columns.find((c) => c.key === spec.valueKey);

  const points = useMemo(() => {
    return rows.map((row, index) => {
      const rawLabel = spec.labelKey
        ? row[spec.labelKey]
        : spec.useRowIndex
          ? String(index + 1)
          : '';
      const label =
        rawLabel == null || rawLabel === ''
          ? `#${index + 1}`
          : String(rawLabel);
      const value = chartValueToNumber(row[spec.valueKey]);
      return { label, value: Number.isFinite(value) ? value : 0 };
    });
  }, [rows, spec.labelKey, spec.useRowIndex, spec.valueKey]);

  const { zero, bars } = barChartScale(points.map((point) => point.value), LABEL_WIDTH + 106, VIEW_WIDTH - 106);
  const chartHeight =
    points.length * BAR_HEIGHT + Math.max(0, points.length - 1) * BAR_GAP;

  const numberFmt = useMemo(
    () =>
      new Intl.NumberFormat(bcp47, {
        maximumFractionDigits: 2,
      }),
    [bcp47]
  );

  if (points.length === 0) {
    return null;
  }

  return (
    <div className="overflow-x-auto max-w-full min-w-0 rounded-lg border border-gray-600/80 bg-gray-900/60 p-3">
      <svg
        role="img"
        aria-label={valueCol?.label ?? spec.valueKey}
        width="100%"
        height={chartHeight + CHART_PADDING * 2}
        viewBox={`0 0 ${VIEW_WIDTH} ${chartHeight + CHART_PADDING * 2}`}
        preserveAspectRatio="xMinYMid meet"
        className="min-w-[20rem]"
      >
        <line x1={zero} x2={zero} y1={0} y2={chartHeight + CHART_PADDING * 2} className="stroke-gray-500" />
        {points.map((point, index) => {
          const y =
            CHART_PADDING + index * (BAR_HEIGHT + BAR_GAP);
          const bar = bars[index]!;
          const negative = point.value < 0;
          const label = numberFmt.format(point.value);

          return (
            <g key={`${point.label}-${index}`}>
              <title>{point.label} — {point.value.toLocaleString(bcp47)}</title>
              <text
                x={0}
                y={y + BAR_HEIGHT / 2}
                dominantBaseline="middle"
                className="fill-gray-400 text-[11px]"
                style={{ fontSize: 11 }}
              >
                {truncateLabel(point.label, 18)}
              </text>
              <rect
                x={bar.x}
                y={y}
                width={bar.width}
                height={BAR_HEIGHT}
                rx={3}
                className={negative ? 'fill-amber-400/80' : 'fill-emerald-500/80'}
              />
              <text
                x={bar.end + (negative ? -6 : 6)}
                textAnchor={negative ? 'end' : 'start'}
                y={y + BAR_HEIGHT / 2}
                dominantBaseline="middle"
                className="fill-gray-200 text-[11px] tabular-nums"
                style={{ fontSize: 11 }}
              >
                {label.length > 16 ? point.value.toExponential(2) : label}
              </text>
            </g>
          );
        })}
      </svg>
      {valueCol && (
        <p className="mt-2 text-[11px] text-gray-500 text-right">
          {valueCol.label}
        </p>
      )}
    </div>
  );
}

function truncateLabel(label: string, max: number): string {
  if (label.length <= max) {
    return label;
  }
  return `${label.slice(0, max - 1)}…`;
}
