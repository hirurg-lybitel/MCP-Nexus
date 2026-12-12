import type { McpServer } from '@modelcontextprotocol/server';
import {
  loadReportWorkerConfig,
  ReportWorkerClient,
  ReportWorkerError,
} from '@mcp-nexus/report-worker';
import * as z from 'zod/v4';
import { resolveAccountKey } from '../lib/account-key.js';
import {
  aliasMatchesFilter,
  parseAliasFilterTokens,
  rowAlias,
  rowOffbalance,
  type AliasFilterToken,
} from '../lib/account-alias-filter.js';
import {
  loadAccountNameIndex,
  lookupAccountName,
  lookupAccountNameById,
  lookupAccountOffbalance,
  type AccountNameIndex,
} from '../lib/account-names.js';
import { resolveActiveChart } from '../lib/active-chart.js';
import { readBalanceSnapshotDate } from '../lib/balance-snapshot-date.js';
import { buildJournalOrderSql } from '../lib/journal-order-sql.js';
import { addMoney, formatMoney, subMoney } from '../lib/money.js';
import {
  accountKeyParam,
  appliedFilters,
  companyKeyParam,
  companyOutputFields,
  isoDateParam,
  allHoldingCompaniesParam,
} from '../lib/report-params.js';
import { mapDbError, toolFailure, toolSuccess } from '../lib/tool-result.js';
import {
  buildAccountTurnoversSql,
  buildHistoricalTrialBalanceSql,
  groupExpandedAccounts,
  trialBalanceAnalyticsSql,
} from '../lib/trial-balance-sql.js';
import { resolveWorkingCompany } from '../lib/working-company.js';

const MAX_SNAPSHOT_LOOKBACK_DAYS_FOR_WORKER = 365;

const inputSchema = z.object({
  preset: z.literal('operating_costs').optional().describe('Break down the active chart branches for main production, manufacturing overhead, administration and selling costs, with transfers between these branches removed from external debit. Use for general questions about period costs. Do not mix accumulation with subsequent expense recognition on sales accounts.'),
  withTransferBreakdown: z.boolean().optional().describe('For costs across selected accountAliases, return gross debit, transfers between selected accounts and debit from external accounts. This is a posting breakdown, not a financial statement expense total.'),
  companyKey: companyKeyParam,
  dateBegin: isoDateParam('Period start'),
  dateEnd: isoDateParam('Period end'),
  accountKey: accountKeyParam
    .optional()
    .describe(
      'Chart root account id from find_account. When omitted, the active chart of companyKey is used (AC_COMPANYACCOUNT.ISACTIVE = 1). Never pass an alias like 60/62.'
    ),
  includeInternal: z
    .boolean()
    .optional()
    .describe('Include internal entries (DONTINMOVE=0). Default false'),
  allHoldingCompanies: allHoldingCompaniesParam,
  includeOffBalance: z
    .boolean()
    .optional()
    .describe(
      'Include off-balance (забалансовые) accounts. Default false — hide OFFBALANCE=1 unless the user asked for them explicitly.'
    ),
  accountAliases: z
    .array(z.string().min(1))
    .optional()
    .describe(
      'Optional alias filter after the OSB is built. Each item is a prefix ("50","51","60") or a numeric range ("50-62"). ' +
        'Matches the account itself and dotted/dashed children (51-1, 62.4). Totals are recomputed for the filtered rows.'
    ),
});

