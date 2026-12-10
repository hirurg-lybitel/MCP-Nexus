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

function asksForSupplierTaxCoverage(question: string) {
  return /(?:хватает|хватит|хватил|закрыть|покрыть|достаточн|enough|cover)/iu.test(question) &&
    /(?:расч[её]тн\p{L}*\s+(?:банковск\p{L}*\s+)?сч[её]т|current (?:bank )?accounts?)/iu.test(question) &&
    /(?:поставщик|suppliers?)/iu.test(question) && /(?:налог|бюджет|tax)/iu.test(question) &&
    !/(?:валют|соц|фсзн|страх|сотрудник|персонал|зарплат|кредитам|займ|кредитор\p{L}*\s+кроме|payroll|insurance|foreign|\b(?:50|52|55|66|67|69|70|76)\b)/iu.test(question);
}

function asksForGeneralOperatingCosts(question: string) {
  return /(?:затрат|расход|costs?|spending)/iu.test(question) &&
    /(?:сколько|сумм|how much|total)/iu.test(question) &&
    /(?:уменьши|сократи|снизи|снижен|reduc|cut)/iu.test(question) &&
    !/(?:по сч[её]т|себестоимост|налог|процент|по стать[еи]|конкретн|сч[её]т\S*\s*\d|\b(?:account|tax|interest)\b)/iu.test(question);
}

export function reportRequirements(question: string) {
  const priorityCollection = (text: string) =>
    /(?:покупател|клиент|customer|buyer)/iu.test(text) &&
    /(?:свя[зж]|очеред|приоритет|contact|priorit)/iu.test(text) &&
    /(?:вырос|рост|увелич|grew|growth|increas)/iu.test(text);
  const rules = [
    { match: asksForGeneralOperatingCosts, name:'get_trial_balance', option:'preset', value:'operating_costs',
      instruction:'For general operating cost reduction, start with get_trial_balance preset=operating_costs and the requested period. Quote the four selected accumulation branches, gross debit, internal transfers and external debit. Follow with cost article analysis for that scope. Separate subsequent sales expense recognition, overhead, and any alternative scopes explicitly.' },
    { match:priorityCollection, name:'get_balance', option:'compareFrom',
      instruction:'Use get_balance with compareFrom and dateEnd for the requested change in total buyer debt. Use the actual customer ledger; report comparison.change.debitNcu.' },
    { match:priorityCollection, name:'get_analytics_balance', option:'compareFrom',
      instruction:'Call get_analytics_balance with dimension=counterparty, side=debit, compareFrom=earlier balance date and dateEnd=later date. Select the customers in priorityContacts: it ranks all customers on both dates, including the largest increases outside the largest closing balances. For each of these exact contacts cite both balances, the selection reason and an individual question.' },
    { match: asksForSupplierTaxCoverage, name: 'compare_cash_coverage', option: 'preset', value: 'current_bank_suppliers_taxes',
      instruction: 'For current bank cash coverage of supplier and tax debts call compare_cash_coverage with preset=current_bank_suppliers_taxes and dateEnd. Read its coverage and rows. If presenting a wider scenario, separately identify the additional obligations and keep the requested coverage figure.' },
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
