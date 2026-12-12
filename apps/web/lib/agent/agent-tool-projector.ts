import { summarizeQueryResult } from '@mcp-nexus/db-firebird/query-result-summary';
import { AgentToolName } from './tool-names';

export interface IAgentToolProjector {
  forModel(toolName: string, fullPayload: string): string;
}

function parsePayload(fullPayload: string): Record<string, unknown> | null {
  try {
    const data = JSON.parse(fullPayload) as unknown;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function slimDescribeTableColumns(
  columns: unknown
): Record<string, unknown>[] {
  if (!Array.isArray(columns)) {
    return [];
  }

  return columns
    .filter(
      (col): col is Record<string, unknown> =>
        col !== null && typeof col === 'object' && !Array.isArray(col)
    )
    .map((col) => {
      const slim: Record<string, unknown> = {
        fieldName: col.fieldName,
      };
      for (const key of ['displayName', 'fieldType', 'constraintType', 'refTable', 'refListField'] as const) {
        const value = col[key];
        if (typeof value === 'string' && value.trim()) slim[key] = value;
      }
      if (col.sensitive === true) {
        slim.sensitive = true;
      }
      return slim;
    });
}

export class AgentToolProjector implements IAgentToolProjector {
  forModel(toolName: string, fullPayload: string): string {
    if (fullPayload.trim().startsWith('{') && fullPayload.includes('"error"')) {
      return fullPayload;
    }

    const payload = parsePayload(fullPayload);
    if (!payload) {
      return fullPayload;
    }

    if (payload.error) {
      return fullPayload;
    }

    switch (toolName) {
    case 'get_analytics_balance': {
      if (!Array.isArray(payload.priorityContacts) || !payload.priorityContacts.length) return fullPayload;
      const { rows, topDebit, topCredit, ...summary } = payload;
      return JSON.stringify({ ...summary, rankedRowsShownInTable: Array.isArray(rows) ? rows.length : 0 });
    }
    case 'get_account_analysis': {
      if (!payload.operatingSummary && !Array.isArray(payload.correspondenceTotals)) return fullPayload;
      const { rows, ...summary } = payload;
      return JSON.stringify({
        ...summary,
        ...(payload.operatingSummary ? { turnoverDebitNcu: undefined, turnoverCreditNcu: undefined, correspondenceTotals: undefined } : {}),
        correspondenceRowsShownInTable: Array.isArray(rows) ? rows.length : 0,
      });
    }
    case 'get_account_turnovers':
    case 'get_trial_balance': {
      const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
      if (accounts.length <= 20) return fullPayload;
      return JSON.stringify({
        ...payload,
        accounts: undefined,
        accountSample: accounts.slice(0, 8),
        accountRowsShownInTable: accounts.length,
      });
    }
    case 'run_report_config': {
      if (!Array.isArray(payload.rows) || payload.rows.length <= 20) return fullPayload;
      const { rows, ...report } = payload;
      return JSON.stringify({
        ...report,
        sampleRows: rows.slice(0, 8),
        reportRowsShownInTable: rows.length,
      });
    }
    case 'get_journal_order': {
      if (!Array.isArray(payload.rows)) return fullPayload;
      return JSON.stringify({
        ...payload,
        rows: payload.rows.map(row => {
          if (!row || !Array.isArray(row.topDebit) || !Array.isArray(row.topCredit)) return row;
          const { correspondence, ...totals } = row;
          return { ...totals, correspondenceCount: Array.isArray(correspondence) ? correspondence.length : 0 };
        }),
      });
    }
    case 'execute_sql': {
      const rows = Array.isArray(payload.rows)
        ? (payload.rows as Record<string, unknown>[])
        : [];
      const rowCount =
        typeof payload.rowCount === 'number' ? payload.rowCount : rows.length;
      const truncated = Boolean(payload.truncated);
      return JSON.stringify(
        summarizeQueryResult(rows, rowCount, truncated)
      );
    }
    case 'describe_table':
      return JSON.stringify({
        tableName: payload.tableName,
        tableDisplayName: payload.tableDisplayName,
        columns: slimDescribeTableColumns(payload.columns),
      });
    case AgentToolName.PresentQueryResult:
      return JSON.stringify({
        presented: true,
        rowCount: payload.rowCount ?? null,
        title: payload.title ?? null,
        truncated: payload.truncated ?? false,
      });
    default:
      return fullPayload;
    }
  }
}

export const defaultAgentToolProjector = new AgentToolProjector();

export function projectToolResultForModel(
  toolName: string,
  fullPayload: string
): string {
  return defaultAgentToolProjector.forModel(toolName, fullPayload);
}
