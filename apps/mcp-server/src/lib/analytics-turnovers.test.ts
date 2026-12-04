import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareAnalyticsTurnoversSql, type TurnoverScope } from './analytics-turnovers.js';
import { discoverCostArticleFields } from './cost-article-field.js';

const scope: TurnoverScope = {
  accountKeys: [87123, 87124],
  companyKey: 12345,
  allHoldingCompanies: false,
  includeInternal: false,
  side: 'debit',
  baseline: { dateBegin: '2024-02-01', dateEnd: '2024-02-29' },
  comparison: { dateBegin: '2024-04-01', dateEnd: '2024-04-30' },
};

const candidates = [
  { FIELDNAME: 'USR$DIM_X', FIELDLABEL: 'Статья затрат', DICTIONARY_LABEL: 'Статьи затрат цеха' },
  { FIELDNAME: 'USR$DIM_Y', FIELDLABEL: 'Код статьи', DICTIONARY_LABEL: 'Cost categories' },
  { FIELDNAME: 'USR$OTHER', FIELDLABEL: 'Направление деятельности', DICTIONARY_LABEL: null },
];

function fixture(populated: string[], attached: string[] = []) {
  const samples: string[] = [];
  const db = {
    executeSql: {
      async run(sql: string) {
        if (sql.includes('LEFT JOIN at_relations')) return { rows: candidates };
        if (sql.includes('FROM ac_accanalyticsext')) {
          return { rows: attached.map((name) => ({ FIELDNAME: name, LNAME: name })) };
        }
        const field = /e\."([^"]+)"/.exec(sql)?.[1];
        assert.ok(field);
        samples.push(field);
        return { rows: populated.includes(field) ? [{ EXAMPLE_VALUE: '846013' }] : [] };
      },
    },
  };
  const names = async () => new Map([['846013', 'Электроэнергия']]);
  return { db, names, samples };
}

describe('cost article discovery', () => {
  it('uses a populated dictionary caption even with no configured analytics', async () => {
    const { db, names, samples } = fixture(['USR$DIM_Y', 'USR$OTHER']);
    const fields = await discoverCostArticleFields(db, scope, names);
    assert.deepEqual(fields, [{
      fieldName: 'USR$DIM_Y', fieldLabel: 'Код статьи',
      dictionaryLabel: 'Cost categories', example: 'Электроэнергия',
    }]);
    assert.deepEqual(samples, ['USR$DIM_X', 'USR$DIM_Y']);
  });

  it('returns both populated candidates at the same priority', async () => {
    const { db, names } = fixture(['USR$DIM_X', 'USR$DIM_Y']);
    const fields = await discoverCostArticleFields(db, scope, names);
    assert.deepEqual(fields.map((f) => f.fieldName), ['USR$DIM_X', 'USR$DIM_Y']);
  });

  it('prefers a configured field among equally suitable populated fields', async () => {
    const { db, names } = fixture(['USR$DIM_X', 'USR$DIM_Y'], ['USR$DIM_Y']);
    const fields = await discoverCostArticleFields(db, scope, names);
    assert.deepEqual(fields.map((f) => f.fieldName), ['USR$DIM_Y']);
  });

  it('reports missing cost articles without choosing an unrelated configured analytic', async () => {
    const { db, names } = fixture(['USR$OTHER'], ['USR$OTHER']);
    assert.deepEqual(await discoverCostArticleFields(db, scope, names), []);
  });
});

describe('analytics comparison query', () => {
  it('computes signed deltas and full totals before ranking, with inclusive date boundaries', () => {
    const sql = compareAnalyticsTurnoversSql(scope, 'USR$DIM_X', 3);
    assert.match(sql, /e\.entrydate < DATE '2024-03-01'/);
    assert.match(sql, /e\.entrydate < DATE '2024-05-01'/);
    assert.match(sql, /e\.accountpart = 'D'/);
    assert.match(sql, /operation\.isinternal = 1/);
    assert.match(sql, /SUM\(CASE WHEN article IS NULL THEN comp_amt ELSE 0 END\)/);
    assert.match(sql, /SELECT FIRST 3 article, base_amt, comp_amt, comp_amt - base_amt AS delta_amt/);
    assert.match(sql, /ORDER BY delta_amt DESC, article/);
    assert.doesNotMatch(sql, /ABS\(/);
  });

  it('can include internal movements and use credit turnovers', () => {
    const sql = compareAnalyticsTurnoversSql({ ...scope, includeInternal: true, side: 'credit' }, 'USR$DIM_Y', 5);
    assert.match(sql, /e\.accountpart = 'C'/);
    assert.match(sql, /THEN e\.creditncu ELSE 0 END/);
    assert.doesNotMatch(sql, /isinternal/);
  });
});
