import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { compareSettlementMonths, customerSettlementBasis, customerSettlementFlows, groupCorrespondence, resolveCorrespondentGroups } from '../lib/correspondence-totals.js';
import { resolveAccountKey } from '../lib/account-key.js';
import {
  loadAccountNameIndex,
  lookupAccountName,
  type AccountNameIndex,
} from '../lib/account-names.js';
import { resolveActiveChart } from '../lib/active-chart.js';
import { addMoney, compareMoney, formatMoney, subMoney } from '../lib/money.js';
import { buildJournalOrderSql, journalAccountKeysSql, type JournalGrouping } from '../lib/journal-order-sql.js';
import {
  accountKeyParam,
  allHoldingCompaniesParam,
  appliedFilters,
  companyKeyParam,
  companyOutputFields,
  includeInternalParam,
  isoDateParam,
  withSubAccountsParam,
} from '../lib/report-params.js';
import { mapDbError, toolFailure, toolSuccess } from '../lib/tool-result.js';
import { resolveWorkingCompany } from '../lib/working-company.js';

const inputSchema = z.object({
  companyKey: companyKeyParam,
  dateBegin: isoDateParam('Period start'),
  dateEnd: isoDateParam('Period end'),
  accountKey: accountKeyParam,
  includeInternal: includeInternalParam,
  allHoldingCompanies: allHoldingCompaniesParam,
  withSubAccounts: withSubAccountsParam,
  correspondentGroups: z.array(z.object({
    label: z.string().trim().min(1).max(100),
    accountKeys: z.array(accountKeyParam).min(1).max(30),
  })).max(12).optional().describe('Totals over complete correspondent branches in each period. For customer sales vs payments use separate sales-revenue and cash/bank groups resolved in the active chart. For profit closing use the retained earnings branch.'),
  groupBy: z
    .enum(['ENTRYDATE', 'MONTH', 'NONE'])
    .optional()
    .describe(
      'Row grouping: ENTRYDATE (default, one row per day), MONTH (monthly totals — use for «за месяц / итог периода»), or NONE (one total row by correspondent). ' +
        'Do not sum ENTRYDATE rows yourself — switch to MONTH or NONE and read ncuDebit/ncuCredit from the tool output.'
    ),
});

const outputSchema = z.object({
  source: z.string().optional(),
  companyKey: z.number().optional(),
  ...companyOutputFields,
  accountKey: z.number().optional(),
  accountAlias: z.string().optional(),
  dateBegin: z.string().optional(),
  dateEnd: z.string().optional(),
  includeInternal: z.boolean().optional(),
  withSubAccounts: z.boolean().optional(),
  allHoldingCompanies: z.boolean().optional(),
  appliedFilters: z.record(z.string(), z.unknown()).optional(),
  groupBy: z.string().optional(),
  settlementComparison: z.object({ fromMonth: z.string(), toMonth: z.string(),
    salesChangeNcu: z.string(), paymentsChangeNcu: z.string() }).optional(),
  periodTotals: z.object({ ncuDebit: z.string(), ncuCredit: z.string(), netDebitNcu: z.string() }).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).optional(),
  rowCount: z.number().optional(),
  dataCutoff: z.string().nullable().optional(),
  error: z.string().optional(),
  code: z.string().optional(),
});

/** Normalize worker/SQL entryDate (dd.mm.yyyy or ISO) to YYYY-MM-DD when possible. */
function normalizeDate(raw: string): string {
  const s = String(raw ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  }
  return s;
}

function monthKey(isoOrRaw: string): string {
  const iso = normalizeDate(isoOrRaw);
  return iso.length >= 7 ? iso.slice(0, 7) : iso;
}

interface JoLine {
  entryDate?: string;
  alias?: string;
  corrAlias?: string;
  ncuDebit?: number | string;
  ncuCredit?: number | string;
}

/**
 * Journal-order shaped pivot of aggregated correspondence lines.
 * Lines come from Firebird CTE (issimple pairs), not AccCard dump.
 */
