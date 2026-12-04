import type {
  ColumnInfo,
  FieldMatch,
  ISchemaReader,
  TablePage,
  TableInfo,
} from '../ports/ISchemaReader';
import type {
  FieldConstraintType,
  TableFieldConstraints,
} from '../ports/table-field-constraints';
import type { IReadQueryExecutor, QueryParams } from '../ports/IReadQueryExecutor';

const DEFAULT_SEARCH_LIMIT = 30;

const USER_TABLE_FILTER = 'COALESCE(R.RDB$SYSTEM_FLAG, 0) = 0 AND R.RDB$VIEW_BLR IS NULL';
const SEARCH_TERM = 'CAST(:q AS VARCHAR(255) CHARACTER SET UTF8)';

function tableCatalogSql(withLabels: boolean, search: boolean, page: boolean): string {
  const name = 'R.RDB$RELATION_NAME';
  const matches = [name];
  if (withLabels) matches.push('AR.LNAME', 'AR.LSHORTNAME', 'AR.DESCRIPTION');
  return `
    SELECT ${page ? 'FIRST (:limit) SKIP (:offset)' : ''}
      TRIM(${name}) AS TABLE_NAME
      ${withLabels ? ', AR.LNAME, AR.LSHORTNAME' : ''}
      ${withLabels && search ? ', AR.DESCRIPTION' : ''}
    FROM RDB$RELATIONS R
    ${withLabels ? 'LEFT JOIN AT_RELATIONS AR ON AR.RELATIONNAME = R.RDB$RELATION_NAME' : ''}
    WHERE ${USER_TABLE_FILTER}
      ${search ? `AND (${matches.map(field => `UPPER(${field}) CONTAINING ${SEARCH_TERM}`).join(' OR ')})` : ''}
    ORDER BY ${search ? `CASE WHEN UPPER(${name}) = ${SEARCH_TERM} THEN 0 ELSE 1 END,` : ''}
      ${name}`;
}

function fieldSearchSql(withLabels: boolean, scoped: boolean): string {
  return `
    SELECT FIRST (:limit) TRIM(RF.RDB$RELATION_NAME) AS TABLE_NAME,
      TRIM(RF.RDB$FIELD_NAME) AS FIELD_NAME ${withLabels ? ', AF.LNAME, AF.LSHORTNAME' : ''}
    FROM RDB$RELATION_FIELDS RF
    JOIN RDB$RELATIONS R ON R.RDB$RELATION_NAME = RF.RDB$RELATION_NAME
    ${withLabels ? `LEFT JOIN AT_RELATION_FIELDS AF ON AF.RELATIONNAME = RF.RDB$RELATION_NAME
      AND AF.FIELDNAME = RF.RDB$FIELD_NAME` : ''}
    WHERE ${USER_TABLE_FILTER}
      ${scoped ? 'AND RF.RDB$RELATION_NAME = :tableName' : ''}
      AND (UPPER(RF.RDB$FIELD_NAME) CONTAINING ${SEARCH_TERM}
        ${withLabels ? `OR UPPER(AF.LNAME) CONTAINING ${SEARCH_TERM}
          OR UPPER(AF.LSHORTNAME) CONTAINING ${SEARCH_TERM}` : ''})
    ORDER BY CASE WHEN UPPER(RF.RDB$FIELD_NAME) = ${SEARCH_TERM} THEN 0 ELSE 1 END,
      RF.RDB$RELATION_NAME, RF.RDB$FIELD_NAME`;
}

