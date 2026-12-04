import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { loadAccountNameIndex, type AccountMeta } from '../lib/account-names.js';
import { resolveActiveChart } from '../lib/active-chart.js';
import { addMoney, compareMoney, subMoney } from '../lib/money.js';
import { accountKeyParam, allHoldingCompaniesParam, companyKeyParam, isoDateParam } from '../lib/report-params.js';
import { findRelatedSiblingAccounts } from '../lib/sibling-accounts.js';
import { mapDbError, toolFailure, toolSuccess } from '../lib/tool-result.js';
import { resolveWorkingCompany } from '../lib/working-company.js';
import { computeAccountBalance } from './balance.js';

const itemSchema = z.object({
  accountKey: accountKeyParam,
  measure: z.enum(['net', 'debit', 'credit']).describe('net = debit minus credit. Use net for inventory and work in progress. Use the specified side for obligations, receivables or advances.'),
});

const balanceScope = z.object({
  companyKey: companyKeyParam,
  dateEnd: isoDateParam('Balance at end of day'),
  allHoldingCompanies: allHoldingCompaniesParam,
});
type BalanceScope = z.infer<typeof balanceScope>;
type Item = z.infer<typeof itemSchema> & { group?: 'available' | 'required' };

function containsAccount(parent: AccountMeta, child: AccountMeta): boolean {
  return parent.left != null && parent.right != null && child.left != null && child.right != null
    && parent.left <= child.left && parent.right >= child.right;
}

export function registerBalanceSummaryTool(server: McpServer): void {
  server.registerTool('summarize_balances', {
    title: 'Balance breakdown (сальдо по счетам)',
    description:
      'Compute a read-only breakdown of balances for several branches on the same date using the same rules as get_balance. ' +
      'For inventories, work in progress and advances, select net for inventory and work in progress and debit for supplier advances. ' +
      'Resolve actual account IDs with find_account first. No manual rounding or arithmetic is needed.',
    annotations: { readOnlyHint: true },
    inputSchema: balanceScope.extend({ accounts: z.array(itemSchema).min(1).max(20) }),
  }, args => summarizeBalances(args, args.accounts));

  server.registerTool('compare_cash_coverage', {
    title: 'Cash coverage (покрытие обязательств)',
    description:
      'Use only to answer whether available cash covers specified obligations on one date. ' +
      'Computes net balances of the supplied cash accounts and credit balances of the liability accounts. ' +
      'Resolve account IDs with find_account first and use coverage.status and differenceNcu for the answer.',
    annotations: { readOnlyHint: true },
    inputSchema: balanceScope.extend({
      cashAccountKeys: z.array(accountKeyParam).min(1).max(10),
      liabilityAccountKeys: z.array(accountKeyParam).min(1).max(10),
    }),
  }, args => summarizeBalances(args, [
    ...args.cashAccountKeys.map((accountKey): Item => ({ accountKey, measure: 'net', group: 'available' })),
    ...args.liabilityAccountKeys.map((accountKey): Item => ({ accountKey, measure: 'credit', group: 'required' })),
  ]));
}

async function summarizeBalances(args: BalanceScope, accounts: Item[]) {
  try {
    const { requireDbServices } = await import('@mcp-nexus/db-firebird');
    const db = requireDbServices();
    const company = await resolveWorkingCompany(db, args.companyKey);
    if (!company.ok) return toolFailure(company.code, company.message);
    const chart = await resolveActiveChart(db, company.companyKey);
    if (!chart.ok) return toolFailure(chart.code, chart.message);
    const index = await loadAccountNameIndex(db, chart.accountKey);
    const items = new Map<number, Item>();
    const covered = accounts.some(row => row.group != null);
    for (const row of accounts) {
      if (!index.byId.has(row.accountKey)) {
        return toolFailure('ACCOUNT_NOT_FOUND', `Account ${row.accountKey} is absent from the active chart.`);
      }
      if (items.has(row.accountKey)) return toolFailure('DUPLICATE_ACCOUNTS', 'Each account should occur once.');
      items.set(row.accountKey, row);
    }
    for (const row of accounts) {
      const account = index.byId.get(row.accountKey)!;
      const siblings = await findRelatedSiblingAccounts(db, {
        accountKey: row.accountKey, chartRootId: chart.accountKey, alias: account.alias,
      });
      for (const sibling of siblings) {
        const meta = index.byId.get(sibling.accountKey);
        if (!meta || items.has(sibling.accountKey)) continue;
        if (Array.from(items.keys()).some(key => containsAccount(index.byId.get(key)!, meta))) continue;
        items.set(sibling.accountKey, { ...row, accountKey: sibling.accountKey });
      }
    }
    const scope = Array.from(items.values());
    for (const row of scope) {
      const meta = index.byId.get(row.accountKey)!;
      if (scope.some(other => other !== row && containsAccount(meta, index.byId.get(other.accountKey)!))) {
        return toolFailure('OVERLAPPING_ACCOUNTS', 'The selected branches overlap. Keep the parent or its individual subaccounts for the sum.');
      }
    }

    const rows = [];
    let totalNcu = '0';
    let availableNcu = '0';
    let requiredNcu = '0';
    for (const item of scope) {
      const account = index.byId.get(item.accountKey)!;
      const result = await computeAccountBalance({
        accountKey: item.accountKey,
        accountAlias: account.alias,
        accountName: account.name,
        companyKey: company.companyKey,
        companyName: company.companyName,
        companyScope: company.companyScope,
        dateEnd: args.dateEnd,
        allHoldingCompanies: args.allHoldingCompanies,
        withSubAccounts: true,
        summaryOnly: true,
      }, db);
      const balanceNcu = item.measure === 'net' ? result.totals.simpleNcu
        : item.measure === 'debit' ? result.totals.debitNcu : result.totals.creditNcu;
      rows.push({ accountAlias: account.alias, accountName: account.name, measure: item.measure, group: item.group, balanceNcu });
      totalNcu = addMoney(totalNcu, balanceNcu);
      if (item.group === 'available') availableNcu = addMoney(availableNcu, balanceNcu);
      if (item.group === 'required') requiredNcu = addMoney(requiredNcu, balanceNcu);
    }
    const differenceNcu = subMoney(availableNcu, requiredNcu);
    const comparison = compareMoney(differenceNcu, '0');
    return toolSuccess({
      source: 'ac_accountexsaldo_bal',
      companyName: company.companyName,
      dateEnd: args.dateEnd,
      rows,
      rowCount: rows.length,
      ...(covered ? { coverage: {
        availableNcu, requiredNcu, differenceNcu,
        status: comparison < 0 ? 'shortfall' : comparison > 0 ? 'surplus' : 'balanced',
      } } : { totalNcu }),
    });
  } catch (error) {
    return mapDbError(error);
  }
}
