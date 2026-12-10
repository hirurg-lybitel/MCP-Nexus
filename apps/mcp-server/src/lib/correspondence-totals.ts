import { addMoney, subMoney } from './money.js';
import type { AccountMeta, AccountNameIndex } from './account-names.js';

type Correspondence = { corrAlias: string; corrAccountName: string; ncuDebit: string; ncuCredit: string };

export function correspondenceTotals(rows: readonly Correspondence[]) {
  const sums = new Map<string, Correspondence>();
  for (const row of rows) {
    const sum = sums.get(row.corrAlias) ?? { ...row, ncuDebit: '0', ncuCredit: '0' };
    sum.ncuDebit = addMoney(sum.ncuDebit, row.ncuDebit);
    sum.ncuCredit = addMoney(sum.ncuCredit, row.ncuCredit);
    sums.set(row.corrAlias, sum);
  }
  return [...sums.values()].map(row => ({ ...row, netDebitNcu: subMoney(row.ncuDebit, row.ncuCredit) }));
}

export type CorrespondentGroup = { label: string; accountKeys: number[] };

export function resolveCorrespondentGroups(index: AccountNameIndex, groups: CorrespondentGroup[]) {
  return groups.map(group => {
    const aliases = new Set<string>();
    for (const id of group.accountKeys) {
      const root = index.byId.get(id);
      if (!root) throw new RangeError('Correspondent account outside active chart: ' + id);
      aliases.add(root.alias);
      for (const account of index.byId.values()) {
        if (root.left != null && root.right != null && account.left != null && account.right != null &&
            account.left >= root.left && account.right <= root.right) aliases.add(account.alias);
      }
    }
    return { ...group, aliases };
  });
}

export function groupCorrespondence(rows: readonly Correspondence[], groups: ReturnType<typeof resolveCorrespondentGroups>) {
  return groups.map(({ label, accountKeys, aliases }) => {
    let ncuDebit = '0', ncuCredit = '0';
    for (const row of rows) {
      if (!aliases.has(row.corrAlias)) continue;
      ncuDebit = addMoney(ncuDebit, row.ncuDebit);
      ncuCredit = addMoney(ncuCredit, row.ncuCredit);
    }
    return { label, accountKeys, ncuDebit, ncuCredit, netDebitNcu: subMoney(ncuDebit, ncuCredit) };
  });
}

/** Recognize customer, cash and revenue branches from the company's active chart. */
export function customerSettlementBasis(index: AccountNameIndex, accountKey: number) {
  const account = index.byId.get(accountKey);
  if (!account) return;
  const includes = (root: AccountMeta, node: AccountMeta) => root === node ||
    (root.left != null && root.right != null && node.left != null && node.right != null &&
     root.left <= node.left && root.right >= node.right);
  const chart = [...index.byId.values()].filter(node => !node.offbalance);
  if (!chart.some(root => /расч[её]ты с покупател|trade receivables|accounts receivable/i.test(root.name) && includes(root, account))) return;
  // The standard Belarusian chart groups cash in hand, current, FX and special bank accounts, and transfers in transit.
  const cash = chart.filter(root => /^(?:касса(?:$|\s)|расч[её]тны[йе] сч[её]т|валютны[йе] сч[её]т|специальны[йе] сч[её]т|переводы в пути|денежные средства в пути|cash (?:in hand|at bank|in transit))/i.test(root.name));
  const revenue = chart.filter(root => /^(?:выручка от реализации|выручка от продаж|sales revenue)/i.test(root.name));
  const aliases = (roots: typeof chart) => new Set(chart.filter(node => roots.some(root => includes(root, node))).map(node => node.alias));
  if (!cash.length || !revenue.length) return;
  return { cash: aliases(cash), revenue: aliases(revenue) };
}

export function customerSettlementFlows(rows: readonly Correspondence[], basis: NonNullable<ReturnType<typeof customerSettlementBasis>>) {
  let salesNcu = '0', paymentsNcu = '0';
  const cashAccounts = new Set<string>(), revenueAccounts = new Set<string>();
  for (const row of rows) {
    if (basis.cash.has(row.corrAlias) && row.ncuCredit !== '0') {
      paymentsNcu = addMoney(paymentsNcu, row.ncuCredit);
      cashAccounts.add(row.corrAlias);
    }
    if (basis.revenue.has(row.corrAlias) && row.ncuDebit !== '0') {
      salesNcu = addMoney(salesNcu, row.ncuDebit);
      revenueAccounts.add(row.corrAlias);
    }
  }
  return { salesNcu, paymentsNcu, paymentsMinusSalesNcu: subMoney(paymentsNcu, salesNcu), cashAccounts: [...cashAccounts].sort(), revenueAccounts: [...revenueAccounts].sort() };
}

type MonthlyFlows = { month?: string; customerSettlements?: { salesNcu: string; paymentsNcu: string } };

/** Compare the report's two complete boundary months, regardless of the database row order. */
export function compareSettlementMonths(rows: readonly MonthlyFlows[], dateBegin: string, dateEnd: string) {
  const fromMonth = dateBegin.slice(0, 7);
  const toMonth = dateEnd.slice(0, 7);
  if (fromMonth >= toMonth || !dateBegin.endsWith('-01')) return;
  const end = new Date(dateEnd + 'T00:00:00Z');
  end.setUTCDate(end.getUTCDate() + 1);
  if (end.getUTCDate() !== 1) return;
  const first = rows.find(row => row.month === fromMonth)?.customerSettlements;
  const last = rows.find(row => row.month === toMonth)?.customerSettlements;
  if (!first || !last) return;
  return { fromMonth, toMonth, salesChangeNcu: subMoney(last.salesNcu, first.salesNcu),
    paymentsChangeNcu: subMoney(last.paymentsNcu, first.paymentsNcu) };
}

export function retainedEarningsClosing(accountName: string, rows: readonly Correspondence[]) {
  if (!/^(?:прибыли и убытки|profit and loss)/i.test(accountName.trim())) return;
  const closing = rows.filter(row => /нераспредел[её]нн|непокрытый убыток|retained earnings/i.test(row.corrAccountName));
  if (!closing.length) return;
  let debitNcu = '0', creditNcu = '0';
  for (const row of closing) {
    debitNcu = addMoney(debitNcu, row.ncuDebit);
    creditNcu = addMoney(creditNcu, row.ncuCredit);
  }
  return { accounts: [...new Set(closing.map(row => row.corrAlias))], debitNcu, creditNcu,
    netTransferredNcu: subMoney(debitNcu, creditNcu) };
}