const outputSchema = z.object({
  source: z.string().optional(),
  companyKey: z.number().optional(),
  ...companyOutputFields,
  dateBegin: z.string().optional(),
  dateEnd: z.string().optional(),
  accountKey: z.number().optional(),
  includeInternal: z.boolean().optional(),
  allHoldingCompanies: z.boolean().optional(),
  includeOffBalance: z.boolean().optional(),
  accountAliases: z.array(z.string()).optional(),
  accounts: z.array(z.record(z.string(), z.unknown())).optional(),
  totals: z.record(z.string(), z.unknown()).optional(),
  transferBreakdown: z.record(z.string(), z.unknown()).optional(),
  turnoverByBranch: z.array(z.record(z.string(), z.unknown())).optional(),
  rowCount: z.number().optional(),
  dataCutoff: z.string().nullable().optional(),
  appliedFilters: z.record(z.string(), z.unknown()).optional(),
  // Present when isError — SDK validates structuredContent against this schema
  error: z.string().optional(),
  code: z.string().optional(),
});

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const k = key.toUpperCase();
    if (
      k.includes('DEBIT') ||
      k.includes('CREDIT') ||
      k.includes('NCU') ||
      k.includes('CURR') ||
      k.includes('EQ')
    ) {
      out[key] = formatMoney(value);
    } else if (typeof value === 'bigint') {
      out[key] = value.toString();
    } else {
      out[key] = value;
    }
  }
  return out;
}

interface WorkerTrialBalanceRow {
  accountKey?: number | string;
  alias?: string;
  ncuBeginDebit?: number | string;
  ncuBeginCredit?: number | string;
  ncuDebit?: number | string;
  ncuCredit?: number | string;
  ncuEndDebit?: number | string;
  ncuEndCredit?: number | string;
}

interface WorkerTrialBalanceResponse {
  ok?: boolean;
  error?: string;
  message?: string;
  source?: string;
  rows?: WorkerTrialBalanceRow[];
}

function mapWorkerRows(
  rows: WorkerTrialBalanceRow[],
  nameIndex?: AccountNameIndex
): Record<string, unknown>[] {
  return rows.map((row) => {
    const alias = row.alias ?? '';
    const accountId = Number(row.accountKey ?? 0);
    const fromId = nameIndex ? lookupAccountNameById(nameIndex, accountId) : '';
    const fromAlias = nameIndex ? lookupAccountName(nameIndex, alias) : '';
    const offbalance = nameIndex
      ? lookupAccountOffbalance(nameIndex, alias, accountId)
      : 0;
    return normalizeRow({
      ACCOUNT_ALIAS: alias,
      ACCOUNT_NAME: fromId || fromAlias,
      ACCOUNT_ID: accountId,
      BEGIN_DEBIT: row.ncuBeginDebit ?? 0,
      BEGIN_CREDIT: row.ncuBeginCredit ?? 0,
      DEBIT: row.ncuDebit ?? 0,
      CREDIT: row.ncuCredit ?? 0,
      END_DEBIT: row.ncuEndDebit ?? 0,
      END_CREDIT: row.ncuEndCredit ?? 0,
      OFFBALANCE: offbalance,
    });
  });
}

function sumField(accounts: Record<string, unknown>[], field: string) {
  return accounts.reduce((acc, row) => addMoney(acc, formatMoney(row[field])), '0');
}

function turnoverTotals(accounts: Record<string, unknown>[]) {
  return {
    debit: sumField(accounts, 'DEBIT'),
    credit: sumField(accounts, 'CREDIT'),
    account_count: accounts.length,
  };
}

function buildTotals(accounts: Record<string, unknown>[]) {
  return {
    begin_debit: sumField(accounts, 'BEGIN_DEBIT'),
    begin_credit: sumField(accounts, 'BEGIN_CREDIT'),
    ...turnoverTotals(accounts),
    end_debit: sumField(accounts, 'END_DEBIT'),
    end_credit: sumField(accounts, 'END_CREDIT'),
  };
}

function branchTurnovers(accounts: Record<string, unknown>[], aliasTokens: AliasFilterToken[]) {
  const branches = aliasTokens.filter(token => token.kind === 'prefix');
  if (!branches.length) return undefined;
  return branches.map(token => {
    const rows = accounts.filter(row => aliasMatchesFilter(rowAlias(row), [token]));
    const { debit, credit } = turnoverTotals(rows);
    return { alias: token.value, debit, credit, accountCount: rows.length };
  });
}

