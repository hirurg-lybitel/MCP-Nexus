'use client';

import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import { ChartBar, ChartColumn, ChartColumnStacked, ChartLine, ChartPie, ChartScatter, RotateCcw } from 'lucide-react';
import SelectField from './basic/SelectField';
import { useTranslations } from '@/lib/i18n/use-translations';
import { chartPoints, chartTypes, resolveChartSelection, supportsDonut, type ChartProfile, type ChartSelection, type ChartType } from '@/lib/chat/table-chart-detect';

const ResultChart = dynamic(() => import('./ResultChart'), { ssr: false });
const chartIcons = { bar: ChartBar, column: ChartColumn, stacked: ChartColumnStacked, line: ChartLine, scatter: ChartScatter, donut: ChartPie };

interface Props {
  profile: ChartProfile;
  choice: ChartSelection | null;
  onChange: (choice: ChartSelection | null) => void;
  rows: Record<string, unknown>[];
}

export default function TableChartView({ profile, choice, onChange, rows }: Props) {
  const { t, locale } = useTranslations();
  const selection = useMemo(() => resolveChartSelection(profile, choice), [profile, choice]);
  const { type, dimension, measures } = selection;
  const axis = profile.fields.find(field => field.key === dimension);
  const numeric = profile.fields.filter(field => field.kind === 'measure');
  const available = numeric.filter(field => field.key !== dimension);
  const points = useMemo(() => chartPoints(rows, axis, selection), [axis, rows, selection]);
  const series = useMemo(() => selection.measures.map(key => profile.fields.find(field => field.key === key)!.label), [profile, selection]);
  const donut = type === 'donut';
  const axisLabel = donut ? t('chart.categories') : t(type === 'bar' ? 'chart.axisY' : 'chart.axisX');
  const valueLabel = donut ? t('chart.measure') : t(type === 'bar' ? 'chart.measuresX' : 'chart.measuresY');
  let notice: string | undefined;
  if (!rows.length) notice = t('table.noFilterMatch');
  else if (donut && !supportsDonut(points)) notice = t('chart.donutUnavailable');
  else if (!points.some(point => point.values.some(value => value !== null))) notice = t('chart.noValues');

  function changeType(type: ChartType) {
    let dimension = selection.dimension;
    if (type === 'scatter' && numeric.length > 1 && axis?.kind !== 'measure') {
      dimension = numeric.find(field => field.key !== measures[0])!.key;
    }
    onChange(resolveChartSelection(profile, { ...selection, type, dimension }));
  }

  function toggleMeasure(key: string) {
    const next = measures.includes(key) ? measures.filter(other => other !== key) : [...measures, key];
    if (next.length) onChange({ ...selection, measures: next });
  }

  return (
    <div className="chart-workbench">
      <div className="chart-fields">
        <SelectField label={t('chart.type')} value={type} onChange={changeType}
          options={chartTypes.map(kind => {
            const Icon = chartIcons[kind];
            return { value: kind, label: t('chart.' + kind), icon: <Icon size={16} aria-hidden /> };
          })} />
        <SelectField label={axisLabel} value={dimension ?? ''}
          onChange={key => onChange(resolveChartSelection(profile, { ...selection, dimension: key || null }))}
          options={[
            { value: '', label: t('chart.rowIndex') },
            ...profile.fields.filter(field => numeric.some(measure => measure.key !== field.key))
              .map(field => ({ value: field.key, label: field.label })),
          ]} />
        <button type="button" className="chart-reset" disabled={!choice} onClick={() => onChange(null)}>
          <RotateCcw size={14} aria-hidden />{t('chart.auto')}
        </button>
      </div>
      {donut ? (
        <SelectField label={valueLabel} value={measures[0]!}
          onChange={key => onChange({ ...selection, measures: [key] })}
          options={available.map(field => ({ value: field.key, label: field.label }))} />
      ) : (
        <fieldset className="chart-measures">
          <legend>{valueLabel}</legend>
          <div>{available.map(field => (
            <label key={field.key}>
              <input type="checkbox" checked={measures.includes(field.key)} disabled={measures.length === 1 && measures[0] === field.key}
                onChange={() => toggleMeasure(field.key)} />
              {field.label}
            </label>
          ))}</div>
        </fieldset>
      )}
      {notice ? <p role="status">{notice}</p> : (
        <ResultChart type={type} axis={axis} points={points} series={series} locale={locale}
          description={[t('chart.' + type), axis?.label ?? t('chart.rowIndex'), ...series].join(' · ')} />
      )}
    </div>
  );
}
