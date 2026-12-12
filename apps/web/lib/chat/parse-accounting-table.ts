import type { TableDisplayData } from '@/types';
import { labelForColumn, normalizeColumnLabels } from './column-labels';
import { buildDisplayTableFromRows } from './column-picker';

const ACCOUNTING_COLUMN_LABELS: Record<string, string> = {
  period: 'Период', paymentsMinusSalesNcu: 'Оплаты минус реализация', salesNcu: 'Реализация', paymentsNcu: 'Денежные оплаты', revenueAccounts: 'Счета выручки', cashAccounts: 'Денежные счета',
  grossDebitNcu: 'Оборот Дт', internalDebitNcu: 'Внутри выбранных счетов', externalDebitNcu: 'Извне выбранных счетов',
  totalNcu: 'Итого',
  previousDebitNcu: 'Долг на начало', growthNcu: 'Изменение долга', compareFrom: 'На начало', criterion: 'Основание выбора',
  ACCOUNT_ALIAS: 'Счёт',
  ACCOUNT_NAME: 'Название',
  ACCOUNT_ID: 'ID счёта',
  BEGIN_DEBIT: 'Сальдо нач. Дт',
  BEGIN_CREDIT: 'Сальдо нач. Кт',
  DEBIT: 'Оборот Дт',
  CREDIT: 'Оборот Кт',
  END_DEBIT: 'Сальдо кон. Дт',
  END_CREDIT: 'Сальдо кон. Кт',
  OFFBALANCE: 'Забаланс',
  alias: 'Счёт',
  accountAlias: 'Счёт',
  fieldLabel: 'Аналитика',
  label: 'Группа',
  netDebitNcu: 'Дт минус Кт',
  debit: 'Оборот Дт',
  credit: 'Оборот Кт',
  ALIAS: 'Счёт',
  NAME: 'Название',
  accountName: 'Название',
  corrAlias: 'Корр. счёт',
  corrAccountName: 'Корр. название',
  ncuDebit: 'Дебет NCU',
  ncuCredit: 'Кредит NCU',
  debitNcu: 'Дебет NCU',
  creditNcu: 'Кредит NCU',
  simpleNcu: 'Сальдо (нетто)',
  entryDate: 'Дата',
  groupKey: 'Группа',
  month: 'Месяц',
  documentName: 'Документ',
  number: 'Номер',
  description: 'Содержание',
  name: 'Название',
  className: 'Класс',
  reportKind: 'Тип отчёта',
  id: 'ID',
  analyticsId: 'ID аналитики',
  analyticsName: 'Контрагент / значение',
  lastEntryDate: 'Последняя проводка',
  lastBankPaymentDate: 'Последняя банковская оплата',
  overdueNcu: 'Просроченная сумма', daysOverdue: 'Дней по регистру', contractNumber: 'Договор', debtDate: 'Дата долга',
  baselineNcu: 'Базовый период', comparisonNcu: 'Сравниваемый период', differenceNcu: 'Изменение',
  balanceNcu: 'Сальдо NCU',
  amountNcu: 'Сумма NCU',
  role: 'Показатель',
  measure: 'Вид сальдо',
  group: 'Группа',
  balanceSide: 'Сторона',
  rank: 'Место',
  NCU_BEGIN_DEBIT: 'Сальдо нач. Дт',
  NCU_BEGIN_CREDIT: 'Сальдо нач. Кт',
  NCU_DEBIT: 'Оборот Дт',
  NCU_CREDIT: 'Оборот Кт',
  NCU_END_DEBIT: 'Сальдо кон. Дт',
  NCU_END_CREDIT: 'Сальдо кон. Кт',
};

type RowSource = {
  keys: string[];
  title: (record: Record<string, unknown>) => string;
};

function balanceTitle(r: Record<string, unknown>): string {
  const alias =
    typeof r.accountAlias === 'string' && r.accountAlias
      ? r.accountAlias
      : String(r.accountKey ?? '');
  const date = typeof r.dateEnd === 'string' ? r.dateEnd : '';
  if (alias && date) return `Сальдо ${alias} на ${date}`;
  if (alias) return `Сальдо ${alias}`;
  return 'Сальдо счёта';
}

