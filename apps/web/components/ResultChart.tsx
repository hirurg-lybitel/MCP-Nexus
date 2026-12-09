'use client';

import { useEffect, useMemo, useRef } from 'react';
import { init, use as registerCharts, type ECharts } from 'echarts/core';
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { EChartsOption, SeriesOption } from 'echarts';
import type { ChartField, ChartPoint, ChartType } from '@/lib/chat/table-chart-detect';
import { localeToBcp47, type Locale } from '@/lib/i18n/types';

registerCharts([BarChart, LineChart, PieChart, ScatterChart, GridComponent, DataZoomComponent, LegendComponent, TooltipComponent, SVGRenderer]);

const colors = ['#9de3c9', '#ecb088', '#9dbdf0', '#dcacd9', '#d2cd83', '#87cbd7', '#dba1a5'];
const text = '#c3cfca';
const line = '#344345';

interface Props {
  type: ChartType;
  axis?: ChartField;
  points: ChartPoint[];
  series: string[];
  locale: Locale;
  description: string;
}

function chartOption({ type, axis, points, series, locale }: Omit<Props, 'description'>): EChartsOption {
  const tag = localeToBcp47(locale);
  const number = new Intl.NumberFormat(tag, { maximumFractionDigits: 6 });
  const ticks = new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 });
  const base: EChartsOption = {
    color: colors,
    textStyle: { fontFamily: 'Inter, Segoe UI, sans-serif', color: text },
    animation: false,
    tooltip: { trigger: type === 'donut' || type === 'scatter' ? 'item' : 'axis', renderMode: 'richText', confine: true,
      backgroundColor: '#233033', borderColor: line, textStyle: { color: '#f0f3ea' },
      valueFormatter: value => typeof value === 'number' ? number.format(value) : String(value ?? '—') },
    legend: { show: series.length > 1 || type === 'donut', type: 'scroll', top: 0, left: 0, right: 0,
      selectedMode: false, textStyle: { color: text, width: 160, overflow: 'truncate' }, pageTextStyle: { color: text }, pageIconColor: text },
  };
  if (type === 'donut') {
    return { ...base, series: [{ type: 'pie', name: series[0], radius: ['38%', '64%'], center: ['50%', '55%'],
      label: { color: text, formatter: '{b}\n{d}%', overflow: 'truncate', width: 100 },
      labelLine: { length: 10, length2: 6 }, avoidLabelOverlap: true, minShowLabelAngle: 5,
      itemStyle: { borderWidth: 2, borderColor: '#192325' },
      data: points.map(point => ({ name: point.label, value: point.values[0]! })) }] };
  }

  const horizontal = type === 'bar';
  const continuous = (type === 'line' || type === 'scatter') && axis?.kind !== 'category';
  const time = continuous && axis?.kind === 'time';
  const intraday = time && points.some(point => point.coordinate !== null && point.coordinate % 86400000 !== 0);
  const date = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', year: intraday ? undefined : 'numeric',
    hour: intraday ? '2-digit' : undefined, minute: intraday ? '2-digit' : undefined, timeZone: 'UTC' });
  const valueAxis = { type: 'value' as const, splitNumber: 4, axisLabel: { color: text, formatter: (value: number) => ticks.format(value) },
    splitLine: { lineStyle: { color: line, type: 'dashed' as const } } };
  const axisStyle = { color: text, hideOverlap: true, overflow: 'truncate' as const, width: horizontal ? 118 : 88 };
  const dimensionAxis = continuous
    ? { type: time ? 'time' as const : 'value' as const, scale: true, minInterval: axis?.kind === 'period' ? 1 : undefined, splitNumber: 4, splitLine: { show: false },
      axisLabel: { ...axisStyle, formatter: (value: number) => time ? date.format(value) : ticks.format(value) } }
    : { type: 'category' as const, inverse: horizontal, data: points.map(point => point.label),
      axisLabel: axisStyle, axisTick: { show: false }, axisLine: { lineStyle: { color: line } } };
  const plotted: SeriesOption[] = series.map((name, i) => {
    const data = points.map(point => point.values[i] ?? '-');
    if (type === 'line' || type === 'scatter') {
      const xy = continuous ? points.filter(point => point.coordinate !== null).map(point => [point.coordinate!, point.values[i] ?? '-']) : data;
      return type === 'line'
        ? { name, type: 'line', data: xy, showSymbol: points.length <= 25, symbolSize: 6, connectNulls: false, lineStyle: { width: 2.5 } }
        : { name, type: 'scatter', data: xy, symbolSize: 8 };
    }
    return { name, type: 'bar', stack: type === 'stacked' ? 'values' : undefined,
      barMaxWidth: 32, data: series.length === 1 ? data.map(value => typeof value === 'number' && value < 0
        ? { value, itemStyle: { color: '#eda98c' } } : value) : data };
  });
  const windowSize = horizontal ? 12 : 32;
  const zoom = !continuous && points.length > windowSize;
  return { ...base, useUTC: true,
    grid: { top: series.length > 1 ? 46 : 14, left: 6, right: horizontal && zoom ? 38 : 14, bottom: zoom && !horizontal ? 48 : 10,
      outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    xAxis: horizontal ? valueAxis : dimensionAxis,
    yAxis: horizontal ? dimensionAxis : valueAxis,
    dataZoom: zoom ? [{ type: 'slider', ...(horizontal ? { yAxisIndex: 0, right: 4, width: 14 } : { xAxisIndex: 0, bottom: 4, height: 18 }),
      startValue: 0, endValue: windowSize - 1, showDetail: false, brushSelect: false,
      borderColor: line, fillerColor: '#9de3c930', handleStyle: { color: colors[0] } }] : [],
    series: plotted,
  };
}

export default function ResultChart({ type, axis, points, series, locale, description }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<ECharts | null>(null);
  const option = useMemo(() => chartOption({ type, axis, points, series, locale }), [type, axis, points, series, locale]);
  useEffect(() => {
    const element = container.current!;
    const chart = init(element, undefined, { renderer: 'svg' });
    instance.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(element);
    return () => { observer.disconnect(); chart.dispose(); instance.current = null; };
  }, []);
  useEffect(() => { instance.current?.setOption(option, { notMerge: true }); }, [option]);
  return <div ref={container} className="result-chart" role="img" aria-label={description}
    style={type === 'bar' ? { height: Math.max(220, Math.min(points.length, 12) * Math.max(31, series.length * 12) + 60) } : undefined} />;
}
