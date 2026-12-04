import {
  BookOpen,
  BookSearch,
  ChartColumn,
  ChartNoAxesCombined,
  CloudRain,
  Columns3,
  Database,
  Droplets,
  FileChartColumn,
  FileText,
  Files,
  FolderCog,
  FolderOpen,
  ListChecks,
  ListFilter,
  ListTree,
  NotebookText,
  PackageSearch,
  Scale,
  Search,
  SquareTerminal,
  Stars,
  Table2,
  Thermometer,
  UsersRound,
  Wallet,
  WalletCards,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

// The protocol name stays stable across locales and is shown in tool details.
const toolIcons = new Map<string, LucideIcon>([
  ['create_query_plan', ListChecks],
  ['present_query_result', Table2],
  ['get_horoscope', Stars],
  ['run_sql', SquareTerminal],
  ['execute_sql', SquareTerminal],
  ['list_tables', Database],
  ['search_tables', Search],
  ['describe_table', Columns3],
  ['get_trial_balance', Scale],
  ['get_account_card', NotebookText],
  ['get_account_analysis', ChartColumn],
  ['get_journal_order', BookOpen],
  ['get_balance', Wallet],
  ['get_account_saldo', WalletCards],
  ['get_analytics_balance', ChartNoAxesCombined],
  ['get_chart_of_accounts', ListTree],
  ['find_account', BookSearch],
  ['find_counterparty', UsersRound],
  ['find_item', PackageSearch],
  ['find_analytics_value', ListFilter],
  ['find_document_type', Files],
  ['get_documents', FolderOpen],
  ['get_document', FileText],
  ['list_report_configs', FolderCog],
  ['run_report_config', FileChartColumn],
  ['get_humidity', Droplets],
  ['get_current_temperature', Thermometer],
  ['get_rain_probability', CloudRain],
]);

export function toolPresentation(name: string, t: (key: string) => string, serverTitle?: string) {
  const icon = toolIcons.get(name);
  if (icon) return { Icon: icon, label: t('tools.names.' + name) };

  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
  const label = serverTitle?.trim() || words.charAt(0).toUpperCase() + words.slice(1) || name;
  return { Icon: Wrench, label };
}

export function toolLabel(name: string, t: (key: string) => string) {
  return toolPresentation(name, t).label;
}
