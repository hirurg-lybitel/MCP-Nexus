import { normalizeAccountAlias, type AccountNameIndex, type AccountMeta } from './account-names.js';
import { addMoney, subMoney } from './money.js';

const roles = {
  revenue: /^выручк|^(sales )?revenue\b/i,
  vat: /^(ндс(?:\s|$)|налог на добавленную стоимость|vat\b)/i,
  salesCost: /^себестоимост|^cost of sales\b/i,
  administration: /^управленческие расходы|^administrative expenses\b/i,
  selling: /^расходы на реализац|^коммерческие расходы|^selling expenses\b/i,
  operatingResult: /^(?:прибыль\s*[/и-]\s*убыт|результат).*?(?:реализац|текущ)|^operating (?:profit|result)\b/i,
} as const;
type Role = keyof typeof roles;
const profitAndLossAccount = /^(?:прибыли и убытки|profit and loss\b)/i;

type Movement = { alias: string; corrAlias: string; ncuDebit: string; ncuCredit: string };
type Branch = AccountMeta & { key: number };

function isWithin(node: AccountMeta, root: AccountMeta): boolean {
  return node.left != null && node.right != null && root.left != null && root.right != null
    && node.left >= root.left && node.right <= root.right;
}

function roleOf(name: string): Role | undefined {
  const folded = name.trim().replace(/ё/gi, 'е');
  // Match whole accounting terms, never number prefixes or client-specific aliases.
  return (Object.keys(roles) as Role[]).find(role => roles[role].test(folded));
}

/** Operating figures from movements of named branches in the active chart. */
export function summarizeOperatingMovements(
  accountKeys: number[],
  index: AccountNameIndex,
  movements: Movement[]
) {
  const roots = accountKeys.map(key => index.byId.get(key)).filter((root): root is AccountMeta => Boolean(root));
  const byAlias = new Map<string, Branch | null>();
  const matches = new Map<number, Role>();
  const profitAndLossRoots: AccountMeta[] = [];
  for (const [key, a] of index.byId) {
    const alias = normalizeAccountAlias(a.alias);
    if (alias) byAlias.set(alias, byAlias.has(alias) ? null : { ...a, key });
    if (profitAndLossAccount.test(a.name.trim())) profitAndLossRoots.push(a);
    if (!roots.some(root => isWithin(a, root))) continue;
    const role = roleOf(a.name);
    if (role) matches.set(key, role);
  }
  const inScope = (node: Branch) => roots.some(root => isWithin(node, root));
  const findBranch = (start: Branch) => {
    let node: Branch | undefined = start;
    let branch: { node: Branch; role: Role } | undefined;
    // The highest explicitly named branch defines the rollup. Its descendants are not separate totals.
    while (node && inScope(node)) {
      const role = matches.get(node.key);
      if (role) branch = { node, role };
      const parentKey: number | undefined = node.parent;
      const parent: AccountMeta | undefined = parentKey == null ? undefined : index.byId.get(parentKey);
      if (parentKey == null || !parent || (parent.left ?? 0) >= (node.left ?? 0)) break;
      node = { ...parent, key: parentKey };
    }
    return branch;
  };
  const branches = new Map<string, ReturnType<typeof findBranch>>();
  function branchFor(alias: string) {
    const key = normalizeAccountAlias(alias);
    if (!branches.has(key)) {
      const node = byAlias.get(key);
      branches.set(key, node ? findBranch(node) : undefined);
    }
    return branches.get(key);
  }
  const inProfitAndLoss = (alias: string) => {
    const node = byAlias.get(normalizeAccountAlias(alias));
    if (!node) return false;
    return profitAndLossRoots.some(root => isWithin(node, root));
  };
  const byBranch = new Map<number, {
    role: Role;
    accountAlias: string;
    accountName: string;
    debitNcu: string;
    creditNcu: string;
  }>();
  let transferDebit = '0';
  let transferCredit = '0';
  let hasTransfer = false;
  for (const movement of movements) {
    const branch = branchFor(movement.alias);
    if (!branch) continue;
    const { node, role } = branch;
    if (role === 'operatingResult') {
      if (inProfitAndLoss(movement.corrAlias)) {
        transferDebit = addMoney(transferDebit, movement.ncuDebit);
        transferCredit = addMoney(transferCredit, movement.ncuCredit);
        hasTransfer = true;
      }
      continue;
    }
    if (branchFor(movement.corrAlias)?.role === 'operatingResult') continue;
    const totals = byBranch.get(node.key) ?? {
      role, accountAlias: node.alias, accountName: node.name, debitNcu: '0', creditNcu: '0',
    };
    totals.debitNcu = addMoney(totals.debitNcu, movement.ncuDebit);
    totals.creditNcu = addMoney(totals.creditNcu, movement.ncuCredit);
    byBranch.set(node.key, totals);
  }
  const rows = [...byBranch.values()].map(row => ({
    ...row,
    amountNcu: row.role === 'revenue'
      ? subMoney(row.creditNcu, row.debitNcu)
      : subMoney(row.debitNcu, row.creditNcu),
  })).sort((a, b) => a.accountAlias.localeCompare(b.accountAlias));
  if (!rows.length && !hasTransfer) return undefined;
  return {
    branchRows: rows,
    totalsByRoleNcu: Object.fromEntries((Object.keys(roles) as Role[]).flatMap(role => {
      const selected = rows.filter(row => row.role === role);
      return selected.length ? [[role, selected.reduce((sum, row) => addMoney(sum, row.amountNcu), '0')]] : [];
    })),
    ...(hasTransfer ? { transferToProfitAndLossNcu: subMoney(transferDebit, transferCredit) } : {}),
  };
}