/** Procedure rows use lowercase aliases — normalize money field names for totals. */
function normalizeProcedureRow(
  row: Record<string, unknown>
): Record<string, unknown> {
  const n = normalizeRow(row);
  const alias = rowAlias(n);
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      if (n[key] != null) return n[key];
      const upper = key.toUpperCase();
      if (n[upper] != null) return n[upper];
    }
    return '0';
  };
  return {
    ACCOUNT_ALIAS: alias,
    ACCOUNT_NAME: String(
      n.ACCOUNT_NAME ?? n.account_name ?? n.NAME ?? n.name ?? ''
    ),
    ACCOUNT_ID: Number(n.ACCOUNT_ID ?? n.account_id ?? n.ID ?? n.id ?? 0),
    BEGIN_DEBIT: formatMoney(pick('BEGIN_DEBIT', 'begin_debit')),
    BEGIN_CREDIT: formatMoney(pick('BEGIN_CREDIT', 'begin_credit')),
    DEBIT: formatMoney(pick('DEBIT', 'debit')),
    CREDIT: formatMoney(pick('CREDIT', 'credit')),
    END_DEBIT: formatMoney(pick('END_DEBIT', 'end_debit')),
    END_CREDIT: formatMoney(pick('END_CREDIT', 'end_credit')),
    OFFBALANCE: rowOffbalance(n),
  };
}

export function filterTrialBalanceAccounts(
  accounts: Record<string, unknown>[],
  options: {
    includeOffBalance: boolean;
    aliasTokens: AliasFilterToken[];
  }
): Record<string, unknown>[] {
  return accounts.filter((row) => {
    if (!options.includeOffBalance && rowOffbalance(row) !== 0) return false;
    if (
      options.aliasTokens.length &&
      !aliasMatchesFilter(rowAlias(row), options.aliasTokens)
    ) {
      return false;
    }
    return true;
  });
}

type TrialBalanceParams = {
  companyKey: number;
  companyName?: string;
  companyScope?: 'explicit' | 'default_single_working';
  dateBegin: string;
  dateEnd: string;
  accountKey: number;
  includeInternal: boolean;
  allHoldingCompanies: boolean;
  includeOffBalance: boolean;
  accountAliases?: string[];
  withTransferBreakdown?: boolean;
  aliasTokens: AliasFilterToken[];
};

async function transferBreakdown(args: TrialBalanceParams) {
  if (!args.withTransferBreakdown) return {};
  const { requireDbServices } = await import('@mcp-nexus/db-firebird');
  const db = requireDbServices();
  const index = await loadAccountNameIndex(db, args.accountKey);
  const scope = [...index.byId.entries()].filter(([, account]) => (args.includeOffBalance || !account.offbalance)
    && aliasMatchesFilter(account.alias, args.aliasTokens));
  const keys = scope.map(([key]) => key);
  const selected = new Set(scope.map(([, account]) => account.alias));
  const grouped = await db.executeSql.run(buildJournalOrderSql({ ...args, withSubAccounts: true }, keys, 'NONE'),
    undefined, { applyRowLimit: false });
  let grossDebitNcu = '0', internalDebitNcu = '0';
  for (const raw of grouped.rows) {
    const row = raw as Record<string, unknown>;
    const amount = formatMoney(row.NCU_DEBIT ?? row.ncu_debit);
    grossDebitNcu = addMoney(grossDebitNcu, amount);
    if (selected.has(String(row.CORR_ALIAS ?? row.corr_alias ?? '').trim())) internalDebitNcu = addMoney(internalDebitNcu, amount);
  }
  return { transferBreakdown: { accountAliases: args.accountAliases, grossDebitNcu, internalDebitNcu,
    externalDebitNcu: subMoney(grossDebitNcu, internalDebitNcu) } };
}

