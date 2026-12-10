import type { Message, TableDisplayData } from '@/types';
import type { Locale } from '@/lib/i18n/types';
import { translate } from '@/lib/i18n/get-messages';

function cells(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
}

function matchesTable(lines: string[], table: TableDisplayData): boolean {
  if (lines.length !== table.rows.length + 2 || table.meta?.truncated) return false;
  const headers = cells(lines[0]);
  if (headers.length !== table.columns.length || !table.columns.every((column, i) =>
    headers[i] === column.label || headers[i] === column.key)) return false;
  return table.rows.every((row, i) => {
    const values = cells(lines[i + 2]);
    return values.length === headers.length && table.columns.every((column, j) =>
      values[j] === String(row[column.key] ?? '').trim());
  });
}

/** Match only complete, unambiguous GFM tables. Preserve formatted or derived summaries. */
export function stripMarkdownTables(text: string, locale: Locale, tables: readonly TableDisplayData[]): string {
  if (!tables.length) return text;
  const lines = text.split('\n');
  const kept: string[] = [];
  let removed = false;
  let fence = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = '';
    if (!fence && line.trim().startsWith('|') && /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(lines[i + 1] ?? '')) {
      let end = i + 2;
      while (end < lines.length && lines[end].trim().startsWith('|')) end++;
      const block = lines.slice(i, end);
      if (tables.some(table => matchesTable(block, table))) {
        removed = true;
        i = end - 1;
        continue;
      }
    }
    kept.push(line);
  }
  if (!removed) return text;
  return kept.join('\n').trim() || translate(locale, 'chat.tableAboveFallback');
}

export function presentedTablesByMessage(messages: readonly Message[]): Map<string, TableDisplayData[]> {
  const result = new Map<string, TableDisplayData[]>();
  let tables: TableDisplayData[] = [];
  for (const message of messages) {
    if (message.role === 'user') tables = [];
    else if (message.tableData) tables = [...tables, message.tableData];
    else if (message.role === 'assistant' && !message.toolName && tables.length) result.set(message.id, tables);
  }
  return result;
}
