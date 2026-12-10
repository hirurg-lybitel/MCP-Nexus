type ReportConfig = { id: string | number; name: string; className: string; showInExplorer?: number; supported?: boolean };

function records(value: unknown): ReportConfig[] {
  return Array.isArray(value) ? value.filter(item => item && typeof item === 'object' && item.id != null &&
    typeof item.name === 'string' && typeof item.className === 'string' && item.supported !== false) : [];
}

/** Disambiguate the requested run independently from the classes the user asked to list. */
export class SavedReportSelection {
  private readonly configs = new Map<string, ReportConfig>();
  private readonly question: string;

  constructor(question: string) { this.question = question.toLowerCase(); }

  recordList(list: { configs?: unknown; suggestedConfigs?: unknown }) {
    for (const config of [...records(list.configs), ...records(list.suggestedConfigs)]) this.configs.set(String(config.id), config);
  }

  validate(id: unknown) {
    const run = /(?:запуст\p{L}*|сформиру\p{L}*|постро\p{L}*|выполни\p{L}*|\brun\b|\bgenerate\b)(.*)/iu.exec(this.question);
    if (!run) return;
    const trial = /осв|оборот(?:но[-\s]сальдов|к)|trial balance/i;
    const card = /карт\p{L}*\s+сч[её]та|account card/iu;
    const target = run[1];
    if (trial.test(target) && card.test(target)) return;
    if (/\bID\s*[:=№#]?\s*\d+/i.test(target) || /все|кажд|несколько|\ball\b/i.test(target)) return;
    const configs = [...this.configs.values()];
    const named = configs.filter(config => config.name.length > 3 && target.includes(config.name.toLowerCase()));
    const desiredClass = trial.test(target) ? 'TAccCirculationListConfig' : card.test(target) ? 'TAccCardConfig'
      : trial.test(this.question) && card.test(this.question) && !/все|обе|кажд|both|all/i.test(target) ? 'TAccCirculationListConfig' : undefined;
    if (!desiredClass && !named.length) return;
    const pool = named.length ? named : configs.filter(config => config.className.toLowerCase() === desiredClass?.toLowerCase());
    const candidates = named.length || !pool.some(config => config.showInExplorer === 1) ? pool : pool.filter(config => config.showInExplorer === 1);
    if (candidates.some(config => String(config.id) === String(id))) return;
    return { executed: false, code: 'REPORT_SELECTION_MISMATCH',
      message: 'Client skipped an unrelated configuration before calling the worker. Only the matching report was requested. Choose from candidates if it has not already been displayed.',
      candidates: candidates.map(({ id, name, className }) => ({ id, name, className })) };
  }
}