async function viaWorker(args: TrialBalanceParams) {
  const config = loadReportWorkerConfig();
  if (!config) {
    throw new ReportWorkerError(
      'GEDEMIN_WORKER_USER / GEDEMIN_WORKER_PASSWORD not set',
      'WORKER_NOT_CONFIGURED'
    );
  }

  const client = new ReportWorkerClient(config);
  const raw = (await client.getTrialBalance({
    companyKey: args.companyKey,
    dateBegin: args.dateBegin,
    dateEnd: args.dateEnd,
    accountKey: args.accountKey,
    includeInternal: args.includeInternal,
    allHoldingCompanies: args.allHoldingCompanies,
  })) as WorkerTrialBalanceResponse;

  if (!raw || raw.ok === false) {
    throw new ReportWorkerError(
      raw?.message || raw?.error || 'Worker returned error',
      raw?.error || 'WORKER_REPORT_ERROR'
    );
  }

  let nameIndex: AccountNameIndex | undefined;
  try {
    const { requireDbServices } = await import('@mcp-nexus/db-firebird');
    const db = requireDbServices();
    const chart = await resolveActiveChart(db, args.companyKey);
    if (chart.ok) {
      nameIndex = await loadAccountNameIndex(db, chart.accountKey);
    }
  } catch {
    nameIndex = undefined;
  }

  const mapped = mapWorkerRows(raw.rows ?? [], nameIndex);
  const accounts = filterTrialBalanceAccounts(mapped, {
    includeOffBalance: args.includeOffBalance,
    aliasTokens: args.aliasTokens,
  });
  return toolSuccess({
    source: raw.source || 'tgdv_acct_circulation_list',
    companyKey: args.companyKey,
    companyName: args.companyName,
    companyScope: args.companyScope,
    dateBegin: args.dateBegin,
    dateEnd: args.dateEnd,
    accountKey: args.accountKey,
    includeInternal: args.includeInternal,
    allHoldingCompanies: args.allHoldingCompanies,
    includeOffBalance: args.includeOffBalance,
    ...(args.accountAliases?.length
      ? { accountAliases: args.accountAliases }
      : {}),
    accounts,
    totals: buildTotals(accounts),
    turnoverByBranch: branchTurnovers(accounts, args.aliasTokens),
    ...await transferBreakdown(args),
    rowCount: accounts.length,
    appliedFilters: appliedFilters(args),
  });
}

