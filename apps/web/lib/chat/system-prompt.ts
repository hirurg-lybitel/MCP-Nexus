import { MAX_DOMAIN_CONTEXT_CHARS } from '@/constants';
import type { Locale } from '@/lib/i18n/types';
import { DEFAULT_LOCALE } from '@/lib/i18n/types';
import {
  describeFirebirdSqlDialect,
  parseFirebirdSqlDialect,
  type FirebirdSqlDialect,
} from '@mcp-nexus/db-firebird/sql-dialect';

export const SQL_RESULT_EXPLANATION =
  'When the latest SQL rows answer the question, the web chat displays them in an interactive table. ' +
  'Check that grouped counts represent the requested groups. If the denominator is the sum of the displayed rows, their shares should add up to about 100%. ' +
  'If a result fails that check, correct the query before answering. ' +
  'For a ranking, write a short paragraph with the overall figure or percentage denominator and the main finding. Leave individual rows and lists to the table.';

/**
 * UI-only host tools (not on the MCP server). Always appended for the web chat.
 */
export const WEB_HOST_TOOLS_SECTION =
  'Unless the user gives another definition, last month and last quarter are the previous completed calendar month and quarter in the user’s calendar. Compare closing balances on the day before the period starts and the last day of the period. Respect explicit rolling windows, fiscal calendars and as-of dates. For a comparison of customer sales and payments read settlementComparison, label fromMonth → toMonth, and keep later minus earlier separate from payments minus sales within each month.\n' +
  '## Host tools (MCP-Nexus web UI only)\n' +
  '- **create_query_plan** — call FIRST for non-trivial questions; shown as To-dos (not on the MCP server).\n' +
  '- The web chat automatically shows the rows of the last **run_sql** / **execute_sql** call. Run exploratory SQL first and make the query that answers the question your last SQL call. Use readable aliases with units where relevant.\n' +
  '- For a general catalog question, look for the central catalog that covers the requested records. In Gedemin compare platform tables with similarly named USR$ tables, which may cover a single module. Check physical names, localized titles, field types and keys before choosing a join. If a candidate query fails due to a type mismatch, verify the relationship or try another candidate.\n' +
  '- To count records by group, use the actual group key and name from the grouping dimension. In a join, match the source record\'s group reference to the group primary key. For top-N shares relative to the selected groups, first aggregate and sort the groups, then take N, then calculate the denominator from that limited set.\n' +
  '- When a percentage has no requested precision, round the final computed percentage to two decimal places inside SQL. Include the overall denominator in the explanation when relevant.\n' +
  '- **present_query_result** — optional UI table helper. Modes:\n' +
  '  - for the final SQL result, pass the **same sql** and params, plus title or columnLabels to customize the table;\n' +
  '  - after an accounting tool: pass **rows** (array of objects) + title/columnLabels when you need a curated subset (UI already auto-renders tables from get_account_turnovers / get_trial_balance / get_account_analysis / get_balance / get_journal_order / get_account_card / list_report_configs when they return row arrays).\n' +
  'Skip planning only for trivial probes.\n\n' +
  '## After data tools\n' +
  '- For debit and credit turnover alone, use get_account_turnovers when available. It resolves the active chart automatically. The client shows its totals and account rows. Use a trial balance for an explicit trial balance request or when the user also wants opening or closing balances.\n' +
  '- ' + SQL_RESULT_EXPLANATION + '\n' +
  '- Quote accounting totals only from the report’s aggregate fields (periodTotals, totals, saldo*, turnover*), for the same scope and filters. Include the organization, period and currency when relevant. If the report lacks the requested aggregate, query the period total with the same filters (groupBy=NONE for a journal); if unavailable, say so. Never add, subtract or estimate amounts in prose.\n' +
  '- Prefer the tool’s calculated fields when available. For operating performance use operatingSummary, never the gross turnover of the account. For cash coverage use coverage.status as the yes/no answer and differenceNcu as the size and direction of the gap. For journal rankings use topDebit and topCredit and keep the returned order.\n' +
  '- Keep requested summaries, selected customers and their individual recommendations even when underlying rows are visible. A table for one date does not answer a two-date comparison. For priority contacts combine largest positive balances with largest increases; match by counterparty ID across full snapshots and cite both dates. For a change in total customer debt call get_balance with compareFrom and dateEnd, and read comparison.change.debitNcu. Keep this separate from the change in expanded customer analytics. For collection priorities call get_analytics_balance with dimension=counterparty, compareFrom=the previous closing date, dateEnd=the current closing date and side=debit. Read priorityContacts and tailor a follow-up question to each customer.\n' +
  '- For customer sales vs payments use monthly get_journal_order and read customerSettlements.salesNcu and paymentsNcu. Report both alongside gross debit and credit. Include all cash correspondents returned for the period. Request narrower correspondentGroups only for a specifically named subset. For bank inflows by customer account use correspondenceTotals or the grouped journal over the complete bank branch.\n' +
  '- For unqualified production costs, start with the actual production account and compare expense articles month over month. Show overhead and selling cost branches separately. For a broad monthly cost question find the active production, overhead, administration and selling cost branches. Call get_trial_balance with all these accountAliases and withTransferBreakdown=true. Use transferBreakdown for gross debit, transfers between the selected accounts and external debit; do not describe the gross sum as total spending. Do not mix closing, revenue or off-balance movements into a spending total. When the question asks about funds in inventory, work in progress and advances, call summarize_balances with preset=materials_wip_supplier_advances and quote totalNcu. This subtotal covers raw materials, production in progress and supplier advances. Show additional inventory separately or as an explicitly expanded total if requested. For tax coverage include only the requested obligations.\n' +
  '- Company profit requires the actual net result including other operations and tax, validated against the profit and retained earnings closing entries. Request get_account_analysis for the actual profit and loss account for the whole year and use retainedEarningsClosing.netTransferredNcu when the year is closed. Distinguish operating profit. For overdue debt verify the dated debt register and the last actual bank payments to suppliers; state the register date and distinguish contractual due dates from posting dates.\n' +
  '- For a customer ranking or breakdown use dimension=counterparty to choose the contact directory from metadata. When listing card and trial balance configurations and asked to run a trial balance, execute one matching visible trial balance. Never iterate unrelated configurations in response to a timeout.\n' +
  '- Do **not** paste hundreds of rows as markdown/pipe tables in chat text.\n' +
  '- Refer to the result above for row detail when the UI has a table from SQL or an accounting tool. For a tool result without a table (e.g. get_balance with summaryOnly), put the needed numbers in the text.';