function describeTableSql(withLabels: boolean): string {
  return `
    SELECT TRIM(RF.RDB$FIELD_NAME) AS FIELD_NAME, TRIM(T.RDB$TYPE_NAME) AS FIELD_TYPE,
      F.RDB$FIELD_LENGTH AS FIELD_LENGTH, RF.RDB$NULL_FLAG AS NULL_FLAG,
      RF.RDB$FIELD_POSITION AS FIELD_POSITION,
      ${withLabels ? `ARF.LNAME, ARF.LSHORTNAME, AF.REFTABLE AS REF_TABLE,
        AF.REFLISTFIELD AS REF_LIST_FIELD, AR_REF.LNAME AS REF_TABLE_LNAME,` : ''}
      (
        SELECT FIRST 1 TRIM(target.RDB$RELATION_NAME)
        FROM RDB$RELATION_CONSTRAINTS fk
        JOIN RDB$INDEX_SEGMENTS seg ON seg.RDB$INDEX_NAME = fk.RDB$INDEX_NAME
        JOIN RDB$REF_CONSTRAINTS ref ON ref.RDB$CONSTRAINT_NAME = fk.RDB$CONSTRAINT_NAME
        JOIN RDB$RELATION_CONSTRAINTS target ON target.RDB$CONSTRAINT_NAME = ref.RDB$CONST_NAME_UQ
        WHERE fk.RDB$RELATION_NAME = RF.RDB$RELATION_NAME AND fk.RDB$CONSTRAINT_TYPE = 'FOREIGN KEY'
          AND seg.RDB$FIELD_NAME = RF.RDB$FIELD_NAME
        ORDER BY fk.RDB$CONSTRAINT_NAME
      ) AS FK_REF_TABLE
    FROM RDB$RELATION_FIELDS RF
    JOIN RDB$FIELDS F ON F.RDB$FIELD_NAME = RF.RDB$FIELD_SOURCE
    LEFT JOIN RDB$TYPES T ON T.RDB$TYPE = F.RDB$FIELD_TYPE AND T.RDB$FIELD_NAME = 'RDB$FIELD_TYPE'
    ${withLabels ? `LEFT JOIN AT_RELATION_FIELDS ARF ON ARF.RELATIONNAME = RF.RDB$RELATION_NAME
        AND ARF.FIELDNAME = RF.RDB$FIELD_NAME
      LEFT JOIN AT_FIELDS AF ON AF.FIELDNAME = ARF.FIELDSOURCE
      LEFT JOIN AT_RELATIONS AR_REF ON AR_REF.RELATIONNAME = AF.REFTABLE` : ''}
    WHERE RF.RDB$RELATION_NAME = :tableName
    ORDER BY RF.RDB$FIELD_POSITION`;
}

const TABLE_DISPLAY_NAME_SQL = `
SELECT TRIM(LNAME) AS LNAME, TRIM(LSHORTNAME) AS LSHORTNAME
FROM AT_RELATIONS
WHERE TRIM(RELATIONNAME) = :tableName
`;

const AT_FIELD_LABELS_SQL = `
SELECT
  TRIM(FIELDNAME) AS FIELD_NAME,
  TRIM(LNAME) AS LNAME,
  TRIM(LSHORTNAME) AS LSHORTNAME
FROM AT_RELATION_FIELDS
WHERE TRIM(RELATIONNAME) = :tableName
`;

/** PK/FK field names from Firebird system catalogs (per user schema). */
const TABLE_FIELD_CONSTRAINTS_SQL = `
SELECT
  TRIM(rc.RDB$CONSTRAINT_TYPE) AS CONSTRAINT_TYPE,
  TRIM(sg.RDB$FIELD_NAME) AS FIELD_NAME,
  TRIM(rc.RDB$CONSTRAINT_NAME) AS CONSTRAINT_NAME
FROM RDB$RELATION_CONSTRAINTS rc
JOIN RDB$INDEX_SEGMENTS sg ON rc.RDB$INDEX_NAME = sg.RDB$INDEX_NAME
WHERE TRIM(rc.RDB$RELATION_NAME) = :tableName
  AND rc.RDB$CONSTRAINT_TYPE IN ('PRIMARY KEY', 'FOREIGN KEY')
`;