export function buildTrialBalanceFallbackSql(args: Pick<TrialBalanceParams,
  'dateBegin' | 'dateEnd' | 'companyKey' | 'accountKey' | 'includeInternal' | 'allHoldingCompanies'
>): string {
  const allHolding = args.allHoldingCompanies ? 1 : 0;
  // Gedemin excludes a matched pair only for an explicitly internal operation.
  // DONTINMOVE=1 in the base procedure applies a broader match (OR instead of AND).
  const internalMovements = args.includeInternal ? '' : `
  AND EXISTS (
    SELECT 1
    FROM ac_entry other
    JOIN ac_transaction operation ON operation.id = other.transactionkey
    WHERE other.recordkey = e.recordkey
      AND other.accountpart <> e.accountpart
      AND other.accountkey = e.accountkey
      AND operation.isinternal = 1
      AND other.creditncu = e.debitncu AND other.debitncu = e.creditncu
      AND other.creditcurr = e.debitcurr AND other.debitcurr = e.creditcurr
  )`;
  const holdingScope = args.allHoldingCompanies ? `
    OR e.companykey IN (SELECT h.companykey FROM gd_holding h WHERE h.holdingkey = ${args.companyKey})` : '';
  const turnoverAdjustment = args.includeInternal ? '' : `
WITH internal_movements AS (
  SELECT e.accountkey,
    SUM(e.debitncu) AS debit_ncu, SUM(e.creditncu) AS credit_ncu
  FROM ac_entry e
  JOIN ac_account a ON a.id = e.accountkey
  JOIN ac_account root ON root.id = ${args.accountKey}
  WHERE a.lb >= root.lb AND a.rb <= root.rb
    AND e.entrydate >= DATE '${args.dateBegin}' AND e.entrydate <= DATE '${args.dateEnd}'
    AND (e.companykey = ${args.companyKey}${holdingScope})${internalMovements}
  GROUP BY e.accountkey
)`;
  const net = (column: string, internal: string) => args.includeInternal
    ? `COALESCE(p.${column}, 0)`
    : `(COALESCE(p.${column}, 0) - COALESCE(i.${internal}, 0))`;
  return `
${turnoverAdjustment}
SELECT
  alias AS account_alias,
  name AS account_name,
  id AS account_id,
  CAST(ncu_begin_debit AS NUMERIC(18,4)) AS begin_debit,
  CAST(ncu_begin_credit AS NUMERIC(18,4)) AS begin_credit,
  CAST(${net('ncu_debit', 'debit_ncu')} AS NUMERIC(18,4)) AS debit,
  CAST(${net('ncu_credit', 'credit_ncu')} AS NUMERIC(18,4)) AS credit,
  CAST(ncu_end_debit AS NUMERIC(18,4)) AS end_debit,
  CAST(ncu_end_credit AS NUMERIC(18,4)) AS end_credit,
  offbalance
FROM ac_circulationlist_bal(
  DATE '${args.dateBegin}',
  DATE '${args.dateEnd}',
  ${args.companyKey},
  ${allHolding},
  ${args.accountKey},
  0,
  0
) p
${args.includeInternal ? '' : 'LEFT JOIN internal_movements i ON i.accountkey = p.id'}
WHERE COALESCE(p.ncu_begin_debit, 0) <> 0 OR COALESCE(p.ncu_begin_credit, 0) <> 0
   OR ${net('ncu_debit', 'debit_ncu')} <> 0 OR ${net('ncu_credit', 'credit_ncu')} <> 0
   OR COALESCE(p.ncu_end_debit, 0) <> 0 OR COALESCE(p.ncu_end_credit, 0) <> 0
ORDER BY 1`;
}

async function viaSql(args: TrialBalanceParams, closeDate?: string) {
  const { requireDbServices } = await import('@mcp-nexus/db-firebird');
  const db = requireDbServices();
  let sql = buildTrialBalanceFallbackSql(args);
  if (closeDate) {
    const metadata = await db.executeSql.run(trialBalanceAnalyticsSql(args.accountKey), undefined, {
      applyRowLimit: false,
    });
    sql = buildHistoricalTrialBalanceSql(args, closeDate, groupExpandedAccounts(metadata.rows));
  }
  const result = await db.executeSql.run(sql, undefined, { applyRowLimit: false });
  const mapped = result.rows.map((row) =>
    normalizeProcedureRow(row as Record<string, unknown>)
  );
  const accounts = filterTrialBalanceAccounts(mapped, {
    includeOffBalance: args.includeOffBalance,
    aliasTokens: args.aliasTokens,
  });

  return toolSuccess({
    source: closeDate ? 'ac_circulationlist_sql' : 'ac_circulationlist_bal',
    companyKey: args.companyKey,
    companyName: args.companyName,
    companyScope: args.companyScope,
    dateBegin: args.dateBegin,
    dateEnd: args.dateEnd,
    accountKey: args.accountKey,
    includeInternal: args.includeInternal,
    allHoldingCompanies: args.allHoldingCompanies,
    includeOffBalance: args.includeOffBalance,
    ...(args.accountAliases?.length
      ? { accountAliases: args.accountAliases }
      : {}),
    accounts,
    totals: buildTotals(accounts),
    turnoverByBranch: branchTurnovers(accounts, args.aliasTokens),
    ...await transferBreakdown(args),
    rowCount: accounts.length,
    appliedFilters: appliedFilters(args),
  });
}

