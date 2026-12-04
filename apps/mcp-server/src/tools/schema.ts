import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { mapDbError, toolSuccess } from '../lib/tool-result.js';

const query = z.string().trim().min(1).max(255).describe('One name or label fragment in the language of the catalog.');
const tableName = z.string().trim().min(1).max(63);
const limit = z.number().int().min(1).max(100).default(30);
const readOnly = { readOnlyHint: true };

async function catalogResult(read: (db: import('@mcp-nexus/db-firebird').DbServices) => Promise<Record<string, unknown>>) {
  try {
    const { requireDbServices } = await import('@mcp-nexus/db-firebird');
    return await toolSuccess(await read(requireDbServices()));
  } catch (error) {
    return mapDbError(error);
  }
}

export function registerSchemaTools(server: McpServer): void {
  server.registerTool('search_tables', {
    description: 'Find user tables by physical identifier, localized Gedemin title or description. Try a short fragment in the catalog language. Inspect candidates using describe_table.',
    annotations: readOnly,
    inputSchema: z.object({ query, limit }),
  }, ({ query, limit }) => catalogResult(async db => ({
    query, tables: await db.searchTables.run(query, limit),
  })));

  server.registerTool('list_tables', {
    description: 'Browse user tables in physical name order. Pass nextOffset as offset to read the next page.',
    annotations: readOnly,
    inputSchema: z.object({ offset: z.number().int().min(0).max(2147483647).default(0), limit }),
  }, ({ offset, limit }) => catalogResult(async db => {
    const page = await db.listTables.run({ offset, limit: limit + 1 });
    return { tables: page.slice(0, limit), nextOffset: page.length > limit ? offset + limit : null };
  }));

  server.registerTool('describe_table', {
    description: 'Inspect the columns, types, localized labels, primary keys and referenced tables of a user table. Use before constructing a join.',
    annotations: readOnly,
    inputSchema: z.object({ tableName }),
  }, ({ tableName }) => catalogResult(async db => ({ ...await db.describeTable.run(tableName) })));

  server.registerTool('search_fields', {
    description: 'Find columns by physical name or localized field title across all user tables, or limit the search to one tableName. Every match identifies its table and field.',
    annotations: readOnly,
    inputSchema: z.object({ query, tableName: tableName.optional(), limit }),
  }, ({ query, tableName, limit }) => catalogResult(async db => ({
    query, fields: await db.searchFields.run(query, tableName, limit),
  })));
}
