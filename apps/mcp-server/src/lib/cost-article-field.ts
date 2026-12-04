import { isSafeIdent, listAccountAnalyticsFields } from './analytics-field.js';
import { analyticsValueSampleSql, type TurnoverScope } from './analytics-turnovers.js';

type SqlDb = { executeSql: { run: (sql: string) => Promise<{ rows: Record<string, unknown>[] }> } };

export type ArticleField = {
  fieldName: string;
  fieldLabel: string;
  dictionaryLabel: string | null;
  example: string;
};

function costArticleScore(label: string): number {
  const words = label.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
  if (/^(стать[ия] (затрат|расходов)|артыкул(?:ы)? (выдаткаў|затрат)|(?:cost|expense) (?:articles?|items?|categor(?:y|ies)))$/u.test(words)) return 3;
  if (/\b(?:cost|expense) (?:articles?|items?|categor(?:y|ies))\b/u.test(words)) return 2;
  if (/(?:^| )стать\p{L}* (?:\p{L}+ )?(?:затрат\p{L}*|расход\p{L}*)(?: |$)/u.test(words)) return 2;
  return 0;
}

export async function discoverCostArticleFields(
  db: SqlDb,
  scope: TurnoverScope,
  lookupNames: (fieldName: string, ids: string[]) => Promise<Map<string, string>>,
): Promise<ArticleField[]> {
  const result = await db.executeSql.run(`
SELECT TRIM(rf.fieldname) AS FIELDNAME, TRIM(rf.lname) AS FIELDLABEL,
  TRIM(r.lname) AS DICTIONARY_LABEL
FROM at_relation_fields rf
JOIN rdb$relation_fields rf_col ON rf_col.rdb$relation_name = 'AC_ENTRY'
  AND rf_col.rdb$field_name = rf.fieldname
JOIN rdb$fields col ON col.rdb$field_name = rf_col.rdb$field_source
LEFT JOIN at_fields f ON f.fieldname = rf.fieldsource
LEFT JOIN at_relations r ON r.relationname = f.reftable
WHERE rf.relationname = 'AC_ENTRY'
  AND rf.fieldname STARTING WITH 'USR$'
  AND col.rdb$field_type IN (7, 8, 12, 13, 14, 16, 23, 26, 35, 37)
ORDER BY 1`);
  const configured = await listAccountAnalyticsFields(db, scope.accountKeys);
  const candidates = result.rows.flatMap((row) => {
    const fieldName = String(row.FIELDNAME ?? '').trim();
    const fieldLabel = String(row.FIELDLABEL ?? '').trim() || fieldName;
    const dictionaryLabel = String(row.DICTIONARY_LABEL ?? '').trim() || null;
    const score = Math.max(costArticleScore(fieldLabel), costArticleScore(dictionaryLabel ?? ''));
    if (!score || !isSafeIdent(fieldName)) return [];
    return [{
      fieldName, fieldLabel, dictionaryLabel,
      priority: score * 2 + Number(configured.some((field) => field.fieldName === fieldName)),
    }];
  });
  const priorities = [...new Set(candidates.map((field) => field.priority))].sort((a, b) => b - a);
  for (const priority of priorities) {
    const matches: ArticleField[] = [];
    for (const { priority: _priority, ...field } of candidates.filter((item) => item.priority === priority)) {
      const sample = await db.executeSql.run(analyticsValueSampleSql(scope, field.fieldName));
      const value = String(sample.rows[0]?.EXAMPLE_VALUE ?? '').trim();
      if (!value) continue;
      const names = await lookupNames(field.fieldName, [value]);
      matches.push({ ...field, example: names.get(value) ?? value });
    }
    if (matches.length) return matches;
  }
  return [];
}
