import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { IReadQueryExecutor, QueryResult } from '../ports/IReadQueryExecutor';
import { SchemaReader } from './schema-reader';

function result(rows: QueryResult['rows']): QueryResult {
  return { rows, rowCount: rows.length, truncated: false };
}

it('preserves physical names and FK metadata when Gedemin label tables are missing', async () => {
  const executor: IReadQueryExecutor = {
    async execute(sql, params) {
      if (/JOIN AT_/i.test(sql)) throw new Error('Table unknown: optional metadata');
      if (sql.includes(' AS FK_REF_TABLE')) {
        return result([{ FIELD_NAME: 'PARENT_ID', FK_REF_TABLE: 'PARENT' }]);
      }
      if (sql.includes(' AS CONSTRAINT_TYPE')) return result([]);
      assert.match(sql, /RDB\$SYSTEM_FLAG/);
      assert.match(sql, /RDB\$VIEW_BLR IS NULL/);
      if (sql.includes('FROM RDB$RELATION_FIELDS RF')) {
        assert.equal(params?.tableName, 'CHILD');
        return result([{ TABLE_NAME: 'CHILD', FIELD_NAME: 'PARENT_ID' }]);
      }
      assert.equal(params?.q, 'CHILD');
      return result([{ TABLE_NAME: 'CHILD' }]);
    },
  };
  const catalog = new SchemaReader(executor);
  assert.deepEqual(await catalog.searchTables('child'), [{ tableName: 'CHILD' }]);
  assert.deepEqual(await catalog.searchFields('parent', 'child'), [{ tableName: 'CHILD', fieldName: 'PARENT_ID' }]);
  assert.equal((await catalog.describeTable('child'))[0]?.refTable, 'PARENT');
});

it('reports a catalog timeout instead of treating it as missing labels', async () => {
  let attempts = 0;
  const catalog = new SchemaReader({ execute: async () => {
    attempts++;
    throw new Error('Query timed out');
  } });
  await assert.rejects(catalog.searchFields('id'), /timed out/);
  assert.equal(attempts, 1);
});
