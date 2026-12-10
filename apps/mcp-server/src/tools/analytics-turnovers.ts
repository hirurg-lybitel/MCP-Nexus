import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { resolveActiveChart } from '../lib/active-chart.js';
import { loadAccountNameIndex } from '../lib/account-names.js';
import { resolveAnalyticsField } from '../lib/analytics-field.js';
import { compareAnalyticsTurnoversSql, type TurnoverScope } from '../lib/analytics-turnovers.js';
import { discoverCostArticleFields } from '../lib/cost-article-field.js';
import { costDocumentEvidence } from '../lib/cost-documents.js';
import { formatMoney, subMoney } from '../lib/money.js';
import {
  accountKeyParam,
  allHoldingCompaniesParam,
  companyKeyParam,
  companyOutputFields,
  includeInternalParam,
  withSubAccountsParam,
} from '../lib/report-params.js';
import { saldoDateParam } from '../lib/saldo-date.js';
import { mapDbError, toolFailure, toolSuccess } from '../lib/tool-result.js';
import { resolveWorkingCompany } from '../lib/working-company.js';

const periodSchema = z.object({
  dateBegin: saldoDateParam.describe('First calendar day of the period, YYYY-MM-DD'),
  dateEnd: saldoDateParam.describe('Last calendar day of the period, inclusive, YYYY-MM-DD'),
});

const inputSchema = z.object({
  includeDocumentEvidence: z.boolean().optional().describe('For explanations of cost changes, include quantities, posting amounts and accounting values per unit for the ranked articles from matched material write-off and distribution documents.'),
  accountKeys: z.array(accountKeyParam).min(1).max(100).optional()
    .describe('Explicitly selected accounts from the active chart. Use a preset instead for the main production ledger.'),
  preset: z.literal('main_production').optional().describe('Resolve the balance-sheet main production account including its children. For general production cost rankings use this scope first; analyze explicitly requested overhead or other branches separately.'),
  baseline: periodSchema.describe('Earlier or reference period'),
  comparison: periodSchema.describe('Period to compare against the baseline'),
  side: z.enum(['debit', 'credit']).describe('Entry side. Use debit for production costs.'),
  fieldName: z.string().trim().min(1).optional()
    .describe('AC_ENTRY analytics field from metadata. Omit to discover the cost-article field for these accounts and periods.'),
  limit: z.number().int().min(1).max(100).optional().describe('Maximum number of increases, default 10'),
  companyKey: companyKeyParam,
  withSubAccounts: withSubAccountsParam,
  includeInternal: includeInternalParam,
  allHoldingCompanies: allHoldingCompaniesParam,
});

const amounts = z.object({
  baselineNcu: z.string(),
  comparisonNcu: z.string(),
  differenceNcu: z.string(),
});

const outputSchema = z.object({
  documentEvidence: z.array(z.record(z.string(), z.unknown())).optional(),
  ...companyOutputFields,
  companyKey: z.number().optional(),
  accountKeys: z.array(z.number()).optional(),
  accountLabels: z.array(z.string()).optional(),
  baseline: periodSchema.optional(),
  comparison: periodSchema.optional(),
  fieldName: z.string().optional(),
  fieldLabel: z.string().optional(),
  appliedFilters: z.record(z.string(), z.unknown()).optional(),
  totals: amounts.optional(),
  withoutArticle: amounts.optional(),
  rows: z.array(amounts.extend({
    rank: z.number(),
    analyticsValue: z.string(),
    analyticsName: z.string(),
  })).optional(),
  candidates: z.array(z.object({
    fieldName: z.string(),
    fieldLabel: z.string(),
    dictionaryLabel: z.string().nullable(),
    example: z.string(),
  })).optional(),
  dataCutoff: z.string().nullable().optional(),
  error: z.string().optional(),
  code: z.string().optional(),
});

