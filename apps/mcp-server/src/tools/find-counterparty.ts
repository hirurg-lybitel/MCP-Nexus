import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { mapDbError, toolSuccess } from '../lib/tool-result.js';
import { listWorkingCompanies } from '../lib/working-company.js';

const inputSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe('Fragment of counterparty / contact name'),
  limit: z.number().int().min(1).max(100).optional().describe('Max rows (default 20)'),
});

const outputSchema = z.object({
  counterparties: z
    .array(
      z.object({
        id: z.union([z.number(), z.string()]),
        name: z.string(),
        contactType: z.union([z.number(), z.string(), z.null()]).optional(),
      })
    )
    .optional(),
  rowCount: z.number().optional(),
  workingCompanies: z.array(z.object({ companyKey: z.number(), name: z.string() })).optional(),
  matchingWorkingCompanies: z.array(z.object({ companyKey: z.number(), name: z.string() })).optional(),
  dataCutoff: z.string().nullable().optional(),
  error: z.string().optional(),
  code: z.string().optional(),
});

function esc(literal: string): string {
  return literal.replace(/'/g, "''");
}

export function registerFindCounterpartyTool(server: McpServer): void {
  server.registerTool(
    'find_counterparty',
    {
      title: 'Find counterparty',
      description:
        'Search GD_CONTACT by name fragment (companies and people). For accounting reports, ' +
        'use matchingWorkingCompanies for a name match. Other contacts are not necessarily reporting organizations. ' +
        'For a report on the connected database, a short label may not match any contact. ' +
        'When workingCompanies has one entry and no different legal entity is specified, run the report without companyKey and name the working organization shown in the report.',
      inputSchema,
      outputSchema,
    },
    async (args) => {
      const limit = args.limit ?? 20;
      const query = args.query.trim();
      const like = `%${esc(query)}%`;
      try {
        const { requireDbServices } = await import('@mcp-nexus/db-firebird');
        const db = requireDbServices();
        const sql = `
SELECT FIRST ${limit}
  c.id,
  c.name,
  c.contacttype
FROM gd_contact c
WHERE UPPER(c.name) LIKE UPPER('${like}')
ORDER BY c.name`;

        const result = await db.executeSql.run(sql);
        const counterparties = result.rows.map((row) => {
          const r = row as Record<string, unknown>;
          return {
            id: r.ID ?? r.id,
            name: String(r.NAME ?? r.name ?? ''),
            contactType: r.CONTACTTYPE ?? r.contacttype ?? null,
          };
        });
        const workingCompanies = await listWorkingCompanies(db).catch(() => undefined);
        const matchingWorkingCompanies = workingCompanies?.filter(({ name }) =>
          name.toLowerCase().includes(query.toLowerCase())
        );
        return toolSuccess({
          counterparties, rowCount: counterparties.length, workingCompanies, matchingWorkingCompanies,
        });
      } catch (error) {
        return mapDbError(error);
      }
    }
  );
}