export function pivotJournal(
  entries: JoLine[],
  groupBy: JournalGrouping,
  nameIndex?: AccountNameIndex,
  scopeAlias?: string
) {
  type Bucket = {
    key: string;
    alias: string;
    ncuDebit: string;
    ncuCredit: string;
    corr: Record<string, { ncuDebit: string; ncuCredit: string }>;
  };
  const buckets = new Map<string, Bucket>();
  const emptyIndex: AccountNameIndex = {
    byAlias: new Map(),
    byId: new Map(),
    offbalanceByAlias: new Map(),
  };
  const names = nameIndex ?? emptyIndex;

  for (const row of entries) {
    const entryDate = normalizeDate(String(row.entryDate ?? ''));
    const key =
      groupBy === 'NONE'
        ? 'TOTAL'
        : groupBy === 'MONTH'
          ? monthKey(entryDate)
          : entryDate;
    const alias = String(row.alias ?? '');
    const corrAlias = String(row.corrAlias ?? '').trim() || '(none)';
    const debit = formatMoney(row.ncuDebit);
    const credit = formatMoney(row.ncuCredit);

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        alias: scopeAlias ?? alias,
        ncuDebit: '0',
        ncuCredit: '0',
        corr: {},
      };
      buckets.set(key, bucket);
    }
    bucket.ncuDebit = addMoney(bucket.ncuDebit, debit);
    bucket.ncuCredit = addMoney(bucket.ncuCredit, credit);
    if (!bucket.corr[corrAlias]) {
      bucket.corr[corrAlias] = { ncuDebit: '0', ncuCredit: '0' };
    }
    bucket.corr[corrAlias]!.ncuDebit = addMoney(
      bucket.corr[corrAlias]!.ncuDebit,
      debit
    );
    bucket.corr[corrAlias]!.ncuCredit = addMoney(
      bucket.corr[corrAlias]!.ncuCredit,
      credit
    );
  }

  const keys = [...buckets.keys()].sort();
  return keys.map((k) => {
    const b = buckets.get(k)!;
    const correspondence = Object.entries(b.corr)
      .sort(([a], [c]) => a.localeCompare(c))
      .map(([corrAlias, sums]) => ({
        corrAlias,
        corrAccountName: lookupAccountName(names, corrAlias),
        ncuDebit: sums.ncuDebit,
        ncuCredit: sums.ncuCredit,
      }));
    const top = (side: 'ncuDebit' | 'ncuCredit') => correspondence
      .filter(row => compareMoney(row[side], '0') > 0)
      .sort((a, b) => compareMoney(b[side], a[side]))
      .slice(0, 10);
    return {
      groupKey: b.key,
      alias: b.alias,
      accountName: lookupAccountName(names, b.alias),
      ncuDebit: b.ncuDebit,
      ncuCredit: b.ncuCredit,
      ...(groupBy === 'ENTRYDATE' ? { entryDate: b.key } : {}),
      ...(groupBy === 'MONTH' ? { month: b.key } : {}),
      correspondence,
      ...(groupBy === 'ENTRYDATE' ? {} : { topDebit: top('ncuDebit'), topCredit: top('ncuCredit') }),
    };
  });
}

export function journalPeriodTotals(rows: ReadonlyArray<{ ncuDebit: string; ncuCredit: string }>) {
  let ncuDebit = '0';
  let ncuCredit = '0';
  for (const row of rows) {
    ncuDebit = addMoney(ncuDebit, row.ncuDebit);
    ncuCredit = addMoney(ncuCredit, row.ncuCredit);
  }
  return { ncuDebit, ncuCredit, netDebitNcu: subMoney(ncuDebit, ncuCredit) };
}

function rowField(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] != null) return row[key];
    const upper = key.toUpperCase();
    if (row[upper] != null) return row[upper];
  }
  return undefined;
}

