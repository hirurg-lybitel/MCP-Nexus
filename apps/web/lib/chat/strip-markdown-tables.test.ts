import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Message, TableDisplayData } from '@/types';
import { stripMarkdownTables, presentedTablesByMessage } from './strip-markdown-tables';

const table: TableDisplayData = { columns: [{ key: 'name', label: 'Клиент' }, { key: 'sum', label: 'Сумма' }],
  rows: [{ name: 'А', sum: '12.30' }, { name: 'Б', sum: '4' }] };
const md = '| Клиент | Сумма |\n|---|---|\n| А | 12.30 |\n| Б | 4 |';

it('removes an exact duplicate and keeps the separate conclusion', () => {
  assert.equal(stripMarkdownTables(md + '\n\nСвязаться с А.', 'ru', [table]), 'Связаться с А.');
});
it('keeps recommendations, partial matches, truncated and fenced tables', () => {
  for (const other of [md.replace('Сумма', 'Рост'), md.replace('12.30', '12.31'), md.split('\n').slice(0, 3).join('\n'), '~~~\n' + md + '\n~~~']) {
    assert.equal(stripMarkdownTables(other, 'ru', [table]), other);
  }
  assert.equal(stripMarkdownTables(md, 'ru', [{ ...table, meta: { truncated: true } }]), md);
});
it('matches only earlier presentations in the same saved turn', () => {
  const messages = ['user','assistant','assistant','user','assistant'].map((role, i) => ({
    role, id: String(i), content: '', timestamp: new Date(), ...(i === 1 ? { tableData: table } : {}),
  })) as Message[];
  const byId = presentedTablesByMessage(JSON.parse(JSON.stringify(messages)));
  assert.deepEqual(byId.get('2'), [table]);
  assert.equal(byId.has('4'), false);
});
