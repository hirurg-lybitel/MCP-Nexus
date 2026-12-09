import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chartPoints, detectChartSpec, resolveChartSelection, supportsDonut } from './table-chart-detect';
import { parseCellNumber } from './cell-format';

const columns = (...keys: string[]) => keys.map(key => ({ key, label: key }));

describe('chart recommendations', () => {
  it('uses dates and paired measures for chronological lines, including across table pages', () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      month: (2024 + Math.floor(i / 12)) + '-' + String(i % 12 + 1).padStart(2, '0'),
      debit: String(i), credit: i === 1 ? null : i,
    })).reverse();
    const profile = detectChartSpec(columns('month', 'debit', 'credit'), rows)!;
    assert.deepEqual(profile.recommended, { type: 'line', dimension: 'month', measures: ['debit', 'credit'] });
    const points = chartPoints(rows, profile.fields[0], profile.recommended);
    assert.equal(points.length, 60);
    assert.deepEqual(points[1], { label: '2024-02', coordinate: Date.UTC(2024, 1, 1), values: [1, null] });
  });

  it('uses labels and amounts for a ranking even with numeric aliases, IDs and posting dates', () => {
    const rows = ['Alpha', 'Beta'].map((name, i) => ({ accountAlias: '6' + i, analyticsId: i, rank: i + 1,
      name, lastEntryDate: '2026-03-0' + (i + 1), amount: i * 10 }));
    const profile = detectChartSpec(columns(...Object.keys(rows[0]!)), rows)!;
    assert.deepEqual(profile.recommended, { type: 'bar', dimension: 'name', measures: ['amount'] });
    assert.deepEqual(profile.fields.filter(field => field.kind === 'measure').map(field => field.key), ['amount']);
  });

  it('orders numeric reporting periods while keeping category labels available', () => {
    const rows = [{ month: 10, value: '12,5' }, { month: 2, value: 8 }];
    const profile = detectChartSpec(columns('month', 'value'), rows)!;
    assert.equal(profile.recommended.type, 'line');
    assert.deepEqual(chartPoints(rows, profile.fields[0], profile.recommended).map(point => point.values[0]), [8, 12.5]);
  });

  it('separates category comparisons, distributions and numeric relationships', () => {
    const rows = [{ item: 'A', debit: 12, credit: 30, share: 70 }, { item: 'B', debit: 8, credit: 20, share: 30 }];
    assert.equal(detectChartSpec(columns('item', 'debit', 'credit'), rows)?.recommended.type, 'column');
    assert.equal(detectChartSpec(columns('item', 'share'), rows)?.recommended.type, 'donut');
    assert.equal(detectChartSpec(columns('item', 'share'), [rows[0]!, { ...rows[1], share: 10 }])?.recommended.type, 'bar');
    assert.deepEqual(detectChartSpec(columns('debit', 'share'), rows)?.recommended,
      { type: 'scatter', dimension: 'debit', measures: ['share'] });
  });

  it('falls back to row numbers and preserves tables that have no plottable data', () => {
    assert.equal(detectChartSpec(columns('value'), [{ value: 1 }, { value: 2 }])?.recommended.dimension, null);
    assert.equal(detectChartSpec(columns('id'), [{ id: 1 }, { id: 2 }]), null);
    assert.equal(detectChartSpec(columns('text'), [{ text: 'a' }, { text: 'b' }]), null);
    assert.equal(detectChartSpec(columns('value'), [{ value: 1 }]), null);
  });

  it('validates manual axes and series when columns change', () => {
    const rows = [{ name: 'A', debt: 15, sales: 30 }, { name: 'B', debt: 0, sales: 12 }];
    const profile = detectChartSpec(columns('name', 'debt', 'sales'), rows)!;
    assert.deepEqual(resolveChartSelection(profile, { type: 'line', dimension: 'sales', measures: ['sales', 'removed'] }),
      { type: 'line', dimension: 'sales', measures: ['debt'] });
    assert.deepEqual(resolveChartSelection(profile, { type: 'donut', dimension: 'removed', measures: ['sales', 'debt'] }),
      { type: 'donut', dimension: 'name', measures: ['sales'] });
    assert.deepEqual(resolveChartSelection(profile, null), profile.recommended);
  });

  it('keeps missing values distinct from zero and rejects invalid parts of a whole', () => {
    assert.deepEqual([null, ' ', false, 'bad', Infinity, 0, '15.20', '1,234.50', '12,5'].map(parseCellNumber),
      [null, null, null, null, null, 0, 15.2, 1234.5, 12.5]);
    const valid = (values: (number | null)[]) => supportsDonut(values.map(value => ({ label: '', coordinate: null, values: [value] })));
    assert.equal(valid([0, 2]), true);
    for (const values of [[], [0, 0], [1, -2], [1, null]]) assert.equal(valid(values), false);
  });
});
