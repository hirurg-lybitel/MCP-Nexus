import { McpServer } from '@modelcontextprotocol/server';
import { SERVER_INSTRUCTIONS } from './instructions.js';
import { installToolAudit } from './lib/audit.js';
import { registerFirebirdPrompts } from './prompts/firebird.js';
import { registerAccountCardTool } from './tools/account-card.js';
import { registerAccountReviewTool } from './tools/account-review.js';
import { registerAnalyticsBalanceTool } from './tools/analytics-balance.js';
import { registerOverdueSnapshotTool } from './tools/overdue-snapshot.js';
import { registerAnalyticsTurnoversTool } from './tools/analytics-turnovers.js';
import {
  registerAccountSaldoTool,
  registerBalanceTool,
} from './tools/balance.js';
import { registerChartOfAccountsTool } from './tools/chart-of-accounts.js';
import { registerJournalOrderTool } from './tools/journal-order.js';
import { registerFindAccountTool } from './tools/find-account.js';
import { registerFindAnalyticsValueTool } from './tools/find-analytics-value.js';
import { registerFindCounterpartyTool } from './tools/find-counterparty.js';
import { registerFindDocumentTypeTool } from './tools/find-document-type.js';
import { registerFindItemTool } from './tools/find-item.js';
import {
  registerGetDocumentTool,
  registerGetDocumentsTool,
} from './tools/get-documents.js';
import { registerReportConfigTools } from './tools/report-configs.js';
import { registerRunSqlTool } from './tools/run-sql.js';
import { registerSchemaTools } from './tools/schema.js';
import { registerAccountTurnoversTool, registerTrialBalanceTool } from './tools/trial-balance.js';
import { registerBalanceSummaryTool } from './tools/summarize-balances.js';

export const SERVER_INFO = {
  name: 'mcp-nexus',
  version: '0.3.0',
  title: 'MCP Nexus (Gedemin)',
  description:
    'Read-only MCP server for Gedemin accounting databases on Firebird 5.',
} as const;

/** Fresh server instance for one stdio connection or one HTTP request. */
export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO, {
    instructions: SERVER_INSTRUCTIONS,
    capabilities: {
      tools: {},
      prompts: {},
      logging: {},
    },
  });

  installToolAudit(server);
  registerFirebirdPrompts(server);

  registerRunSqlTool(server);
  registerSchemaTools(server);
  registerChartOfAccountsTool(server);
  registerTrialBalanceTool(server);
  registerAccountTurnoversTool(server);
  registerBalanceSummaryTool(server);
  registerBalanceTool(server);
  registerAccountSaldoTool(server);
  registerAnalyticsBalanceTool(server);
  registerOverdueSnapshotTool(server);
  registerAnalyticsTurnoversTool(server);
  registerAccountCardTool(server);
  registerAccountReviewTool(server);
  registerJournalOrderTool(server);
  registerReportConfigTools(server);
  registerFindAccountTool(server);
  registerFindCounterpartyTool(server);
  registerFindDocumentTypeTool(server);
  registerFindItemTool(server);
  registerFindAnalyticsValueTool(server);
  registerGetDocumentsTool(server);
  registerGetDocumentTool(server);

  return server;
}
