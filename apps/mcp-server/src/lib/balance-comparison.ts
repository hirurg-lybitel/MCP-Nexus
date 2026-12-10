import { subMoney } from './money.js';

type Totals = { debitNcu: string; creditNcu: string; simpleNcu: string };

export function compareBalanceTotals(dateBegin: string, dateEnd: string, previous: Totals, current: Totals) {
  const values = (totals: Totals) => ({ debitNcu: totals.debitNcu, creditNcu: totals.creditNcu, simpleNcu: totals.simpleNcu });
  return { dateBegin, dateEnd, previous: values(previous), current: values(current), change: {
    debitNcu: subMoney(current.debitNcu, previous.debitNcu),
    creditNcu: subMoney(current.creditNcu, previous.creditNcu),
    simpleNcu: subMoney(current.simpleNcu, previous.simpleNcu),
  } };
}
