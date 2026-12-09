import type { TableColumn } from '@/types';
import { cellKindFromFieldType, parseCellNumber } from './cell-format';
import { isIdentifierColumn } from './column-picker';
import { isRdbKeyField, type TableKeyFields } from './table-key-fields';
import { hasExplicitRowNumberColumn } from './table-row-number';

export const chartTypes = ['bar', 'column', 'stacked', 'line', 'scatter', 'donut'] as const;
export type ChartType = (typeof chartTypes)[number];
export type ChartSelection = { type: ChartType; dimension: string | null; measures: string[] };
export type ChartField = TableColumn & { kind: 'time' | 'period' | 'category' | 'measure' };
export type ChartProfile = { fields: ChartField[]; recommended: ChartSelection };
type Row = Record<string, unknown>;

export function chartTime(value: unknown, key: string): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  const raw = String(value ?? '').trim();
  const year = /^(year|год)$/i.test(key) && /^\d{4}$/.test(raw);
  if (!year && !/^\d{4}-(0[1-9]|1[0-2])(?:-\d{2}(?:[T ].*)?)?$/.test(raw)) return null;
  const timestamp = Date.parse(year ? raw + '-01-01' : raw);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function isDimension(column: TableColumn, keyFields?: TableKeyFields) {
  const key = column.key.replace(/([a-z])([A-Z])/g, '$1_$2');
  return Boolean(column.meta?.constraintType || column.meta?.refTable ||
    (keyFields && isRdbKeyField(column.key, keyFields)) || isIdentifierColumn(key) ||
    hasExplicitRowNumberColumn([column]) ||
    /(?:^|_)(?:number|alias|code|rank|month|year|quarter|offbalance|isinternal)$/i.test(key));
}

export function detectChartSpec(columns: TableColumn[], rows: Row[], keyFields?: TableKeyFields): ChartProfile | null {
  if (rows.length < 2) return null;
  const fields: ChartField[] = [];
  for (const column of columns) {
    const values = rows.map(row => row[column.key]).filter(value => value != null && value !== '');
    if (!values.length || values.some(value => typeof value === 'object' && !(value instanceof Date))) continue;
    const schema = cellKindFromFieldType(column.meta?.fieldType);
    let kind: ChartField['kind'] = 'category';
    const periodLimit = /^(?:month|месяц)$/i.test(column.key) ? 12 : /^(?:quarter|квартал)$/i.test(column.key) ? 4 : 0;
    if (values.every(value => chartTime(value, column.key) !== null)) kind = 'time';
    else if (periodLimit && values.every(value => /^\d{1,2}$/.test(String(value)) && Number(value) >= 1 && Number(value) <= periodLimit)) kind = 'period';
    else if (!isDimension(column, keyFields) && (!schema || schema === 'integer' || schema === 'decimal') &&
      values.filter(value => parseCellNumber(value) !== null).length >= values.length * 0.8) kind = 'measure';
    fields.push({ ...column, kind });
  }
  const measures = fields.filter(field => field.kind === 'measure');
  if (!measures.length) return null;
  const varying = fields.filter(field => field.kind !== 'measure' &&
    new Set(rows.map(row => row[field.key]).filter(value => value != null && value !== '')).size > 1);
  const time = varying.find(field => field.kind === 'time') ?? varying.find(field => field.kind === 'period');
  const category = varying.find(field => field.kind === 'category' && !isDimension(field, keyFields));
  // On rankings the last posting date describes the counterparty, not a time series.
  let axis = time && !(category && /last|updated|modified/i.test(time.key)) ? time : category ?? varying[0];
  const debit = measures.find(field => /debit/i.test(field.key));
  const credit = debit && measures.find(field => field.key.toLowerCase() === debit.key.toLowerCase().replace('debit', 'credit'));
  let selected = debit && credit ? [debit, credit] : [measures[0]!];
  let type: ChartType = selected.length > 1 ? 'column' : 'bar';
  if (axis?.kind === 'time' || axis?.kind === 'period') type = 'line';
  else if (!axis && measures.length === 2 && !credit) {
    axis = measures[0];
    selected = [measures[1]!];
    type = 'scatter';
  } else if (axis && selected.length === 1 && /share|percent|дол[яи]|процент/i.test(selected[0]!.key + ' ' + selected[0]!.label)) {
    const parts = rows.map(row => parseCellNumber(row[selected[0]!.key]));
    const total = parts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    if (rows.length <= 8 && new Set(rows.map(row => row[axis!.key])).size === rows.length &&
      parts.every(value => value !== null && value >= 0) && (Math.abs(total - 100) < 0.05 || Math.abs(total - 1) < 0.0005)) type = 'donut';
  }
  return { fields, recommended: { type, dimension: axis?.key ?? null, measures: selected.map(field => field.key) } };
}

/** Reconcile saved choices when table columns change, including the hidden-columns toggle. */
export function resolveChartSelection(profile: ChartProfile, choice: ChartSelection | null): ChartSelection {
  const requested = choice ?? profile.recommended;
  const numeric = profile.fields.filter(field => field.kind === 'measure').map(field => field.key);
  const validAxis = (key: string) => profile.fields.some(field => field.key === key) && numeric.some(measure => measure !== key);
  const dimension = requested.dimension === null || validAxis(requested.dimension) ? requested.dimension : profile.recommended.dimension;
  let measures = requested.measures.filter(key => numeric.includes(key) && key !== dimension);
  if (!measures.length) measures = [numeric.find(key => key !== dimension)!];
  if (requested.type === 'donut') measures = measures.slice(0, 1);
  return { type: requested.type, dimension, measures };
}

export interface ChartPoint { label: string; coordinate: number | null; values: (number | null)[] }

export function chartPoints(rows: Row[], axis: ChartField | undefined, selection: ChartSelection): ChartPoint[] {
  const points = rows.map((row, index) => {
    const raw = axis ? row[axis.key] : index + 1;
    const coordinate = axis?.kind === 'time' ? chartTime(raw, axis.key) : parseCellNumber(raw);
    return { label: String(raw ?? '—'), coordinate, values: selection.measures.map(key => parseCellNumber(row[key])) };
  });
  if (selection.type === 'line' && axis?.kind !== 'category') {
    return points.filter(point => point.coordinate !== null).sort((a, b) => a.coordinate! - b.coordinate!);
  }
  return points;
}

export function supportsDonut(points: ChartPoint[]) {
  const values = points.map(point => point.values[0]);
  return points.length > 0 && values.every(value => value != null && value >= 0) && values.some(value => value! > 0);
}
