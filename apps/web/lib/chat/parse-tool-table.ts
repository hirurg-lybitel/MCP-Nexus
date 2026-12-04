import { AgentToolName } from '@/lib/agent/tool-names';
import type { TableDisplayData } from '@/types';
import { labelForColumn, normalizeColumnLabels } from './column-labels';
import { buildDisplayTableFromRows } from './column-picker';
import { columnMetaForKey, normalizeColumnMetaMap } from './column-meta';
import { parseAccountingToolTable } from './parse-accounting-table';
import { normalizeTableKeyFields } from './table-key-fields';

export { isSilentFirebirdToolUi, shouldShowToolCallPanel } from './tool-ui';
export {
  isAccountingTableTool,
  parseAccountingToolTable,
} from './parse-accounting-table';

/** Host agent tool — renders the chat data table. */
export const AGENT_PRESENT_TABLE_TOOL = AgentToolName.PresentQueryResult;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function resultRecord(text: string): Record<string, unknown> | null {
  try {
    const record = asRecord(JSON.parse(text));
    return record && !record.error ? record : null;
  } catch {
    return null;
  }
}

export function isSqlQueryTool(toolName: string): boolean {
  return toolName === 'run_sql' || toolName === 'execute_sql';
}

function sqlParams(input: Record<string, unknown>) {
  return asRecord(input.params) ?? undefined;
}

function paramValues(input: Record<string, unknown> | undefined): string {
  return JSON.stringify(Object.entries(input ?? {}).sort(([a], [b]) => a.localeCompare(b)));
}

/** Tracks the last SQL call in a single chat turn, including empty results and failures. */
export class FinalSqlResult {
  private latest: { sql: string; params?: Record<string, unknown>; result: Record<string, unknown> | null } | undefined;

  capture(input: Record<string, unknown>, result: string): void {
    const payload = resultRecord(result);
    this.latest = {
      sql: typeof input.sql === 'string' ? input.sql.trim() : '',
      params: sqlParams(input),
      result: Array.isArray(payload?.rows) ? payload : null,
    };
  }

  present(input: Record<string, unknown>): Record<string, unknown> | undefined {
    const sql = typeof input.sql === 'string' ? input.sql.trim() : '';
    const latest = this.latest;
    if (!sql && !latest) return undefined;
    if (!latest?.result || !sql || sql !== latest.sql || paramValues(sqlParams(input)) !== paramValues(latest.params)) {
      return {
        error: 'The web chat displays the final SQL result automatically. To customize it, pass the same SQL and parameters as the last successful query.',
        code: 'PRESENT_SQL_RESULT_MISMATCH',
      };
    }

    latest.result.title = input.title;
    latest.result.tableName = input.tableName;
    latest.result.columnLabels = input.columnLabels;
    return { rowCount: latest.result.rowCount, title: latest.result.title, truncated: latest.result.truncated };
  }

  table(defaultTitle: string): TableDisplayData | null {
    if (!this.latest?.result) return null;
    const { sql, params, result } = this.latest;
    return buildQueryResultTable({ ...result, sql, params }, defaultTitle, true);
  }

  hasRows(): boolean {
    const rows = this.latest?.result?.rows;
    return Array.isArray(rows) && rows.length > 0;
  }
}

export function parseTableFromToolResult(
  toolName: string,
  resultText: string
): TableDisplayData | null {
  if (toolName !== AGENT_PRESENT_TABLE_TOOL) {
    return parseAccountingToolTable(toolName, resultText);
  }

  const record = resultRecord(resultText);
  return record ? buildQueryResultTable(record) : null;
}

function buildQueryResultTable(
  record: Record<string, unknown>,
  defaultTitle = 'Query result',
  finalSql = false
): TableDisplayData | null {
  const rows = record.rows;
  if (!Array.isArray(rows)) {
    return null;
  }

  const rowObjects = rows
    .map(asRecord)
    .filter((r): r is Record<string, unknown> => r !== null);

  if (rowObjects.length === 0 && (!finalSql || rows.length > 0)) {
    return null;
  }

  const columnLabels = normalizeColumnLabels(record.columnLabels);
  const keyFields = normalizeTableKeyFields(record.keyFields);
  const columnMetaMap = normalizeColumnMetaMap(record.columnMeta);
  const built = buildDisplayTableFromRows(rowObjects, { keyFields });

  const title =
    typeof record.title === 'string' && record.title.trim()
      ? record.title.trim()
      : defaultTitle;

  const displayKeySet = new Set(built.columns);
  const allKeys = [...new Set(rowObjects.flatMap((row) => Object.keys(row)))];
  const displayKeys = finalSql ? allKeys.filter((key) => displayKeySet.has(key)) : built.columns;
  const columns = displayKeys.map((key) => ({
    key,
    label: labelForColumn(key, columnLabels),
    meta: columnMetaForKey(columnMetaMap, key),
  }));

  const hiddenColumns = allKeys
    .filter((key) => !displayKeySet.has(key))
    .sort()
    .map((key) => ({
      key,
      label: labelForColumn(key, columnLabels),
      meta: columnMetaForKey(columnMetaMap, key),
    }));

  const sql =
    typeof record.sql === 'string' && record.sql.trim()
      ? record.sql.trim()
      : undefined;
  const tableName =
    typeof record.tableName === 'string' && record.tableName.trim()
      ? record.tableName.trim()
      : undefined;
  const params =
    record.params &&
    typeof record.params === 'object' &&
    !Array.isArray(record.params)
      ? (record.params as Record<string, unknown>)
      : undefined;

  return {
    title,
    ...(finalSql ? { forceTable: true } : {}),
    columns,
    hiddenColumns:
      hiddenColumns.length > 0 ? hiddenColumns : undefined,
    rows: rowObjects,
    sql,
    params,
    tableName,
    meta: {
      rowCount:
        typeof record.rowCount === 'number'
          ? record.rowCount
          : rowObjects.length,
      truncated: Boolean(record.truncated),
      hiddenColumnCount: built.hiddenColumnCount,
      allColumnCount: built.allColumnCount,
      keyFields,
    },
  };
}