export function registerAccountTurnoversTool(server: McpServer): void {
  server.registerTool('get_account_turnovers', {
    title: 'Account turnovers for a period',
    description:
      'Debit and credit movements by account and exact totals for any inclusive period. ' +
      'Use for turnover requests without balances, including whole-chart totals and comparisons across periods. ' +
      'Omit accountAliases for the full active chart. For selected branches read turnoverByBranch. ' +
      'Use get_trial_balance when opening or closing balances are also needed.',
    inputSchema: inputSchema.pick({
      companyKey: true, includeInternal: true, includeOffBalance: true, allHoldingCompanies: true,
    }).extend({
      dateBegin: z.iso.date().describe('First day of the period, inclusive'),
      dateEnd: z.iso.date().describe('Last day of the period, inclusive'),
      accountAliases: z.array(z.string().trim().min(1)).min(1).optional()
        .describe('Account prefixes or numeric ranges in the active chart, including subaccounts.'),
    }),
    outputSchema: outputSchema.omit({ transferBreakdown: true }),
  }, async (args) => {
    try {
      if (args.dateBegin > args.dateEnd || args.dateBegin < '0001-01-01' || args.dateEnd >= '9999-12-31') {
        return toolFailure('INVALID_PERIOD', 'Expected an ordered date range with an available next day.');
      }
      const { requireDbServices } = await import('@mcp-nexus/db-firebird');
      const db = requireDbServices();
      const company = await resolveWorkingCompany(db, args.companyKey);
      if (!company.ok) {
        return toolFailure(company.code, company.message, { companies: company.companies });
      }
      const chart = await resolveActiveChart(db, company.companyKey);
      if (!chart.ok) return toolFailure(chart.code, chart.message);
      const scope = {
        ...args,
        companyKey: company.companyKey,
        companyName: company.companyName,
        companyScope: company.companyScope,
        accountKey: chart.accountKey,
        includeInternal: args.includeInternal ?? false,
        includeOffBalance: args.includeOffBalance ?? false,
        allHoldingCompanies: args.allHoldingCompanies ?? false,
      };
      const result = await db.executeSql.run(buildAccountTurnoversSql(scope), undefined, { applyRowLimit: false });
      const aliasTokens = parseAliasFilterTokens(args.accountAliases);
      const accounts = filterTrialBalanceAccounts(result.rows.map(normalizeRow), {
        includeOffBalance: scope.includeOffBalance, aliasTokens,
      });
      return toolSuccess({
        ...scope,
        source: 'ac_entry_turnovers',
        appliedFilters: appliedFilters(scope),
        accounts,
        totals: turnoverTotals(accounts),
        turnoverByBranch: branchTurnovers(accounts, aliasTokens),
        rowCount: accounts.length,
      });
    } catch (error) {
      return mapDbError(error);
    }
  });
}