export function registerJournalOrderTool(server: McpServer): void {
  server.registerTool(
    'get_journal_order',
    {
      title: 'Journal-order (журнал-ордер)',
      description:
        'Journal-order view for one account and period: rows grouped by date/month with turnover and correspondence breakdown. ' +
        'For customer sales vs payments use groupBy=MONTH. Read each row.customerSettlements.salesNcu and paymentsNcu from the full active chart branches. Use for an explicitly requested journal/order or correspondence breakdown. For a comparison of account turnovers use get_account_turnovers. For revenue, taxes, costs and financial result use get_account_analysis. ' +
        'Use groupBy=MONTH for monthly rows. For any grouping, periodTotals gives exact debit, credit and net debit for the full selected period. Use topDebit/topCredit for leading counterparts. ' +
        'Resolve accountKey via find_account. Omit companyKey when unnamed; when named, use find_counterparty — never invent. ' +
        'Do not rebuild with run_sql.',
      inputSchema,
      outputSchema,
    },
    async (args) => {
      const groupBy = args.groupBy ?? 'ENTRYDATE';

      try {
        const { requireDbServices } = await import('@mcp-nexus/db-firebird');
        const db = requireDbServices();
        const company = await resolveWorkingCompany(db, args.companyKey);
        if (!company.ok) {
          return toolFailure(company.code, company.message, {
            ...(company.companies ? { companies: company.companies } : {}),
          });
        }
        const account = await resolveAccountKey(db, args.accountKey);
        if (!account.ok) {
          return toolFailure(account.code, account.message);
        }
        const params = {
          companyKey: company.companyKey,
          dateBegin: args.dateBegin,
          dateEnd: args.dateEnd,
          accountKey: account.accountKey,
          includeInternal: args.includeInternal ?? false,
          allHoldingCompanies: args.allHoldingCompanies ?? false,
          withSubAccounts: args.withSubAccounts ?? true,
        };
        const filterMeta = {
          ...params,
          companyName: company.companyName,
          companyScope: company.companyScope,
        };

        const scope = await db.executeSql.run(journalAccountKeysSql(params), undefined, { applyRowLimit: false });
        const keys = scope.rows.map(row => Number(row.ID)).filter(id => Number.isSafeInteger(id) && id > 0);
        const result = await db.executeSql.run(buildJournalOrderSql(params, keys, groupBy), undefined, { applyRowLimit: false });
        const lines: JoLine[] = result.rows.map((raw) => {
          const row = raw as Record<string, unknown>;
          return {
            entryDate: String(rowField(row, 'entrydate', 'ENTRYDATE') ?? ''),
            alias: String(rowField(row, 'alias', 'ALIAS') ?? ''),
            corrAlias: String(rowField(row, 'corr_alias', 'CORR_ALIAS') ?? ''),
            ncuDebit: rowField(row, 'ncu_debit', 'NCU_DEBIT') as
              | number
              | string
              | undefined,
            ncuCredit: rowField(row, 'ncu_credit', 'NCU_CREDIT') as
              | number
              | string
              | undefined,
          };
        });

        let nameIndex: AccountNameIndex = {
          byAlias: new Map(),
          byId: new Map(),
          offbalanceByAlias: new Map(),
        };
        const chart = await resolveActiveChart(db, company.companyKey);
        if (chart.ok) {
          nameIndex = await loadAccountNameIndex(db, chart.accountKey);
        }

        const journal = pivotJournal(lines, groupBy, nameIndex, account.alias);
        if (args.correspondentGroups?.some(group => group.accountKeys.some(key => !nameIndex.byId.has(key)))) {
          return toolFailure('ACCOUNT_NOT_FOUND', 'A correspondent account is outside the active chart.');
        }
        const groups = resolveCorrespondentGroups(nameIndex, args.correspondentGroups ?? []);
        const settlementBasis = customerSettlementBasis(nameIndex, account.accountKey);
        const rows = journal.map(row => ({
          ...row,
          ...(groups.length ? { correspondentTotals: groupCorrespondence(row.correspondence, groups) } : {}),
          ...(settlementBasis ? { customerSettlements: customerSettlementFlows(row.correspondence, settlementBasis) } : {}),
        }));
        return toolSuccess({
          source: 'ac_entry_journal',
          companyKey: params.companyKey,
          companyName: company.companyName,
          companyScope: company.companyScope,
          accountKey: params.accountKey,
          accountAlias: account.alias,
          dateBegin: params.dateBegin,
          dateEnd: params.dateEnd,
          includeInternal: params.includeInternal,
          withSubAccounts: params.withSubAccounts,
          allHoldingCompanies: params.allHoldingCompanies,
          appliedFilters: appliedFilters(filterMeta),
          groupBy,
          periodTotals: journalPeriodTotals(rows),
          ...(groupBy === 'MONTH' && settlementBasis ? { settlementComparison: compareSettlementMonths(rows, params.dateBegin, params.dateEnd) } : {}),
          rows,
          rowCount: rows.length,
        });
      } catch (error) {
        return mapDbError(error);
      }
    }
  );
}
