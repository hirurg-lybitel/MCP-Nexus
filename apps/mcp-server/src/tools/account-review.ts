import type { McpServer } from '@modelcontextprotocol/server';
import {
  loadReportWorkerConfig,
  ReportWorkerClient,
  ReportWorkerError,
} from '@mcp-nexus/report-worker';
import * as z from 'zod/v4';
import { resolveAccountKey } from '../lib/account-key.js';
import { accountReviewAccountsSql, buildAccountReviewSql } from '../lib/account-review-sql.js';
import {
  loadAccountNameIndex,
  lookupAccountName,
} from '../lib/account-names.js';
import { resolveActiveChart } from '../lib/active-chart.js';
import { readBalanceSnapshotDate } from '../lib/balance-snapshot-date.js';
import { formatMoney } from '../lib/money.js';
import { correspondenceTotals, customerSettlementBasis, customerSettlementFlows, retainedEarningsClosing } from '../lib/correspondence-totals.js';
import { summarizeOperatingMovements } from '../lib/operating-summary.js';
import {
  accountKeyParam,
  allHoldingCompaniesParam,
  appliedFilters,
  companyKeyParam,
  companyOutputFields,
  includeInternalParam,
  isoDateParam,
  relatedSiblingAccountSchema,
  withSubAccountsParam,
} from '../lib/report-params.js';
import { findRelatedSiblingAccounts } from '../lib/sibling-accounts.js';
import { splitSignedSaldo, sumTurnover } from '../lib/signed-saldo.js';
import { mapDbError, toolFailure, toolSuccess } from '../lib/tool-result.js';
import { resolveWorkingCompany } from '../lib/working-company.js';

const inputSchema = z.object({
  includeAnnualClosing: z.boolean().optional().describe('For company-wide annual profit, include the net transfer from the profit and loss ledger to retained earnings for the same calendar year and company.'),
  companyKey: companyKeyParam,
  dateBegin: isoDateParam('Period start'),
  dateEnd: isoDateParam('Period end'),
  accountKey: accountKeyParam,
  includeInternal: includeInternalParam,
  allHoldingCompanies: allHoldingCompaniesParam,
  withSubAccounts: withSubAccountsParam,
  includeRelatedAccounts: z.boolean().optional().describe('Include same-prefix sibling branches outside the account hierarchy. Use for a complete operating financial summary.'),
});

const outputSchema = z.object({
  source: z.string().optional(),
  companyKey: z.number().optional(),
  ...companyOutputFields,
  accountKey: z.number().optional(),
  dateBegin: z.string().optional(),
  dateEnd: z.string().optional(),
  includeInternal: z.boolean().optional(),
  withSubAccounts: z.boolean().optional(),
  allHoldingCompanies: z.boolean().optional(),
  appliedFilters: z.record(z.string(), z.unknown()).optional(),
  /** Collapsed signed saldo (+debit / −credit). Prefer Debit/Credit fields. */
  saldoBeginNcu: z.string().optional(),
  saldoEndNcu: z.string().optional(),
  saldoBeginDebitNcu: z.string().optional(),
  saldoBeginCreditNcu: z.string().optional(),
  saldoEndDebitNcu: z.string().optional(),
  saldoEndCreditNcu: z.string().optional(),
  turnoverDebitNcu: z.string().optional(),
  turnoverCreditNcu: z.string().optional(),
  accountAlias: z.string().optional(),
  accountName: z.string().optional(),
  relatedSiblingAccounts: z.array(relatedSiblingAccountSchema).optional(),
  includedRelatedAccounts: z.boolean().optional(),
  retainedEarningsClosing: z.record(z.string(), z.unknown()).optional(),
  customerSettlements: z.record(z.string(), z.unknown()).optional(),
  correspondenceTotals: z.array(z.record(z.string(), z.unknown())).optional(),
  operatingSummary: z.record(z.string(), z.unknown()).optional(),
  annualClosing: z.record(z.string(), z.unknown()).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).optional(),
  rowCount: z.number().optional(),
  dataCutoff: z.string().nullable().optional(),
  error: z.string().optional(),
  code: z.string().optional(),
});