function trimLabel(value: unknown): string | null {
  if (value == null) {
    return null;
  }
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function pickGedeminLabel(
  lname: unknown,
  lshortname: unknown
): string | null {
  return trimLabel(lname) ?? trimLabel(lshortname);
}

function normalizeFieldKey(key: string): string {
  return key.trim().toUpperCase();
}

function mapTableRow(row: Record<string, unknown>): TableInfo {
  const tableName = String(row.TABLE_NAME ?? '');
  const displayName = pickGedeminLabel(row.LNAME, row.LSHORTNAME);
  const description = trimLabel(row.DESCRIPTION);
  return {
    tableName,
    ...(displayName ? { displayName } : {}),
    ...(description ? { description } : {}),
  };
}

export class SchemaReader implements ISchemaReader {
  private userTableNamesCache: Set<string> | null = null;

  constructor(private readonly executor: IReadQueryExecutor) {}

  private async readCatalog(sql: (withLabels: boolean) => string, params: QueryParams) {
    try {
      return await this.executor.execute(sql(true), params, { applyRowLimit: false });
    } catch (error) {
      // Older Gedemin schemas can lack a label table or one of its columns.
      if (!(error instanceof Error) || !/table unknown|column unknown|no permission for (?:select|read)/i.test(error.message)) throw error;
      return this.executor.execute(sql(false), params, { applyRowLimit: false });
    }
  }

  async listTables(page?: TablePage): Promise<TableInfo[]> {
    const result = await this.readCatalog(labels => tableCatalogSql(labels, false, !!page), { ...page });
    return result.rows.map(mapTableRow);
  }

  async searchTables(query: string, limit = DEFAULT_SEARCH_LIMIT): Promise<TableInfo[]> {
    const q = query.trim().toUpperCase();
    if (!q) return [];
    const result = await this.readCatalog(labels => tableCatalogSql(labels, true, true), {
      q, offset: 0, limit: Math.min(Math.max(limit, 1), 100),
    });
    return result.rows.map(mapTableRow);
  }

  async searchFields(query: string, tableName?: string, limit = DEFAULT_SEARCH_LIMIT): Promise<FieldMatch[]> {
    const q = query.trim().toUpperCase();
    if (!q) return [];
    const scope = tableName?.trim().toUpperCase();
    const result = await this.readCatalog(labels => fieldSearchSql(labels, !!scope), {
      q, tableName: scope, limit: Math.min(Math.max(limit, 1), 100),
    });
    return result.rows.map(row => {
      const displayName = pickGedeminLabel(row.LNAME, row.LSHORTNAME);
      return {
        tableName: String(row.TABLE_NAME),
        fieldName: String(row.FIELD_NAME),
        ...(displayName ? { displayName } : {}),
      };
    });
  }

  async describeTable(tableName: string): Promise<ColumnInfo[]> {
    const normalized = tableName.trim().toUpperCase();
    if (!normalized) {
      throw new Error('Table name is required.');
    }

    const params = { tableName: normalized };
    const constraintByField = await this.loadConstraintTypeByField(normalized);

    const result = await this.readCatalog(describeTableSql, params);
    return this.mapDescribeRows(result.rows, constraintByField);
  }

  async getTableFieldConstraints(
    tableName: string
  ): Promise<TableFieldConstraints> {
    const normalized = tableName.trim().toUpperCase();
    if (!normalized) {
      return {
        tableName: '',
        primaryKey: [],
        foreignKey: [],
        constraints: [],
      };
    }

    try {
      const result = await this.executor.execute(
        TABLE_FIELD_CONSTRAINTS_SQL,
        { tableName: normalized },
        { applyRowLimit: false }
      );

      const primaryKey = new Set<string>();
      const foreignKey = new Set<string>();
      const constraints: TableFieldConstraints['constraints'] = [];

      for (const row of result.rows) {
        const fieldName = String(row.FIELD_NAME ?? '').trim();
        if (!fieldName) {
          continue;
        }
        const rawType = String(row.CONSTRAINT_TYPE ?? '').trim().toUpperCase();
        const constraintType: FieldConstraintType | null =
          rawType === 'PRIMARY KEY'
            ? 'PRIMARY KEY'
            : rawType === 'FOREIGN KEY'
              ? 'FOREIGN KEY'
              : null;
        if (!constraintType) {
          continue;
        }

        const upper = normalizeFieldKey(fieldName);
        if (constraintType === 'PRIMARY KEY') {
          primaryKey.add(upper);
        } else {
          foreignKey.add(upper);
        }

        constraints.push({
          fieldName,
          constraintType,
          constraintName: String(row.CONSTRAINT_NAME ?? '').trim(),
        });
      }

      return {
        tableName: normalized,
        primaryKey: Array.from(primaryKey).sort(),
        foreignKey: Array.from(foreignKey).sort(),
        constraints,
      };
    } catch {
      return {
        tableName: normalized,
        primaryKey: [],
        foreignKey: [],
        constraints: [],
      };
    }
  }

  private async loadConstraintTypeByField(
    tableName: string
  ): Promise<Map<string, FieldConstraintType>> {
    const info = await this.getTableFieldConstraints(tableName);
    const map = new Map<string, FieldConstraintType>();
    for (const row of info.constraints) {
      map.set(normalizeFieldKey(row.fieldName), row.constraintType);
    }
    return map;
  }

  private mapDescribeRows(
    rows: Record<string, unknown>[],
    constraintByField: Map<string, FieldConstraintType>
  ): ColumnInfo[] {
    return rows.map((row) => {
      const fieldName = String(row.FIELD_NAME ?? '');
      const fieldUpper = normalizeFieldKey(fieldName);
      const displayName = pickGedeminLabel(row.LNAME, row.LSHORTNAME);
      const refTable =
        trimLabel(row.REF_TABLE) ?? trimLabel(row.FK_REF_TABLE);
      const refListField = trimLabel(row.REF_LIST_FIELD);
      const refTableDisplayName = pickGedeminLabel(row.REF_TABLE_LNAME, null);
      const constraintType = constraintByField.get(fieldUpper) ?? null;

      return {
        fieldName,
        ...(displayName ? { displayName } : {}),
        fieldType: row.FIELD_TYPE != null ? String(row.FIELD_TYPE) : null,
        fieldLength:
          row.FIELD_LENGTH != null ? Number(row.FIELD_LENGTH) : null,
        nullable: row.NULL_FLAG == null || Number(row.NULL_FLAG) === 0,
        position: Number(row.FIELD_POSITION ?? 0),
        ...(constraintType ? { constraintType } : {}),
        ...(refTable ? { refTable } : {}),
        ...(refListField ? { refListField } : {}),
        ...(refTableDisplayName ? { refTableDisplayName } : {}),
      };
    });
  }

  async getTableDisplayName(tableName: string): Promise<string | null> {
    const normalized = tableName.trim().toUpperCase();
    if (!normalized) {
      return null;
    }

    try {
      const result = await this.executor.execute(
        TABLE_DISPLAY_NAME_SQL,
        { tableName: normalized },
        { applyRowLimit: false }
      );

      const row = result.rows[0];
      if (!row) {
        return null;
      }

      return pickGedeminLabel(row.LNAME, row.LSHORTNAME);
    } catch {
      return null;
    }
  }

  async resolveFieldDisplayNames(
    tableName: string,
    fieldNames: string[]
  ): Promise<Record<string, string>> {
    const normalized = tableName.trim().toUpperCase();
    if (!normalized || fieldNames.length === 0) {
      return {};
    }

    const wanted = new Set(
      fieldNames.map((name) => normalizeFieldKey(name)).filter(Boolean)
    );
    if (wanted.size === 0) {
      return {};
    }

    try {
      const result = await this.executor.execute(
        AT_FIELD_LABELS_SQL,
        { tableName: normalized },
        { applyRowLimit: false }
      );

      const labels: Record<string, string> = {};
      for (const row of result.rows) {
        const fieldName = String(row.FIELD_NAME ?? '').trim();
        if (!fieldName) {
          continue;
        }
        const upper = normalizeFieldKey(fieldName);
        if (!wanted.has(upper)) {
          continue;
        }
        const label = pickGedeminLabel(row.LNAME, row.LSHORTNAME);
        if (label) {
          labels[fieldName] = label;
          labels[upper] = label;
        }
      }

      return labels;
    } catch {
      return {};
    }
  }

  async findUnknownTableNames(tableNames: string[]): Promise<string[]> {
    if (tableNames.length === 0) {
      return [];
    }

    if (!this.userTableNamesCache) {
      const tables = await this.listTables();
      this.userTableNamesCache = new Set(
        tables.map((t) => t.tableName.trim().toUpperCase()).filter(Boolean)
      );
    }

    return tableNames.filter(
      (name) => !this.userTableNamesCache!.has(name.trim().toUpperCase())
    );
  }
}