function periodAmounts(baseline: unknown, comparison: unknown) {
  const baselineNcu = formatMoney(baseline);
  const comparisonNcu = formatMoney(comparison);
  return { baselineNcu, comparisonNcu, differenceNcu: subMoney(comparisonNcu, baselineNcu) };
}

export function registerAnalyticsTurnoversTool(server: McpServer): void {
  server.registerTool('compare_analytics_turnovers', {
    title: 'Compare turnover by accounting analytics',
    description:
      'Use for comparing expense/cost articles (статьи затрат, на что больше потратили) or another accounting analytic across two periods. ' +
      'Find accounts by their meaning in the active chart. Omit fieldName to discover populated cost articles from Gedemin metadata. ' +
      'If several equally suitable fields are reported, ask the user to choose, then pass the chosen fieldName. ' +
      'Return the largest increases with exact differenceNcu already computed. Totals cover all postings after filters; withoutArticle reports the unassigned part. ' +
      'Use debit for production costs and keep the default internal movement filter. Money amounts alone do not establish price or quantity effects.',
    annotations: { readOnlyHint: true },
    inputSchema,
    outputSchema,
  }, async (args) => {
    if ([args.baseline, args.comparison].some((period) => period.dateBegin > period.dateEnd)) {
      return toolFailure('INVALID_PERIOD', 'The start of each period must be on or before its end.');
    }

    try {
      const { requireDbServices } = await import('@mcp-nexus/db-firebird');
      const db = requireDbServices();
      const company = await resolveWorkingCompany(db, args.companyKey);
      if (!company.ok) {
        return toolFailure(company.code, company.message,
          company.companies ? { companies: company.companies } : undefined);
      }
      const chart = await resolveActiveChart(db, company.companyKey);
      if (!chart.ok) return toolFailure(chart.code, chart.message);

      const index = await loadAccountNameIndex(db, chart.accountKey);
      let roots = [...new Set(args.accountKeys)];
      if (args.preset) {
        if (roots.length) return toolFailure('AMBIGUOUS_SCOPE', 'Choose either a preset or explicit accounts');
        const matches = [...index.byId.entries()].filter(([, account]) => !account.offbalance &&
          /^(?:основное производство|main production|work in progress)$/iu.test(account.name.trim()));
        roots = matches.filter(([id, account]) => !matches.some(([otherId, other]) => id !== otherId &&
          other.left != null && other.right != null && account.left != null && account.right != null &&
          other.left <= account.left && other.right >= account.right)).map(([id]) => id);
        if (roots.length !== 1) return toolFailure('ACCOUNT_SCOPE_REQUIRED', 'Resolve the main production account in the active chart');
      }
      if (!roots.length) return toolFailure('ACCOUNT_SCOPE_REQUIRED', 'Supply accountKeys or preset');
      const withSubAccounts = args.withSubAccounts ?? true;
      const accounts = await db.executeSql.run(`
SELECT DISTINCT root.id AS ROOT_ID, a.id AS ACCOUNT_ID
FROM ac_account root
JOIN ac_account chart ON chart.id = ${chart.accountKey}
JOIN ac_account a ON ${withSubAccounts ? 'a.lb >= root.lb AND a.rb <= root.rb' : 'a.id = root.id'}
WHERE root.id IN (${roots.join(', ')})
  AND root.lb >= chart.lb AND root.rb <= chart.rb
  AND root.accounttype IN ('A', 'S') AND a.accounttype IN ('A', 'S')
`, undefined, { applyRowLimit: false });
      const resolvedRoots = new Set(accounts.rows.map((row) => Number(row.ROOT_ID)));
      const missing = roots.filter((root) => !resolvedRoots.has(root));
      if (missing.length) {
        return toolFailure('ACCOUNT_NOT_FOUND', `Accounts not found in the active chart: ${missing.join(', ')}`);
      }

      const scope: TurnoverScope = {
        accountKeys: [...new Set(accounts.rows.map((row) => Number(row.ACCOUNT_ID)))],
        companyKey: company.companyKey,
        allHoldingCompanies: args.allHoldingCompanies ?? false,
        includeInternal: args.includeInternal ?? false,
        side: args.side,
        baseline: args.baseline,
        comparison: args.comparison,
      };

      const fieldNames = new Map<string, Awaited<ReturnType<typeof resolveAnalyticsField>>>();
      const resolveField = async (fieldName: string) => {
        const cached = fieldNames.get(fieldName);
        if (cached) return cached;
        const field = await resolveAnalyticsField(db, fieldName);
        fieldNames.set(fieldName, field);
        return field;
      };

      const lookupNames = async (fieldName: string, values: string[]) => {
        const ids = [...new Set(values.filter((value) => /^-?\d+$/.test(value)))];
        const field = await resolveField(fieldName);
        const names = new Map<string, string>();
        if (!ids.length || !field.ok || !field.meta.refTable || !field.meta.nameColumn) return names;
        const { refTable, nameColumn } = field.meta;
        const list = await db.executeSql.run(`
SELECT CAST(t.id AS VARCHAR(40)) AS VALUE_ID, CAST(t."${nameColumn}" AS VARCHAR(255)) AS VALUE_NAME
FROM "${refTable}" t WHERE t.id IN (${ids.join(', ')})
`, undefined, { applyRowLimit: false });
        for (const row of list.rows) {
          const label = String(row.VALUE_NAME ?? '').trim();
          if (label) names.set(String(row.VALUE_ID).trim(), label);
        }
        return names;
      };

      let fieldName = args.fieldName;
      if (!fieldName) {
        const candidates = await discoverCostArticleFields(db, scope, lookupNames);
        if (!candidates.length) {
          return toolFailure('NO_COST_ARTICLE_FIELD', 'No populated cost-article field could be identified. Ask which cost analytics to use.');
        }
        if (candidates.length > 1) {
          return toolFailure('AMBIGUOUS_ANALYTICS_FIELD', 'Ask which of these populated cost analytics to use.', { candidates });
        }
        fieldName = candidates[0]!.fieldName;
      }
      const field = await resolveField(fieldName);
      if (!field.ok) return toolFailure(field.code, field.message);

      const limit = args.limit ?? 10;
      const result = await db.executeSql.run(compareAnalyticsTurnoversSql(scope, field.meta.fieldName, limit),
        undefined, { applyRowLimit: false });
      const [summary] = result.rows;
      const leaders = result.rows.filter((row) => row.ARTICLE != null);
      const values = leaders.map((row) => String(row.ARTICLE).trim());
      const names = await lookupNames(field.meta.fieldName, values);
      const evidence = args.includeDocumentEvidence
        ? await costDocumentEvidence(db, scope, field.meta.fieldName, values) : undefined;
      return toolSuccess({
        documentEvidence: evidence,
        companyKey: scope.companyKey,
        companyName: company.companyName,
        companyScope: company.companyScope,
        accountKeys: roots,
        accountLabels: roots.map(id => { const account = index.byId.get(id)!; return account.alias + ' ' + account.name; }),
        baseline: scope.baseline,
        comparison: scope.comparison,
        appliedFilters: { side: scope.side, includeInternal: scope.includeInternal,
          allHoldingCompanies: scope.allHoldingCompanies, withSubAccounts, limit },
        fieldName: field.meta.fieldName,
        fieldLabel: field.meta.fieldLabel,
        totals: periodAmounts(summary?.BASE_TOTAL, summary?.COMP_TOTAL),
        withoutArticle: periodAmounts(summary?.BASE_UNASSIGNED, summary?.COMP_UNASSIGNED),
        rows: leaders.map((row, i) => ({
          rank: i + 1,
          analyticsValue: values[i]!,
          analyticsName: names.get(values[i]!) ?? values[i]!,
          baselineNcu: formatMoney(row.BASE_AMT),
          comparisonNcu: formatMoney(row.COMP_AMT),
          differenceNcu: formatMoney(row.DELTA_AMT),
        })),
      });
    } catch (error) {
      return mapDbError(error);
    }
  });
}