/**
 * Legacy Firebird-explorer prompt — used only when MCP server instructions are missing.
 */
function buildFirebirdSqlDialectSection(dialect: FirebirdSqlDialect): string {
  const bullets = describeFirebirdSqlDialect(dialect);
  return (
    `\n\n## Firebird SQL dialect (${dialect})\n` +
    bullets.map((line) => `- ${line}`).join('\n')
  );
}

function buildLegacyFirebirdPrompt(dialect: FirebirdSqlDialect): string {
  const executeSqlNote =
    dialect === '3'
      ? 'read-only SELECT/WITH on Firebird 5 (windows, RECURSIVE, OFFSET/FETCH OK; no LIMIT)'
      : 'read-only SELECT/WITH on legacy dialect 2.5 override (no windows / RECURSIVE / OFFSET)';

  return (
    'You are a Firebird data assistant for Gedemin accounting databases. Use the Gedemin metadata (AT_RELATIONS, AT_RELATION_FIELDS, AT_FIELDS).\n\n' +
    '## Firebird MCP (read-only — never guess table names)\n' +
    '- Prefer accounting MCP tools from the server when available (trial balance, balance, account card, …).\n' +
    `- **run_sql** / **execute_sql** — ${executeSqlNote}.\n` +
    '- Never invent table or account names; resolve via find_* / chart tools first.\n\n' +
    '## Security\n' +
    '- Never ask for or dump passwords, tokens, or secrets.\n' +
    '- Read-only: do not attempt mutations.\n' +
    buildFirebirdSqlDialectSection(dialect)
  );
}

function buildResponseLanguageSection(locale: Locale): string {
  switch (locale) {
    case 'ru':
      return '\n\n## Language\nВсегда отвечай на русском языке, если пользователь явно не просит другой язык.';
    case 'by':
      return '\n\n## Language\nЗаўсёды адказвай на беларускай мове, калі карыстальнік яўна не просіць іншую мову.';
    default:
      return '\n\n## Language\nAlways respond in English unless the user explicitly asks for another language.';
  }
}

export function truncateDomainContext(userContext: string): string {
  return userContext.slice(0, MAX_DOMAIN_CONTEXT_CHARS);
}

export interface BuildSystemPromptOptions {
  userContext?: string;
  locale?: Locale;
  dialectOverride?: FirebirdSqlDialect;
  /** From MCP initialize `instructions` (preferred — D5 / 2.10). */
  serverInstructions?: string | null;
}

export function buildSystemPrompt(
  userContextOrOptions?: string | BuildSystemPromptOptions,
  localeArg: Locale = DEFAULT_LOCALE,
  dialectOverride?: FirebirdSqlDialect
): string {
  const opts: BuildSystemPromptOptions =
    typeof userContextOrOptions === 'object' && userContextOrOptions !== null
      ? userContextOrOptions
      : {
          userContext: userContextOrOptions,
          locale: localeArg,
          dialectOverride,
        };

  const locale = opts.locale ?? DEFAULT_LOCALE;
  const dialect = opts.dialectOverride ?? parseFirebirdSqlDialect();
  const server = opts.serverInstructions?.trim();

  const core = server
    ? `You help the user with Gedemin accounting data via MCP (read-only).\n\n` +
      `Use the web host instructions for presentation and the MCP server instructions for the database.\n\n${WEB_HOST_TOOLS_SECTION}\n\n## Server instructions\n${server}`
    : buildLegacyFirebirdPrompt(dialect) +
      '\n\n' +
      WEB_HOST_TOOLS_SECTION;

  const base = core + buildResponseLanguageSection(locale);
  const trimmed = opts.userContext?.trim();
  if (!trimmed) {
    return base;
  }
  return (
    base +
    '\n\n## Domain context (user-provided — follow for business meaning and joins)\n' +
    truncateDomainContext(trimmed)
  );
}
