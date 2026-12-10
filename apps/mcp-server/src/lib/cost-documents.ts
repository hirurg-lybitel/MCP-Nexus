import { inPeriod, movementFilter, type TurnoverScope } from './analytics-turnovers.js';
import { isSafeIdent } from './analytics-field.js';
import { compareMoney } from './money.js';

type Db = { executeSql: { run(sql: string, params?: undefined, options?: { applyRowLimit: boolean }): Promise<{ rows: Record<string, unknown>[] }> } };

// Optional Gedemin document classes. Discover the installed columns before joining a class.
const layouts = {
  materials: { 'USR$INV_SPENDLINE': ['DOCUMENTKEY','FROMCARDKEY','QUANTITY'], INV_CARD: ['ID','GOODKEY'] },
  distribution: { 'USR$VBPF_DOCDISTR': ['DOCUMENTKEY','USR$GOOD'], 'USR$VBPF_DOCDISTRLINE': ['DOCUMENTKEY','USR$GOODKEY','USR$QUANTITY'] },
} as const;

export async function costDocumentEvidence(db: Db, scope: TurnoverScope, field: string, ids: string[]) {
  if (!ids.length || !isSafeIdent(field) || !ids.every(id => /^\d+$/.test(id)) ||
      scope.side !== 'debit' || scope.baseline.dateEnd >= scope.comparison.dateBegin) return [];
  const metadata = await db.executeSql.run(`SELECT TRIM(rdb$relation_name) AS REL, TRIM(rdb$field_name) AS COL
    FROM rdb$relation_fields WHERE rdb$relation_name IN ('USR$INV_SPENDLINE','INV_CARD','USR$VBPF_DOCDISTR','USR$VBPF_DOCDISTRLINE')`);
  const columns = new Set(metadata.rows.map(r => String(r.REL) + '.' + String(r.COL)));
  const has = (layout: Record<string, readonly string[]>) => Object.entries(layout).every(([table, fields]) =>
    fields.every(f => columns.has(table + '.' + f)));
  const evidence = [];
  for (const [source, layout] of Object.entries(layouts)) {
    if (!has(layout)) continue;
    const material = source === 'materials';
    const joins = material
      ? 'JOIN usr$inv_spendline l ON l.documentkey=p.line_id JOIN inv_card card ON card.id=l.fromcardkey JOIN gd_good g ON g.id=card.goodkey'
      : 'JOIN usr$vbpf_docdistrline l ON l.documentkey=p.line_id JOIN usr$vbpf_docdistr h ON h.documentkey=p.header_id JOIN gd_good g ON g.id=COALESCE(l.usr$goodkey,h.usr$good)';
    const quantity = material ? 'l.quantity' : 'l.usr$quantity';
    // Collapse postings to their original document line before attaching its physical quantity.
    const sql = `WITH postings AS (
      SELECT e."${field}" AS article, e.masterdockey AS header_id, e.documentkey AS line_id,
        CASE WHEN ${inPeriod(scope.baseline)} THEN 0 ELSE 1 END AS period_no, SUM(e.debitncu) AS amount
      FROM ac_entry e WHERE ${movementFilter(scope)} AND e."${field}" IN (${ids.join(',')})
      GROUP BY 1,2,3,4
    ), lines AS (
      SELECT p.article, p.period_no, g.id AS item_id, g.name AS item_name, p.amount,
        CASE WHEN LOWER(TRIM(u.name)) IN ('тонн','тонна','т','т.','кг','kg') THEN 'кг' ELSE TRIM(u.name) END AS unit_name,
        CAST(${quantity} AS DECIMAL(18,6)) * CASE WHEN LOWER(TRIM(u.name)) IN ('тонн','тонна','т','т.') THEN 1000 ELSE 1 END AS qty
      FROM postings p ${joins} JOIN gd_value u ON u.id=g.valuekey
      WHERE ${quantity} IS NOT NULL AND ${quantity}<>0
    ), items AS (
      SELECT article, unit_name, item_id, item_name,
        SUM(CASE WHEN period_no=0 THEN qty ELSE 0 END) AS q0, SUM(CASE WHEN period_no=1 THEN qty ELSE 0 END) AS q1,
        SUM(CASE WHEN period_no=0 THEN amount ELSE 0 END) AS a0, SUM(CASE WHEN period_no=1 THEN amount ELSE 0 END) AS a1
      FROM lines GROUP BY 1,2,3,4
    ), ranked AS (
      SELECT items.*, SUM(q0) OVER w AS tq0, SUM(q1) OVER w AS tq1, SUM(a0) OVER w AS ta0, SUM(a1) OVER w AS ta1,
        ROW_NUMBER() OVER (PARTITION BY article, unit_name ORDER BY a1-a0 DESC, item_id) AS pos
      FROM items WINDOW w AS (PARTITION BY article, unit_name)
    )
    SELECT CAST(article AS VARCHAR(40)) AS ARTICLE, unit_name AS UNIT, item_name AS ITEM,
      CAST(tq0 AS VARCHAR(48)) AS BASE_QTY, CAST(tq1 AS VARCHAR(48)) AS END_QTY, CAST(tq1-tq0 AS VARCHAR(48)) AS QTY_CHANGE,
      CAST(ta0 AS VARCHAR(48)) AS BASE_AMOUNT, CAST(ta1 AS VARCHAR(48)) AS END_AMOUNT,
      CAST(CAST(CAST(ta0 AS DECFLOAT(34))/NULLIF(tq0,0) AS DECIMAL(18,4)) AS VARCHAR(45)) AS BASE_RATE,
      CAST(CAST(CAST(ta1 AS DECFLOAT(34))/NULLIF(tq1,0) AS DECIMAL(18,4)) AS VARCHAR(45)) AS END_RATE,
      CAST(q0 AS VARCHAR(48)) AS ITEM_BASE_QTY, CAST(q1 AS VARCHAR(48)) AS ITEM_END_QTY,
      CAST(a0 AS VARCHAR(48)) AS ITEM_BASE_AMOUNT, CAST(a1 AS VARCHAR(48)) AS ITEM_END_AMOUNT
    FROM ranked WHERE pos=1 ORDER BY article, ta1 DESC, unit_name`;
    const result = await db.executeSql.run(sql, undefined, { applyRowLimit: false });
    evidence.push(...result.rows.map(row => ({
      source, analyticsValue: String(row.ARTICLE), unit: String(row.UNIT),
      matchedLines: {
        baselineQuantity: String(row.BASE_QTY), comparisonQuantity: String(row.END_QTY), quantityChange: String(row.QTY_CHANGE),
        baselineAmountNcu: String(row.BASE_AMOUNT), comparisonAmountNcu: String(row.END_AMOUNT),
        baselineValuePerUnit: row.BASE_RATE == null ? null : String(row.BASE_RATE),
        comparisonValuePerUnit: row.END_RATE == null ? null : String(row.END_RATE),
      },
      leadingItem: {
        name: String(row.ITEM), baselineQuantity: String(row.ITEM_BASE_QTY), comparisonQuantity: String(row.ITEM_END_QTY),
        baselineAmountNcu: String(row.ITEM_BASE_AMOUNT), comparisonAmountNcu: String(row.ITEM_END_AMOUNT),
      },
    })));
  }
  return evidence.sort((a,b) => compareMoney(b.matchedLines.comparisonAmountNcu, a.matchedLines.comparisonAmountNcu));
}

