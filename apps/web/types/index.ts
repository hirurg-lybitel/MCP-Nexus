import type { TurnUsageMeta } from '@/lib/chat/turn-usage';
import type { ToolTokenCounts } from '@/lib/chat/tool-tokens';
import type { TableKeyFields } from '@/lib/chat/table-key-fields';
import type { ChartSelection } from '@/lib/chat/table-chart-detect';

export interface TableColumnMeta {
  fieldType?: string | null;
  fieldLength?: number | null;
  refTable?: string | null;
  refListField?: string | null;
  constraintType?: 'PRIMARY KEY' | 'FOREIGN KEY' | null;
}

export interface TableColumn {
  key: string;
  label: string;
  meta?: TableColumnMeta;
}

export type QueryPlanStepStatus = 'pending' | 'running' | 'completed';

export interface QueryPlanStep {
  phase: 'discovery' | 'query' | 'present';
  tool?: string;
  description: string;
  /** Filled by UI as tools run (not from MCP). */
  status?: QueryPlanStepStatus;
}

export interface QueryPlanTable {
  tableName: string;
  displayName?: string;
  role: string;
}

export interface QueryPlanData {
  userIntent: string;
  summary: string;
  discoverySteps: QueryPlanStep[];
  tables: QueryPlanTable[];
  sqlStrategy: string;
  notes?: string;
}

export interface TableDisplayData {
  title?: string;
  chartSelection?: ChartSelection;
  /** Keep grid actions available for short SQL result sets. */
  forceTable?: boolean;
  columns: TableColumn[];
  rows: Record<string, unknown>[];
  /** Columns hidden by default; user can toggle in UI. */
  hiddenColumns?: TableColumn[];
  /** SQL that produced the displayed rows. */
  sql?: string;
  params?: Record<string, unknown>;
  tableName?: string;
  meta?: {
    rowCount?: number;
    truncated?: boolean;
    /** Columns hidden in UI (still in tool JSON for the model). */
    hiddenColumnCount?: number;
    allColumnCount?: number;
    /** PK/FK field names from RDB$ (for typed cell FK hints). */
    keyFields?: TableKeyFields;
  };
}

export type ChatTurnStatus = 'pending' | 'stopped' | 'interrupted' | 'error';

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  turnId?: string;
  turnStatus?: ChatTurnStatus;
  turnErrorKey?: string;
  toolName?: string;
  toolTitle?: string;
  toolInput?: Record<string, unknown>;
  toolResult?: string;
  toolTokenCounts?: ToolTokenCounts;
  isUiMessage?: boolean;
  /** Structured table rendered as a dedicated UI block (Firebird / SQL tools). */
  tableData?: TableDisplayData;
  /** Query plan from host agent tool create_query_plan. */
  planData?: QueryPlanData;
  /** LLM cost and resource metrics for this assistant turn. */
  usageMeta?: TurnUsageMeta;
}

export interface Tool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type ExecutionStep = {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'error';
};
