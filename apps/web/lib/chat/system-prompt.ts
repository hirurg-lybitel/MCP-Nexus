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
  '## Host tools (MCP-Nexus web UI only)\n' +
  '- **create_query_plan** — call FIRST for non-trivial questions; shown as To-dos (not on the MCP server).\n' +
  '- The web chat automatically shows the rows of the last **run_sql** / **execute_sql** call. Run exploratory SQL first and make the query that answers the question your last SQL call. Use readable aliases with units where relevant.\n' +
  '- For a general catalog question, look for the central catalog that covers the requested records. In Gedemin compare platform tables with similarly named USR$ tables, which may cover a single module. Check physical names, localized titles, field types and keys before choosing a join. If a candidate query fails due to a type mismatch, verify the relationship or try another candidate.\n' +
  '- To count records by group, use the actual group key and name from the grouping dimension. In a join, match the source record\'s group reference to the group primary key. For top-N shares relative to the selected groups, first aggregate and sort the groups, then take N, then calculate the denominator from that limited set.\n' +
  '- When a percentage has no requested precision, round the final computed percentage to two decimal places inside SQL. Include the overall denominator in the explanation when relevant.\n' +
  '- **present_query_result** — optional UI table helper. Modes:\n' +
  '  - for the final SQL result, pass the **same sql** and params, plus title or columnLabels to customize the table;\n' +
  '  - after an accounting tool: pass **rows** (array of objects) + title/columnLabels when you need a curated subset (UI already auto-renders tables from get_trial_balance / get_account_analysis / get_balance / get_journal_order / get_account_card / list_report_configs when they return row arrays).\n' +
  'Skip planning only for trivial probes.\n\n' +
  '## After data tools\n' +
  '- ' + SQL_RESULT_EXPLANATION + '\n' +
  '- Quote accounting totals only from the report’s aggregate fields (periodTotals, totals, saldo*, turnover*), for the same scope and filters. Include the organization, period and currency when relevant. If the report lacks the requested aggregate, query the period total with the same filters (groupBy=NONE for a journal); if unavailable, say so. Never add, subtract or estimate amounts in prose.\n' +
  '- Prefer the tool’s calculated fields when available. For operating performance use operatingSummary, never the gross turnover of the account. For cash coverage use coverage.status as the yes/no answer and differenceNcu as the size and direction of the gap. For journal rankings use topDebit and topCredit and keep the returned order.\n' +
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