const ACCOUNTING_ROW_SOURCES: Record<string, RowSource> = {
  compare_analytics_turnovers: { keys: ['rows'], title: r => ['Изменение по статьям затрат', r.companyName,
    Array.isArray(r.accountLabels) ? r.accountLabels.join(', ') : '', asRecord(r.baseline)?.dateBegin, asRecord(r.comparison)?.dateEnd].filter(Boolean).join(' · ') },
  get_overdue_snapshot: { keys: ['rows'], title: r => 'Регистр просроченной дебиторской задолженности на ' + r.snapshotDate },
  get_account_turnovers: {
    keys: ['accounts'],
    title: r => `Обороты по счетам ${r.dateBegin} – ${r.dateEnd}`,
  },
  get_trial_balance: {
    keys: ['accounts'],
    title: (r) => {
      const begin = typeof r.dateBegin === 'string' ? r.dateBegin : '';
      const end = typeof r.dateEnd === 'string' ? r.dateEnd : '';
      if (begin && end) return `ОСВ ${begin} – ${end}`;
      return 'ОСВ';
    },
  },
  get_account_analysis: {
    keys: ['rows'],
    title: (r) => {
      const alias =
        typeof r.accountAlias === 'string' && r.accountAlias
          ? r.accountAlias
          : String(r.accountKey ?? '');
      return alias ? `Анализ счёта ${alias}` : 'Анализ счёта';
    },
  },
  get_balance: {
    keys: ['rows'],
    title: balanceTitle,
  },
  get_account_saldo: {
    keys: ['rows'],
    title: balanceTitle,
  },
  summarize_balances: {
    keys: ['rows'],
    title: (r) => typeof r.dateEnd === 'string' ? `Сальдо на ${r.dateEnd}` : 'Сальдо по счетам',
  },
  compare_cash_coverage: {
    keys: ['rows'],
    title: (r) => typeof r.dateEnd === 'string' ? `Сальдо на ${r.dateEnd}` : 'Сальдо по счетам',
  },
  get_analytics_balance: {
    keys: ['rows'],
    title: (r) => {
      const alias =
        typeof r.accountAlias === 'string' && r.accountAlias
          ? r.accountAlias
          : String(r.accountKey ?? '');
      const date = typeof r.dateEnd === 'string' ? r.dateEnd : '';
      const label =
        typeof r.fieldLabel === 'string' && r.fieldLabel
          ? r.fieldLabel
          : 'аналитика';
      if (alias && date) return `Развёртка ${alias} по ${label} на ${date}`;
      if (alias) return `Развёртка ${alias} по ${label}`;
      return `Развёртка по ${label}`;
    },
  },
  get_journal_order: {
    keys: ['rows'],
    title: (r) => {
      const alias =
        typeof r.accountAlias === 'string' && r.accountAlias
          ? r.accountAlias
          : String(r.accountKey ?? '');
      return alias ? `Журнал-ордер ${alias}` : 'Журнал-ордер';
    },
  },
  get_account_card: {
    keys: ['entries'],
    title: (r) => {
      const alias =
        typeof r.accountAlias === 'string' && r.accountAlias
          ? r.accountAlias
          : String(r.accountKey ?? '');
      return alias ? `Карта счёта ${alias}` : 'Карта счёта';
    },
  },
  list_report_configs: {
    keys: ['configs', 'rows'],
    title: () => 'Настройки отчётов',
  },
  run_report_config: {
    keys: ['rows', 'accounts', 'entries'],
    title: r => [r.configName ?? 'Сохранённый отчёт', r.dateBegin, r.dateEnd].filter(Boolean).join(' · '),
  },
};

