import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { barChartScale, detectChartSpec } from './table-chart-detect';

describe('barChartScale', () => {
  it('draws positive-only amounts to the right of zero', () => {
    assert.deepEqual(barChartScale([15, 30], 200, 500), {
      zero: 200,
      bars: [{ x: 200, end: 350, width: 150 }, { x: 200, end: 500, width: 300 }],
    });
  });

  it('draws negative-only amounts to the left of zero', () => {
    assert.deepEqual(barChartScale([-15, -30], 200, 500), {
      zero: 500,
      bars: [{ x: 350, end: 350, width: 150 }, { x: 200, end: 200, width: 300 }],
    });
  });

  it('places mixed amounts and zero on a shared scale', () => {
    assert.deepEqual(barChartScale([-15, 30, 0], 200, 500), {
      zero: 300,
      bars: [{ x: 200, end: 200, width: 100 }, { x: 300, end: 500, width: 200 }, { x: 300, end: 300, width: 0 }],
    });
  });

  it('retains the axis for an all-zero set', () => {
    assert.deepEqual(barChartScale([0, 0], 200, 500), {
      zero: 200,
      bars: [{ x: 200, end: 200, width: 0 }, { x: 200, end: 200, width: 0 }],
    });
  });
});

describe('detectChartSpec', () => {
  const categoryQtyColumns = [
    { key: 'STATUS', label: 'Status' },
    { key: 'CNT', label: 'Count' },
  ];

  it('detects category + numeric columns', () => {
    const rows = [
      { STATUS: 'Open', CNT: 12 },
      { STATUS: 'Closed', CNT: 8 },
      { STATUS: 'Pending', CNT: 5 },
    ];
    const spec = detectChartSpec(categoryQtyColumns, rows);
    assert.equal(spec.chartable, true);
    if (spec.chartable) {
      assert.equal(spec.labelKey, 'STATUS');
      assert.equal(spec.valueKey, 'CNT');
      assert.equal(spec.chartType, 'bar');
    }
  });

  it('uses row index when no label column fits', () => {
    const rows = [
      { VALUE: 10 },
      { VALUE: 20 },
    ];
    const spec = detectChartSpec([{ key: 'VALUE', label: 'Value' }], rows);
    assert.equal(spec.chartable, true);
    if (spec.chartable) {
      assert.equal(spec.valueKey, 'VALUE');
      assert.equal(spec.useRowIndex, true);
    }
  });

  it('returns not chartable for all-text rows', () => {
    const rows = [
      { NAME: 'Alice', CITY: 'Minsk' },
      { NAME: 'Bob', CITY: 'Gomel' },
    ];
    const spec = detectChartSpec(
      [
        { key: 'NAME', label: 'Name' },
        { key: 'CITY', label: 'City' },
      ],
      rows
    );
    assert.equal(spec.chartable, false);
  });

  it('returns not chartable for too few rows', () => {
    const spec = detectChartSpec(categoryQtyColumns, [
      { STATUS: 'Open', CNT: 1 },
    ]);
    assert.equal(spec.chartable, false);
  });
});
