/** The requirement applies to a combined working capital question. Single-account queries keep their ordinary workflow. */
export function asksForWorkingCapital(question: string) {
  return /(?:запас|материал|inventor|stocks|materials)/iu.test(question) &&
    /(?:незаверш|нзп|work in (?:progress|process)|\bwip\b)/iu.test(question) &&
    /(?:аванс|предоплат|advances|prepayments)/iu.test(question);
}

export function asksForSupplierPaymentRecency(question: string) {
  const outgoing = /(?:кому|поставщик|supplier|vendor|whom)/iu.test(question);
  const payment = /(?:платим|платил|оплачив|плат[её]ж|оплат|payments?|\bpaid\b|\bpay\b)/iu.test(question);
  const recency = /(?:давно|последн|когда|с каких пор|how long|overdue|last|when|longest)/iu.test(question);
  return outgoing && payment && recency;
}

export function asksForOverdueDebt(question: string) {
  return /(?:просроч|overdue|past[ -]due)/iu.test(question) &&
    /(?:дебитор|покупател|поставщик|долг|задолж|debt|receivable|customer|arrears)/iu.test(question);
}

function asksForMainProductionRanking(question: string) {
  return /(?:производств|production|manufactur)/iu.test(question) &&
    /(?:стать[ияеи]|рост|больше|increas|cost (?:article|categor))/iu.test(question) &&
    !/(?:вспомогательн|общепроизводственн|общехозяйственн|сч[её]т\S*\s*\d|overhead|auxiliary|account\s*\d)/iu.test(question);
}

export function reportRequirements(question: string) {
  const rules = [
    { match: asksForWorkingCapital, name: 'summarize_balances',
      instruction: 'Use summarize_balances with preset=materials_wip_supplier_advances for the basic three components. Respect any explicitly specified different accounts, date or company.' },
    { match: asksForSupplierPaymentRecency, name: 'get_analytics_balance', option: 'includeLastBankPayment', value: true,
      instruction: 'Call get_analytics_balance on the supplier settlements branch, side=credit, dimension=counterparty, includeLastBankPayment=true. Cite named suppliers and lastBankPaymentDate from paymentHistory.oldestConfirmed. State the checked scope and dates. A lastEntryDate can be any posting. Absence of payment in the window does not establish a contractual due date.' },
    { match: asksForOverdueDebt, name: 'get_overdue_snapshot',
      instruction: 'Call get_overdue_snapshot on or before the requested date. Cite snapshotDate, named overdue entries with amount and recorded days when available, and explain its scope separately from ledger balances. Use the actual spelling returned by the reports.' },
    { match: asksForMainProductionRanking, name: 'compare_analytics_turnovers', option: 'preset', value: 'main_production',
      instruction: 'For a production article ranking call compare_analytics_turnovers with preset=main_production, side=debit, requested dates and limit; omit accountKeys. Report the named branch and the top increases. If additional branches are discussed, compare them separately. Explain what data would distinguish changes in price, use and output for each article.' },
  ];
  return rules.filter(rule => rule.match(question));
}