export function registerTrialBalanceTool(server: McpServer): void {
  server.registerTool(
    'get_trial_balance',
    {
      title: 'Trial balance (ОСВ)',
      description:
        'Build the trial balance (оборотно-сальдовая ведомость) for a company and period in the connected database. ' +
        'Omit companyKey when the organization is unnamed (server defaults to the only working org); ' +
        'when named, resolve via find_counterparty — never invent companyKey. ' +
        'When accountKey is omitted, the active chart of that company is used — a full-year whole-chart call is heavy; ' +
        'for revenue/profit/cost (accounts 90/99) prefer find_account then get_account_analysis or get_balance instead of a full-year OSB. ' +
        'Off-balance accounts are hidden by default (includeOffBalance=false). ' +
        'To limit to cash/settlements use accountAliases like ["50-62"] or ["50","51","60","62"] — do not pass a single group accountKey for a multi-branch range. ' +
        'Uses Gedemin trial balance rules. Historical balances far from the snapshot are aggregated in Firebird. ' +
        'Use get_account_turnovers for period movements alone. Use this tool for a trial balance or when opening and closing balances or a cost transfer breakdown are needed. ' +
        'Falls back to AC_CIRCULATIONLIST_BAL if the worker is unavailable. ' +
        'Do not recompute trial balance with run_sql.',
      inputSchema,
      outputSchema,
    },
    async (args) => {
      try {
        const { requireDbServices } = await import('@mcp-nexus/db-firebird');
        const db = requireDbServices();
        const company = await resolveWorkingCompany(db, args.companyKey);
        if (!company.ok) {
          return toolFailure(company.code, company.message, {
            ...(company.companies ? { companies: company.companies } : {}),
          });
        }
        let accountKey = args.accountKey;
        if (accountKey == null) {
          const chart = await resolveActiveChart(db, company.companyKey);
          if (!chart.ok) return toolFailure(chart.code, chart.message);
          accountKey = chart.accountKey;
        } else {
          const account = await resolveAccountKey(db, accountKey);
          if (!account.ok) {
            return toolFailure(account.code, account.message);
          }
          accountKey = account.accountKey;
        }

        let accountAliases = args.accountAliases?.map((s) => s.trim()).filter(Boolean);
        if (args.preset === 'operating_costs') {
          if (accountAliases?.length || args.accountKey != null || args.includeOffBalance) return toolFailure('AMBIGUOUS_SCOPE', 'Choose either the operating costs preset or an explicit account scope');
          const index = await loadAccountNameIndex(db, accountKey);
          const roles = [
            /^(?:основное производство|main production)$/iu,
            /^(?:общепроизводственные расходы|manufacturing overhead)$/iu,
            /^(?:общехозяйственные расходы|administrative overhead)$/iu,
            /^(?:расходы на реализацию|selling expenses)$/iu,
          ];
          accountAliases = [];
          for (const role of roles) {
            const matches = [...index.byId.values()].filter(account => !account.offbalance && role.test(account.name.trim()));
            // Use the top-level balance-sheet branch. Expense recognition subaccounts can have the same display name.
            const roots = matches.filter(account => /^\d+$/.test(account.alias));
            if (roots.length !== 1) return toolFailure('ACCOUNT_SCOPE_REQUIRED', 'Resolve explicit cost branches in the active chart for this organization');
            accountAliases.push(roots[0]!.alias);
          }
        }
        if (args.withTransferBreakdown && !accountAliases?.length) {
          return toolFailure('ACCOUNT_SCOPE_REQUIRED', 'Select accountAliases for the transfer breakdown.');
        }
        const params: TrialBalanceParams = {
          withTransferBreakdown: args.preset === 'operating_costs' || args.withTransferBreakdown,
          companyKey: company.companyKey,
          companyName: company.companyName,
          companyScope: company.companyScope,
          dateBegin: args.dateBegin,
          dateEnd: args.dateEnd,
          accountKey,
          includeInternal: args.includeInternal ?? false,
          allHoldingCompanies: args.allHoldingCompanies ?? false,
          includeOffBalance: args.includeOffBalance ?? false,
          ...(accountAliases?.length ? { accountAliases } : {}),
          aliasTokens: parseAliasFilterTokens(accountAliases),
        };

        const closeDate = await readBalanceSnapshotDate(db).catch(() => null);
        if (closeDate && Date.parse(closeDate) - Date.parse(args.dateBegin) > MAX_SNAPSHOT_LOOKBACK_DAYS_FOR_WORKER * 86_400_000) {
          return await viaSql(params, closeDate);
        }

        if (loadReportWorkerConfig()) {
          try {
            return await viaWorker(params);
          } catch (error) {
            if (error instanceof ReportWorkerError) {
              // Fall through to procedure for local/dev when worker is down
              if (
                error.code === 'WORKER_UNAVAILABLE' ||
                error.code === 'WORKER_NOT_CONFIGURED'
              ) {
                return await viaSql(params);
              }
              return toolFailure(error.code, error.message);
            }
            throw error;
          }
        }
        return await viaSql(params);
      } catch (error) {
        if (error instanceof ReportWorkerError) {
          return toolFailure(error.code, error.message);
        }
        return mapDbError(error);
      }
    }
  );
}