function trialBalanceColumns(toolName: string, allKeys: string[]) {
  const amounts = ['BEGIN_DEBIT', 'BEGIN_CREDIT', 'DEBIT', 'CREDIT', 'END_DEBIT', 'END_CREDIT'];
  if (toolName === 'get_trial_balance' || toolName === 'get_account_turnovers') {
    return ['ACCOUNT_ALIAS', 'ACCOUNT_NAME', ...amounts].filter(key => allKeys.includes(key));
  }
  if (toolName === 'run_report_config' && allKeys.includes('NCU_BEGIN_DEBIT')) {
    return ['ALIAS', 'NAME', ...amounts.map(key => `NCU_${key}`)].filter(key => allKeys.includes(key));
  }
  return [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Drop nested objects/arrays so the UI table stays flat. */
export function flattenAccountingRow(
  row: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value == null) {
      out[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      out[key] = value.length;
      continue;
    }
    if (typeof value === 'object') {
      continue;
    }
    out[key] = value;
  }
  return out;
}

function pickRowArray(
  record: Record<string, unknown>,
  keys: string[]
): Record<string, unknown>[] | null {
  for (const key of keys) {
    const value = record[key];
    if (!Array.isArray(value) || value.length === 0) continue;
    const rows = value
      .map(asRecord)
      .filter((r): r is Record<string, unknown> => r !== null)
      .map(flattenAccountingRow);
    if (rows.length > 0) return rows;
  }
  return null;
}

export function isAccountingTableTool(toolName: string): boolean {
  return Object.prototype.hasOwnProperty.call(ACCOUNTING_ROW_SOURCES, toolName);
}

type AccountingView = 'main' | 'correspondence' | 'topDebit' | 'topCredit' | 'financial' | 'coverage' | 'aggregates' | 'priority' | 'settlements' | 'comparison' | 'transfers' | 'payments';

const reportViews: Record<string, AccountingView[]> = {
  get_account_turnovers: ['aggregates', 'main'],
  get_trial_balance: ['transfers','aggregates','main'],
  get_account_analysis: ['settlements','aggregates','financial','main'],
  get_journal_order: ['settlements','aggregates','main','correspondence'],
  get_balance: ['comparison','main'],
  get_account_saldo: ['comparison','main'],
  get_analytics_balance: ['comparison','priority','payments','aggregates','main'],
  summarize_balances: ['aggregates','main'],
  compare_cash_coverage: ['coverage','main'],
};

export function accountingReportViews(toolName: string, result: string, main: TableDisplayData | null, rankedJournal = false) {
  const views: AccountingView[] = rankedJournal && toolName === 'get_journal_order'
    ? ['topDebit', 'topCredit', ...reportViews.get_journal_order!] : reportViews[toolName] ?? ['main'];
  let report: Record<string, unknown> | undefined;
  if (views.length > 1) {
    try { report = asRecord(JSON.parse(result)) ?? undefined; } catch { /* No report to display. */ }
  }
  return views.flatMap(view => {
    const data = view === 'main' ? main : report ? parseAccountingToolTable(toolName, report, view) : null;
    return data ? [{ suffix: view === 'main' ? '' : '-' + view, data }] : [];
  });
}

export function parseAccountingToolTable(
  toolName: string,
  resultText: string | Record<string, unknown>,
  view: AccountingView = 'main'
): TableDisplayData | null {
  const source = ACCOUNTING_ROW_SOURCES[toolName];
  if (!source) return null;

  let data: unknown;
  try {
    data = typeof resultText === 'string' ? JSON.parse(resultText) : resultText;
  } catch {
    return null;
  }

  const record = asRecord(data);
  if (!record || record.error || record.isError) {
    return null;
  }

  const rowsFromField = (key: string) => pickRowArray(record, [key]) ?? [];
  const rankedRows = toolName === 'get_analytics_balance' && record.side === 'both'
    ? [
      ...rowsFromField('topDebit').map((row, i) => ({ ...row, balanceSide: 'Дебет', rank: i + 1 })),
      ...rowsFromField('topCredit').map((row, i) => ({ ...row, balanceSide: 'Кредит', rank: i + 1 })),
    ]
    : [];
  let rowObjects: Record<string, unknown>[] | null;
  switch (view) {
    case 'topDebit':
    case 'topCredit': {
      const side = view === 'topDebit' ? 'ncuDebit' : 'ncuCredit';
      rowObjects = (Array.isArray(record.rows) ? record.rows : []).flatMap(period =>
        (pickRowArray(period, [view]) ?? []).map((r, i) => ({
          ...(period.month ? { month: period.month } : {}), rank: i + 1,
          corrAlias: r.corrAlias, corrAccountName: r.corrAccountName, [side]: r[side],
        })));
      break;
    }
    case 'correspondence': rowObjects = journalCorrespondence(record); break;
    case 'financial': rowObjects = financialRows(record); break;
    case 'payments': {
      const history = asRecord(record.paymentHistory);
      rowObjects = (history ? pickRowArray(history, ['oldestConfirmed']) ?? [] : []).map(row => ({
        analyticsName: row.analyticsName, creditNcu: row.creditNcu, lastBankPaymentDate: row.lastBankPaymentDate,
      }));
      break;
    }
    case 'priority': rowObjects = rowsFromField('priorityContacts').map(row => ({ analyticsName: row.analyticsName, compareFrom: record.compareFrom, previousDebitNcu: row.previousDebitNcu, dateEnd: record.dateEnd, debitNcu: row.debitNcu, growthNcu: row.growthNcu, criterion: row.criterion === 'growth' ? 'Рост долга' : 'Размер долга' })); break;
    case 'transfers': {
      const transfer = asRecord(record.transferBreakdown);
      rowObjects = transfer ? [{ accountAlias: Array.isArray(transfer.accountAliases) ? transfer.accountAliases.join(', ') : '',
        grossDebitNcu: transfer.grossDebitNcu, internalDebitNcu: transfer.internalDebitNcu, externalDebitNcu: transfer.externalDebitNcu }] : [];
      break;
    }
    case 'comparison': {
      const comparison = asRecord(record.comparison);
      rowObjects = comparison ? ['previous','current','change'].flatMap((key, index) => {
        const totals = asRecord(comparison[key]);
        return totals ? [{ period: [comparison.dateBegin, comparison.dateEnd, 'Изменение'][index],
          accountAlias: record.accountAlias, fieldLabel: record.fieldLabel ?? record.fieldName, ...totals }] : [];
      }) : [];
      break;
    }
    case 'settlements': {
      const periods = toolName === 'get_journal_order'
        ? (Array.isArray(record.rows) ? record.rows.map(asRecord).filter((row): row is Record<string, unknown> => row !== null) : [])
        : [record];
      rowObjects = periods.flatMap(period => {
        const flow = asRecord(period.customerSettlements);
        if (!flow) return [];
        return [{ period: period.month ?? period.entryDate ?? [record.dateBegin, record.dateEnd].join(' — '),
          salesNcu: flow.salesNcu, paymentsNcu: flow.paymentsNcu, paymentsMinusSalesNcu: flow.paymentsMinusSalesNcu,
          revenueAccounts: Array.isArray(flow.revenueAccounts) ? flow.revenueAccounts.join(', ') : '',
          cashAccounts: Array.isArray(flow.cashAccounts) ? flow.cashAccounts.join(', ') : '' }];
      });
      break;
    }
    case 'aggregates': rowObjects = reportAggregates(toolName, record); break;
    case 'coverage': rowObjects = coverageRows(record); break;
    default:
      rowObjects = rankedRows.length ? rankedRows
        : toolName === 'get_journal_order' ? journalTotals(record)
        : pickRowArray(record, source.keys);
  }
  if (!rowObjects?.length) return null;

  const truncated = Boolean(record.truncated);

  const columnLabels = normalizeColumnLabels({
    ...ACCOUNTING_COLUMN_LABELS,
    ...(asRecord(record.columnLabels) as Record<string, string> | null),
  });
  const allKeys = [...new Set(rowObjects.flatMap((row) => Object.keys(row)))].sort();
  const preferredColumns = view === 'main' ? trialBalanceColumns(toolName, allKeys) : [];
  const displayKeys = preferredColumns.length
    ? preferredColumns
    : buildDisplayTableFromRows(rowObjects).columns;
  const columns = displayKeys.map((key) => ({
    key,
    label: labelForColumn(key, columnLabels),
    meta: accountingColumnMeta(key),
  }));

  const displayKeySet = new Set(displayKeys);
  const hiddenColumns = allKeys
    .filter((key) => !displayKeySet.has(key))
    .map((key) => ({
      key,
      label: labelForColumn(key, columnLabels),
      meta: accountingColumnMeta(key),
    }));

  return {
    title: view === 'correspondence' ? `${source.title(record)} · корреспонденции`
      : view === 'topDebit' ? source.title(record) + ' · Крупнейшие дебетовые обороты'
      : view === 'topCredit' ? source.title(record) + ' · Крупнейшие кредитовые обороты'
      : view === 'financial' ? 'Показатели текущей деятельности'
      : view === 'transfers' ? [source.title(record), record.companyName, 'Переносы между счетами в нац. валюте'].filter(Boolean).join(' · ')
      : view === 'comparison' ? [source.title(record), record.companyName, 'Сравнение сальдо в нац. валюте'].filter(Boolean).join(' · ')
      : view === 'settlements' ? [source.title(record), record.companyName, 'Реализация и денежные оплаты в нац. валюте'].filter(Boolean).join(' · ')
      : view === 'priority' ? 'Покупатели для первоочередной связи'
      : view === 'payments' ? 'Поставщики по дате последней банковской оплаты'
      : view === 'coverage' ? 'Покрытие обязательств'
      : view === 'aggregates' ? [source.title(record), record.companyName, record.dateBegin, record.dateEnd, 'итоги в нац. валюте'].filter(Boolean).join(' · ')
      : source.title(record),
    forceTable: view !== 'main' || undefined,
    columns,
    hiddenColumns: hiddenColumns.length > 0 ? hiddenColumns : undefined,
    rows: rowObjects,
    meta: {
      rowCount:
        view === 'main' && !rankedRows.length && typeof record.rowCount === 'number'
          ? record.rowCount : rowObjects.length,
      truncated,
      hiddenColumnCount: hiddenColumns.length,
      allColumnCount: allKeys.length,
    },
  };
}

function reportAggregates(toolName: string, record: Record<string, unknown>): Record<string, unknown>[] {
  if (toolName === 'summarize_balances' && typeof record.totalNcu === 'string') {
    const accounts = (pickRowArray(record, ['rows']) ?? []).map(row => row.accountAlias).join(', ');
    return [{ accountAlias: accounts, dateEnd: record.dateEnd, totalNcu: record.totalNcu }];
  }
  if (toolName === 'get_trial_balance' || toolName === 'get_account_turnovers') {
    const branches = pickRowArray(record, ['turnoverByBranch']);
    if (branches?.length) return branches;
    if (toolName === 'get_account_turnovers') return [];
    const totals = asRecord(record.totals);
    return totals ? [totals] : [];
  }
  if (toolName === 'get_account_analysis') {
    const rows = pickRowArray(record, ['correspondenceTotals']) ?? [];
    const closing = asRecord(record.retainedEarningsClosing);
    if (closing) rows.push({ corrAlias: Array.isArray(closing.accounts) ? closing.accounts.join(', ') : '',
      corrAccountName: 'Чистый перенос на нераспределённую прибыль', ncuDebit: closing.debitNcu, ncuCredit: closing.creditNcu,
      netDebitNcu: closing.netTransferredNcu });
    return rows;
  }
  if (toolName === 'get_analytics_balance') {
    const totals = asRecord(record.totals);
    if (!totals || totals.debitNcu == null || totals.creditNcu == null) return [];
    return [{ accountAlias: record.accountAlias, fieldLabel: record.fieldLabel, dateEnd: record.dateEnd,
      debitNcu: totals.debitNcu, creditNcu: totals.creditNcu, simpleNcu: totals.simpleNcu }];
  }
  if (toolName === 'get_journal_order' && Array.isArray(record.rows)) {
    return record.rows.flatMap(value => {
      const row = asRecord(value);
      return row ? (pickRowArray(row, ['correspondentTotals']) ?? []).map(({ label, ncuDebit, ncuCredit, netDebitNcu }) =>
        ({ period: row.groupKey, label, ncuDebit, ncuCredit, netDebitNcu })) : [];
    });
  }
  return [];
}

function financialRows(record: Record<string, unknown>) {
  const summary = asRecord(record.operatingSummary);
  if (!summary) return [];
  const labels: Record<string, string> = {
    revenue: 'Выручка с НДС',
    vat: 'НДС',
    salesCost: 'Себестоимость',
    administration: 'Управленческие расходы',
    selling: 'Расходы на реализацию',
  };
  const rows = Object.entries(asRecord(summary.totalsByRoleNcu) ?? {}).map(([role, amountNcu]) => ({
    role: labels[role] ?? role, amountNcu,
  }));
  if (typeof summary.transferToProfitAndLossNcu === 'string') {
    rows.push({ role: 'Перенос результата на счёт прибылей и убытков', amountNcu: summary.transferToProfitAndLossNcu });
  }
  return rows;
}

function coverageRows(record: Record<string, unknown>) {
  const coverage = asRecord(record.coverage);
  if (!coverage) return [];
  return [
    { role: 'Доступные средства', amountNcu: coverage.availableNcu },
    { role: 'Обязательства', amountNcu: coverage.requiredNcu },
    { role: coverage.status === 'shortfall' ? 'Разница (дефицит)' : coverage.status === 'surplus' ? 'Разница (избыток)' : 'Разница', amountNcu: coverage.differenceNcu },
  ];
}

function accountingColumnMeta(key: string) {
  const field = key.replace(/_/g, '').toLowerCase();
  if (['alias', 'accountalias', 'corralias', 'number', 'documentnumber', 'groupkey', 'month'].includes(field)) {
    return { fieldType: 'VARCHAR' };
  }
}

function journalCorrespondence(record: Record<string, unknown>) {
  if (!Array.isArray(record.rows)) return [];
  return record.rows.flatMap(value => {
    const row = asRecord(value);
    if (!row || !Array.isArray(row.correspondence)) return [];
    return row.correspondence.flatMap(value => {
      const detail = asRecord(value);
      if (!detail) return [];
      return [{ ...(row.month ? { month: row.month } : {}), ...(row.entryDate ? { entryDate: row.entryDate } : {}), ...detail }];
    });
  });
}

function journalTotals(record: Record<string, unknown>) {
  if (!Array.isArray(record.rows)) return [];
  return record.rows.flatMap(value => {
    const row = asRecord(value);
    if (!row) return [];
    const { correspondence, correspondentTotals, customerSettlements, topDebit, topCredit, ...totals } = row;
    return [flattenAccountingRow(totals)];
  });
}