interface WorkerReviewRow {
  alias?: string;
  corrAlias?: string;
  ncuDebit?: number | string;
  ncuCredit?: number | string;
}

interface WorkerReviewResponse {
  ok?: boolean;
  error?: string;
  message?: string;
  source?: string;
  saldoBeginNcu?: number | string;
  saldoEndNcu?: number | string;
  rows?: WorkerReviewRow[];
}

const LONG_REVIEW_DAYS = 180;

export function registerAccountReviewTool(server: McpServer): void {
  server.registerTool(
    'get_account_analysis',
    {
      title: 'Account analysis (анализ счёта)',
      description:
        'Account analysis (анализ счёта): period turnovers by correspondent account plus collapsed opening/closing saldo. ' +
        'Use correspondenceTotals for each counterpart across all bank subaccounts, including both debit and credit. Individual detail rows cover only one account pair. ' +
        'Uses Gedemin account review rules. Long periods are aggregated in Firebird. Resolve accountKey via find_account. ' +
        'Use for correspondent turnovers over a period — NOT for debt/overpayment/DZ/KZ on a date (use get_balance; read totals.debitNcu and totals.creditNcu). ' +
        'saldo*DebitNcu / saldo*CreditNcu are collapsed sides without analytics (+ was debit, − was credit); turnover*Ncu sums row NCU. ' +
        'Use the returned operatingSummary.totalsByRoleNcu and transferToProfitAndLossNcu for revenue including VAT, VAT, sales cost, administrative and selling expenses, and operating result transferred to profit and loss. They use actual account names and exclude closing movements. The total turnover of the account is not revenue or profit. ' +
        'Set includeRelatedAccounts=true for a whole synthetic branch including same-prefix siblings. ' +
        'Omit companyKey when unnamed; when named, use find_counterparty — never invent. ' +
        'For entry-by-entry lines use get_account_card.',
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

        const chart = await resolveActiveChart(db, company.companyKey);
        const nameIndex = chart.ok ? await loadAccountNameIndex(db, chart.accountKey) : {
          byAlias: new Map<string, string>(),
          byId: new Map(),
          offbalanceByAlias: new Map<string, number>(),
        };
        const relatedSiblingAccounts = chart.ok ? await findRelatedSiblingAccounts(db, {
          accountKey: params.accountKey,
          chartRootId: chart.accountKey,
          alias: account.alias,
        }) : [];
        const relatedKeys = args.includeRelatedAccounts ? relatedSiblingAccounts.map(item => item.accountKey) : [];
        let raw: WorkerReviewResponse;
        const periodDays = (Date.parse(args.dateEnd) - Date.parse(args.dateBegin)) / 86_400_000 + 1;
        const closeDate = periodDays >= LONG_REVIEW_DAYS || relatedKeys.length > 0
          ? await readBalanceSnapshotDate(db).catch(() => null)
          : null;
        async function sqlReview(accountKey: number, siblings: number[], snapshot: string) {
          const review = { ...params, accountKey };
          const scope = await db.executeSql.run(accountReviewAccountsSql(review, siblings), undefined, { applyRowLimit: false });
          const accountKeys = scope.rows.map((row) => Number(row.ID)).filter((id) => Number.isSafeInteger(id) && id > 0);
          const result = await db.executeSql.run(buildAccountReviewSql(review, snapshot, accountKeys), undefined, {
            applyRowLimit: false,
          });
          const [balance, ...lines] = result.rows;
          return {
            source: 'ac_entry_review_sql',
            saldoBeginNcu: formatMoney(balance?.OPENING),
            saldoEndNcu: formatMoney(balance?.CLOSING),
            rows: lines.map((row) => ({
              alias: String(row.ALIAS ?? ''),
              corrAlias: String(row.CORRALIAS ?? ''),
              ncuDebit: formatMoney(row.NCU_DEBIT),
              ncuCredit: formatMoney(row.NCU_CREDIT),
            })),
          };
        }
        if (closeDate) {
          raw = await sqlReview(params.accountKey, relatedKeys, closeDate);
        } else {
          if (relatedKeys.length) {
            return toolFailure('CLOSEDATE_UNAVAILABLE', 'A combined account analysis requires the balance snapshot date. Query each branch separately.');
          }
          const config = loadReportWorkerConfig();
          if (!config) {
            return toolFailure(
              'WORKER_NOT_CONFIGURED',
              'GEDEMIN_WORKER_USER / GEDEMIN_WORKER_PASSWORD not set'
            );
          }
          raw = (await new ReportWorkerClient(config).getAccountReview(params)) as WorkerReviewResponse;
        }

        if (!raw || raw.ok === false) {
          return toolFailure(
            raw?.error || 'WORKER_REPORT_ERROR',
            raw?.message || raw?.error || 'Worker returned error'
          );
        }

        const rows = (raw.rows ?? []).map((row) => {
          const alias = row.alias ?? '';
          const corrAlias = row.corrAlias ?? '';
          return {
            alias,
            accountName: lookupAccountName(nameIndex, alias),
            corrAlias,
            corrAccountName: lookupAccountName(nameIndex, corrAlias),
            ncuDebit: formatMoney(row.ncuDebit),
            ncuCredit: formatMoney(row.ncuCredit),
          };
        });
        const begin = splitSignedSaldo(raw.saldoBeginNcu);
        const end = splitSignedSaldo(raw.saldoEndNcu);
        const turnover = sumTurnover(rows);

        const settlementBasis = customerSettlementBasis(nameIndex, params.accountKey);
        const operatingSummary = summarizeOperatingMovements([params.accountKey, ...relatedKeys], nameIndex, rows);
        let annualClosing;
        if (args.includeAnnualClosing && operatingSummary && closeDate && params.withSubAccounts &&
            params.dateBegin.endsWith('-01-01') && params.dateEnd === params.dateBegin.slice(0, 4) + '-12-31') {
          const ledgers = [...nameIndex.byId].filter(([, a]) => !a.offbalance && /^(прибыли и убытки|profit and loss)$/iu.test(a.name.trim()));
          if (ledgers.length === 1) {
            const [key, ledger] = ledgers[0]!;
            const siblings = chart.ok ? await findRelatedSiblingAccounts(db, { accountKey: key, chartRootId: chart.accountKey, alias: ledger.alias }) : [];
            const closingReview = await sqlReview(key, siblings.map(s => s.accountKey), closeDate);
            const closing = retainedEarningsClosing(ledger.name, closingReview.rows.map(row => ({
              ...row, corrAccountName: lookupAccountName(nameIndex, row.corrAlias),
            })));
            if (closing) annualClosing = { accountAlias: ledger.alias, ...closing };
          }
        }
        return toolSuccess({
          source: raw.source || 'tgdv_acct_acc_review',
          companyKey: params.companyKey,
          companyName: company.companyName,
          companyScope: company.companyScope,
          accountKey: params.accountKey,
          accountAlias: account.alias,
          accountName: account.name,
          dateBegin: params.dateBegin,
          dateEnd: params.dateEnd,
          includeInternal: params.includeInternal,
          withSubAccounts: params.withSubAccounts,
          allHoldingCompanies: params.allHoldingCompanies,
          appliedFilters: appliedFilters(filterMeta),
          saldoBeginNcu: begin.signed,
          saldoEndNcu: end.signed,
          saldoBeginDebitNcu: begin.debit,
          saldoBeginCreditNcu: begin.credit,
          saldoEndDebitNcu: end.debit,
          saldoEndCreditNcu: end.credit,
          turnoverDebitNcu: turnover.turnoverDebitNcu,
          turnoverCreditNcu: turnover.turnoverCreditNcu,
          relatedSiblingAccounts,
          includedRelatedAccounts: relatedKeys.length > 0,
          correspondenceTotals: correspondenceTotals(rows),
          retainedEarningsClosing: retainedEarningsClosing(account.name, rows),
          ...(settlementBasis ? { customerSettlements: customerSettlementFlows(rows, settlementBasis) } : {}),
          operatingSummary, annualClosing,
          rows,
          rowCount: rows.length,
        });
      } catch (error) {
        if (error instanceof ReportWorkerError) {
          return toolFailure(error.code, error.message);
        }
        return mapDbError(error);
      }
    }
  );
}
