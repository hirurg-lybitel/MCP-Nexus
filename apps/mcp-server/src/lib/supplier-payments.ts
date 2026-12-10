import type { AccountNameIndex } from './account-names.js';
import { isSafeIdent } from './analytics-field.js';
import { nextSaldoDate } from './saldo-date.js';

export function bankAccountsForPayments(chart: AccountNameIndex) {
  const accounts = [...chart.byId.entries()].filter(([, account]) => !account.offbalance);
  const roots = accounts.filter(([, account]) => /^(?:расч[её]тны[йе] сч[её]т|валютны[йе] сч[её]т|специальны[йе] сч[её]т|cash at bank|bank accounts?)/i.test(account.name.trim()));
  return accounts.filter(([id, account]) => roots.some(([rootId, root]) => id === rootId ||
    (root.left != null && root.right != null && account.left != null && account.right != null &&
      root.left <= account.left && root.right >= account.right)));
}

export function lastBankPaymentSql(input: {
  fieldName: string; accountKeys: number[]; companyKeys: number[]; bankKeys: number[];
  contactIds: number[]; dateBegin: string; dateEnd: string;
}) {
  if (!isSafeIdent(input.fieldName)) throw new Error('Invalid counterparty field');
  const list = (ids: number[]) => {
    if (!ids.length || !ids.every(id => Number.isSafeInteger(id) && id > 0)) throw new Error('Invalid payment scope');
    return ids.join(', ');
  };
  return `SELECT e.${input.fieldName} AS analytics_id, MAX(e.entrydate) AS last_bank_payment
FROM ac_entry e
WHERE e.accountkey IN (${list(input.accountKeys)})
 AND e.companykey IN (${list(input.companyKeys)})
 AND e.${input.fieldName} IN (${list(input.contactIds)})
 AND e.entrydate >= DATE '${input.dateBegin}' AND e.entrydate < DATE '${nextSaldoDate(input.dateEnd)}'
 AND e.accountpart = 'D' AND e.debitncu > 0
 AND EXISTS (SELECT 1 FROM ac_entry b WHERE b.recordkey = e.recordkey AND b.companykey = e.companykey
   AND b.accountkey IN (${list(input.bankKeys)}) AND b.accountpart = 'C' AND b.creditncu > 0)
GROUP BY e.${input.fieldName}`;
}
