import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  flattenAccountingRow,
  parseAccountingToolTable,
} from './parse-accounting-table';
import { parseTableFromToolResult } from './parse-tool-table';

it('preserves all delivered trial-balance rows and keeps account codes as text', () => {
  const accounts = Array.from({ length: 344 }, (_, i) => ({ ACCOUNT_ALIAS: '01.1', DEBIT: i }));
  const result = parseAccountingToolTable('get_trial_balance', JSON.stringify({ accounts, rowCount: accounts.length }));
  assert.equal(result?.rows.length, 344);
  assert.equal(result?.meta?.truncated, false);
  assert.equal(result?.columns.find(column => column.key === 'ACCOUNT_ALIAS')?.meta?.fieldType, 'VARCHAR');
});

it('displays the journal counterparties separately from the aggregate', () => {
  const payload = JSON.stringify({ accountAlias: '51', rows: [{
    alias: '51', ncuDebit: '3', correspondence: [{ corrAlias: '62.1', ncuDebit: '3' }],
  }] });
  const summary = parseAccountingToolTable('get_journal_order', payload);
  const details = parseAccountingToolTable('get_journal_order', payload, 'correspondence');
  assert.equal(summary?.rows[0]?.correspondence, undefined);
  assert.equal(details?.rows[0]?.corrAlias, '62.1');
  assert.equal(details?.forceTable, true);
});

it('keeps national currency columns visible in a saved trial balance', () => {
  const rows = [{
    ALIAS: '001', NAME: 'Средства', NCU_BEGIN_DEBIT: '12.8', NCU_BEGIN_CREDIT: '0',
    NCU_DEBIT: '3.2', NCU_CREDIT: '1', NCU_END_DEBIT: '15', NCU_END_CREDIT: '0',
    CURR_DEBIT: '0', EQ_CREDIT: '0',
  }];
  const table = parseAccountingToolTable('run_report_config', JSON.stringify({ rows }));
  assert.deepEqual(table?.columns.map(column => column.key), [
    'ALIAS', 'NAME', 'NCU_BEGIN_DEBIT', 'NCU_BEGIN_CREDIT', 'NCU_DEBIT',
    'NCU_CREDIT', 'NCU_END_DEBIT', 'NCU_END_CREDIT',
  ]);
  assert.equal(table?.rows[0]?.NCU_BEGIN_DEBIT, '12.8');
  assert.deepEqual(table?.hiddenColumns?.map(column => column.key), ['CURR_DEBIT', 'EQ_CREDIT']);
});

describe('flattenAccountingRow', () => {
  it('drops nested objects and counts arrays', () => {
    assert.deepEqual(
      flattenAccountingRow({
        alias: '60',
        ncuDebit: '1',
        correspondence: [{ corrAlias: '51' }, { corrAlias: '52' }],
        meta: { x: 1 },
      }),
      {
        alias: '60',
        ncuDebit: '1',
        correspondence: 2,
      }
    );
  });
});

describe('parseAccountingToolTable', () => {
  it('parses trial balance accounts into a UI table', () => {
    const table = parseAccountingToolTable(
      'get_trial_balance',
      JSON.stringify({
        dateBegin: '2025-12-01',
        dateEnd: '2025-12-31',
        accounts: [
          {
            ACCOUNT_ALIAS: '51',
            ACCOUNT_NAME: 'Расчётный счёт',
            DEBIT: '10',
            CREDIT: '0',
          },
          {
            ACCOUNT_ALIAS: '60',
            ACCOUNT_NAME: 'Поставщики',
            DEBIT: '0',
            CREDIT: '5',
          },
        ],
        rowCount: 2,
        totals: { debit: '10', credit: '5' },
      })
    );
    assert.ok(table);
    assert.equal(table!.title, 'ОСВ 2025-12-01 – 2025-12-31');
    assert.equal(table!.rows.length, 2);
    assert.ok(table!.columns.some((c) => c.key === 'ACCOUNT_ALIAS'));
  });

  it('parses account analysis rows with names', () => {
    const table = parseAccountingToolTable(
      'get_account_analysis',
      JSON.stringify({
        accountKey: 344600,
        accountAlias: '90',
        rows: [
          {
            alias: '90.2-3',
            accountName: 'НДС от основной реализации',
            corrAlias: '68',
            corrAccountName: 'Налоги',
            ncuDebit: '0',
            ncuCredit: '100',
          },
        ],
        rowCount: 1,
      })
    );
    assert.ok(table);
    assert.equal(table!.title, 'Анализ счёта 90');
    assert.equal(table!.rows[0]?.accountName, 'НДС от основной реализации');
  });

  it('returns null for summaryOnly balance without rows', () => {
    assert.equal(
      parseAccountingToolTable(
        'get_balance',
        JSON.stringify({
          accountAlias: '62',
          dateEnd: '2025-12-31',
          summaryOnly: true,
          rowCount: 0,
          totals: { debitNcu: '823.864', creditNcu: '0' },
        })
      ),
      null
    );
  });

  it('is wired through parseTableFromToolResult', () => {
    const table = parseTableFromToolResult(
      'get_account_card',
      JSON.stringify({
        accountKey: 355100,
        entries: [
          {
            entryDate: '2025-12-01',
            alias: '51',
            corrAlias: '62',
            ncuDebit: '10',
            ncuCredit: '0',
          },
        ],
      })
    );
    assert.ok(table?.title);
    assert.match(table.title, /Карта счёта/);
  });
});

it('renders audited balances and changes from the same analytic scope', () => {
  const report = { fieldLabel: 'Клиент', accountAlias: '62', comparison: {
    dateBegin: '2025-11-30', dateEnd: '2025-12-31', current: { debitNcu: '31460105.0036' },
    previous: { debitNcu: '32316615.6933' }, change: { debitNcu: '-856510.6897' },
  } };
  const table = parseAccountingToolTable('get_analytics_balance', JSON.stringify(report), 'comparison');
  assert.deepEqual(table?.rows.map(row => row.debitNcu), ['32316615.6933','31460105.0036','-856510.6897']);
});

it('displays the monthly settlement amounts and branch membership before flattening detail rows', () => {
  const report = { rows: [{ month: '2025-12', customerSettlements: { salesNcu: '48364015.54',
    paymentsNcu: '48975875.18', revenueAccounts: ['90.1.1'], cashAccounts: ['51.2','52.1.1','55.11','57.4'] } }] };
  const rows = parseAccountingToolTable('get_journal_order', JSON.stringify(report), 'settlements')?.rows;
  assert.equal(rows?.[0]?.paymentsNcu, '48975875.18');
  assert.equal(rows?.[0]?.cashAccounts, '51.2, 52.1.1, 55.11, 57.4');
});
