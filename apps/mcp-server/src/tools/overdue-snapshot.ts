import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { nextSaldoDate, saldoDateParam } from '../lib/saldo-date.js';
import { formatMoney } from '../lib/money.js';
import { mapDbError, toolSuccess } from '../lib/tool-result.js';

/** Some Gedemin configurations publish a mobile receivables register without a company dimension. */
export function registerOverdueSnapshotTool(server: McpServer) {
  server.registerTool('get_overdue_snapshot', {
    title: 'Срез регистра просроченной дебиторской задолженности',
    description: 'Find the latest available dated snapshot of the optional Gedemin mobile receivables register on or before dateEnd. Largest distinct overdue entries with customer, contract and recorded days. Database-wide register with no company filter. Do not equate its entries with an account balance or confirmed contractual arrears on another date.',
    inputSchema: z.object({ dateEnd: saldoDateParam, limit: z.number().int().min(1).max(100).default(10) }),
    outputSchema: z.object({ source: z.string().optional(), scope: z.string().optional(), dateEnd: z.string().optional(),
      snapshotDate: z.string().nullable().optional(), available: z.boolean().optional(), rows: z.array(z.object({
        analyticsName: z.string(), contractNumber: z.string(), overdueNcu: z.string(), daysOverdue: z.number().nullable(),
        debtDate: z.string().nullable(),
      })).optional(), dataCutoff: z.string().nullable().optional(), error: z.string().optional(), code: z.string().optional() }),
  }, async ({ dateEnd, limit }) => {
    try {
      const { requireDbServices } = await import('@mcp-nexus/db-firebird');
      const db = requireDbServices();
      const source = 'USR$GDMN_DEBT';
      const base = { source, scope: 'database register, no organization dimension', dateEnd };
      const definition = await db.executeSql.run(`SELECT TRIM(rf.rdb$field_name) AS colname
        FROM rdb$relation_fields rf WHERE rf.rdb$relation_name = 'USR$GDMN_DEBT'`);
      const names = new Set(definition.rows.map(row => String(row.COLNAME ?? row.colname).trim().toUpperCase()));
      const required = ['EDITIONDATE', 'USR$CONTACTKEY', 'USR$CONTRNUMBER', 'USR$SALDO_DEBT', 'USR$DAYLEFT', 'USR$DATEDEBT'];
      if (!required.every(field => names.has(field))) return toolSuccess({ ...base, available: false, snapshotDate: null, rows: [] });
      const latest = await db.executeSql.run(`SELECT CAST(MAX(d.editiondate) AS DATE) AS snapshot_date FROM usr$gdmn_debt d
        WHERE d.editiondate < DATE '${nextSaldoDate(dateEnd)}'`);
      const dateString = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) :
        String(value ?? '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
      const snapshotDate = dateString(latest.rows[0]?.SNAPSHOT_DATE ?? latest.rows[0]?.snapshot_date);
      if (!snapshotDate) return toolSuccess({ ...base, available: true, snapshotDate: null, rows: [] });
      const data = await db.executeSql.run(`SELECT FIRST ${limit} DISTINCT d.usr$contactkey, c.name AS customer_name,
        d.usr$contrnumber AS contract_number, d.usr$saldo_debt AS overdue_ncu,
        d.usr$dayleft AS days_overdue, d.usr$datedebt AS debt_date
        FROM usr$gdmn_debt d LEFT JOIN gd_contact c ON c.id = d.usr$contactkey
        WHERE d.editiondate >= DATE '${snapshotDate}' AND d.editiondate < DATE '${nextSaldoDate(snapshotDate)}'
        AND d.usr$saldo_debt > 0 ORDER BY 4 DESC, 1, 3, 5, 6`);
      const rows = data.rows.map(row => ({
        analyticsName: String(row.CUSTOMER_NAME ?? '').trim(), contractNumber: String(row.CONTRACT_NUMBER ?? '').trim(),
        overdueNcu: formatMoney(row.OVERDUE_NCU), daysOverdue: row.DAYS_OVERDUE == null ? null : Number(row.DAYS_OVERDUE),
        debtDate: dateString(row.DEBT_DATE),
      }));
      return toolSuccess({ ...base, available: true, snapshotDate, rows });
    } catch (error) { return mapDbError(error); }
  });
}
