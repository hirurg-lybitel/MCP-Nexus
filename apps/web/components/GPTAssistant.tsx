'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { flushSync } from 'react-dom';
import MessageList from './MessageList';
import AnalysisGraphic from './AnalysisGraphic';
import InputArea from './InputArea';
import ToolsPanel from './ToolsPanel';
import PinnedTableDock from './PinnedTableDock';
import { useMcpAdapter } from '@/lib/mcp/hook/useMcpAdapter';
import {
  CHAT_CONTENT_MAX_WIDTH,
  GPT_MODEL_GENERAL,
} from '@/constants';
import {
  markAllPlanStepsCompleted,
  markPlanStepCompleted,
  markPlanStepRunning,
} from '@/lib/chat/plan-progress';
import { ChatCompletionCreateParamsBase } from 'openai/resources/chat/completions.js';
import {
  ChatCompletion,
  ChatCompletionFunctionTool,
  ChatCompletionMessageParam,
} from 'openai/resources';
import { executeAgentTool } from '@/lib/agent/execute-agent-tool';
import { AgentToolName, isAgentTool } from '@/lib/agent/tool-names';
import { shouldShowToolCallPanel } from '@/lib/chat/tool-ui';
import { GptFunctionName, GptFunctions } from '@/lib/openai/functions';
import { selectMcpToolsForQuestion } from '@/lib/agent/functions';
import { Message, QueryPlanData, Tool } from '@/types';
import { getHoroscope } from '@/lib/openai/actions';
import { useMcpKeyStore } from '@/stores/useMcpKeyStore';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import PromptArgsModal from './PromptArgsModal';
import { McpPrompt } from '@/lib/mcp/client';
import { parseQueryPlanFromToolResult } from '@/lib/chat/parse-query-plan';
import { FinalSqlResult, isSqlQueryTool, parseTableFromToolResult } from '@/lib/chat/parse-tool-table';
import { accountingReportViews } from '@/lib/chat/parse-accounting-table';
import { JOURNAL_TOTALS_INSTRUCTION, JOURNAL_TOTALS_MARKER, collectReportAmounts, journalPeriodSummary, renderJournalTotals } from '@/lib/chat/journal-period-summary';
import { buildSystemPrompt, SQL_RESULT_EXPLANATION } from '@/lib/chat/system-prompt';
import { TurnUsageAccumulator } from '@/lib/chat/turn-usage';
import { usableModelChoice } from '@/lib/chat/model-choice';
import { projectToolResultForModel } from '@/lib/agent/agent-tool-projector';
import { reportRequirements, simpleCoverageDate } from '@/lib/chat/report-intent';
import { documentCostSummary } from '@/lib/chat/document-cost-summary';
import { reportReceipt } from '@/lib/chat/report-receipt';
import { FinancialComparison, calendarComparisonHint, financialComparisonIntent } from '@/lib/chat/financial-comparison';
import { BalanceScopeSummary } from '@/lib/chat/balance-scope-summary';
import { SavedReportSelection } from '@/lib/chat/saved-report-turn';
import { toolResultPayload } from '@/lib/chat/tool-result-payload';
import { sanitizeToolResultForUi } from '@/lib/chat/tool-result-ui-sanitize';
import { estimateToolTokens } from '@/lib/chat/tool-tokens';
import { useDomainContextStore } from '@/stores/useDomainContextStore';
import { useLocaleStore } from '@/stores/useLocaleStore';
import { useNotificationSettingsStore } from '@/stores/useNotificationSettingsStore';
import { useChatStorageFailure, useChatStore } from '@/stores/useChatStore';
import { useTranslations } from '@/lib/i18n/use-translations';
import { notifyTurnCompleteIfBackground } from '@/lib/notifications/notify-turn-complete';
import { useNotificationPermissionOnOpen } from '@/lib/notifications/use-notification-permission-on-open';

const LOCALE_PROMPT_ARG = 'locale';

function getUserPromptArguments(
  prompt: McpPrompt
): NonNullable<McpPrompt['arguments']> {
  return (
    prompt.arguments?.filter((arg) => arg.name !== LOCALE_PROMPT_ARG) ?? []
  );
}

function promptNeedsArgsModal(prompt: McpPrompt): boolean {
  return getUserPromptArguments(prompt).length > 0;
}

class ChatRequestError extends Error {
  constructor(readonly translationKey: string) {
    super(translationKey);
  }
}

export default function GPTAssistant({ active }: { active: boolean }) {
  const messages = useChatStore((state) => state.messages);
  const input = useChatStore((state) => state.draft);
  const setInput = useChatStore((state) => state.setDraft);
  const storageFailed = useChatStorageFailure((state) => state.failed);
  const [ready, setReady] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const activeTurn = useRef<{ id: string; controller: AbortController } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pendingMessage = messages.find((message) => message.turnStatus === 'pending');
  const loading = Boolean(pendingMessage);

  useEffect(() => {
    void Promise.resolve(useChatStore.persist.rehydrate()).then(() => setReady(true));
  }, []);

  // Dismiss the catalogue when the persistent chat workspace leaves the screen.
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setToolsOpen(false);
  }

  const [showCommandMenu, setShowCommandMenu] = useState(false);
  const [commandFilter, setCommandFilter] = useState('');
  const [selectedPromptIndex, setSelectedPromptIndex] = useState(0);
  const selectedOptionRef = useRef<HTMLButtonElement>(null);
  const [showArgsModal, setShowArgsModal] = useState(false);
  const [selectedPrompt, setSelectedPrompt] = useState<McpPrompt | null>(null);

  const { mcpKey, isValidated } = useMcpKeyStore();
  const { domainContext } = useDomainContextStore();
  const locale = useLocaleStore((s) => s.locale);
  const completionNotificationsEnabled = useNotificationSettingsStore(
    (s) => s.completionNotificationsEnabled
  );
  useNotificationPermissionOnOpen(completionNotificationsEnabled);
  const { t } = useTranslations();

  const {
    tools,
    prompts,
    isConnected,
    isConnecting,
    authRequired: mcpAuthRequired,
    mcpKeyVerified,
    access,
    accessCheckFailed,
    callTool,
    getPrompt,
    instructions: mcpInstructions,
    error: mcpError,
  } = useMcpAdapter();
  const mcpKeyMissing = mcpAuthRequired === true && !mcpKeyVerified;
  const canAsk = Boolean(access?.openAiConfigured && !mcpKeyMissing && (!access.managed || isConnected));

  const filteredPrompts = useMemo(() => {
    const filter = commandFilter.toLowerCase();
    return prompts.map((prompt) => {
      const key = `promptDescriptions.${prompt.name}`;
      const label = t(key);
      return label === key ? prompt : { ...prompt, description: label };
    }).filter(({ name, description }) =>
      name.toLowerCase().includes(filter) || description?.toLowerCase().includes(filter)
    );
  }, [prompts, commandFilter, t]);

  useEffect(() => {
    if (active && showCommandMenu) {
      selectedOptionRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [active, showCommandMenu, selectedPromptIndex, filteredPrompts]);

  const hostTools = useMemo<Tool[]>(
    () =>
      GptFunctions.map((t) => ({
        name: t.function.name,
        description: t.function.description ?? '',
        inputSchema: t.function.parameters ?? {},
      })),
    []
  );

  const mcpTools = useMemo<ChatCompletionFunctionTool[]>(() => {
    if (!isConnected) {
      return [];
    }
    return tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
      },
    }));
  }, [isConnected, tools]);

  const toolsList = useMemo<Tool[]>(
    () => [
      ...hostTools,
      ...tools.map((tool) => ({
        name: tool.name,
        title: tool.title ?? tool.annotations?.title,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
      })),
    ],
    [hostTools, tools]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setInput(value);
    setPromptError(null);

    const lastWord = value.split(/\s/).pop() || '';
    if (lastWord.startsWith('/')) {
      const newFilter = lastWord.slice(1);
      setShowCommandMenu(true);
      if (!showCommandMenu || newFilter !== commandFilter) {
        setSelectedPromptIndex(0);
      }
      setCommandFilter(newFilter);
    } else {
      setShowCommandMenu(false);
    }
  };

  function extractPromptText(
    messages: Array<{ role: string; content?: unknown }>
  ): string {
    if (!Array.isArray(messages)) return '';
    return messages
      .map((m) => {
        const content = m.content;
        if (
          content &&
          typeof content === 'object' &&
          'text' in content &&
          typeof (content as { text: string }).text === 'string'
        ) {
          return (content as { text: string }).text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n\n');
  }

  async function handleSelectPrompt(prompt: McpPrompt) {
    if (promptNeedsArgsModal(prompt)) {
      setSelectedPrompt(prompt);
      setShowArgsModal(true);
      setShowCommandMenu(false);
      return;
    }

    try {
      const result = await getPrompt(prompt.name, { locale });
      const text = extractPromptText(result.messages ?? []);
      insertPrompt(text);
    } catch {
      setPromptError('chat.failedLoadPrompt');
    } finally {
      setShowCommandMenu(false);
    }
  }

  async function handleArgsSubmit(args: Record<string, unknown>) {
    if (!selectedPrompt) return;

    try {
      const result = await getPrompt(selectedPrompt.name, { ...args, locale });
      const text = extractPromptText(result.messages ?? []);
      insertPrompt(text);
    } catch {
      setPromptError('chat.failedLoadParameterizedPrompt');
    }
  }

  function insertPrompt(text: string) {
    const draft = useChatStore.getState().draft;
    const prefix = draft.replace(/\/\S*$/, '').trimEnd();
    setInput(prefix && text ? prefix + '\n' + text : prefix || text);
    inputRef.current?.focus();
  }

  function handleSuggestFollowUp(text: string) {
    setInput(text.trim());
    inputRef.current?.focus();
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!showCommandMenu || filteredPrompts.length === 0) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setShowCommandMenu(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedPromptIndex((i) =>
        Math.min(i + 1, filteredPrompts.length - 1)
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedPromptIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Enter' && filteredPrompts[selectedPromptIndex]) {
      e.preventDefault();
      handleSelectPrompt(filteredPrompts[selectedPromptIndex]);
    }
  }


  async function processTool(
    toolName: string,
    toolInput: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<string> {
    signal.throwIfAborted();

    switch (toolName) {
    case GptFunctionName.Horoscope:
      return await getHoroscope({
        name: 'name' in toolInput ? String(toolInput.name) : '',
        sign: 'sign' in toolInput ? String(toolInput.sign) : '',
        sex: 'sex' in toolInput ? String(toolInput.sex) : undefined,
      });
    default:
      break;
    }

    if (isAgentTool(toolName)) {
      try {
        return await executeAgentTool(toolName, toolInput, {
          mcpAuthToken:
            isValidated && mcpKey ? mcpKey : undefined,
          signal,
        });
      } catch (err: unknown) {
        signal.throwIfAborted();
        const message = err instanceof Error ? err.message : 'unknown';
        return JSON.stringify({
          error: `Agent tool failed. ${message}`,
        });
      }
    }

    try {
      const response = await callTool(toolName, toolInput, signal);
      if (!response) {
        throw new Error('Empty response');
      }

      if (typeof response === 'string') {
        return response;
      }

      return toolResultPayload(response);
    } catch (err) {
      signal.throwIfAborted();
      return JSON.stringify({
        error: `Tool execution failed. ${err instanceof Error ? err.message : 'unknown'}`,
      });
    }
  }

  function handleSendMessage() {
    const content = useChatStore.getState().draft;
    if (!content.trim()) return;
    void runTurn({
      id: 'user-' + crypto.getRandomValues(new Uint32Array(4)).join('-'),
      role: 'user',
      content,
      timestamp: new Date(),
    });
  }

  function handleStop() {
    const turn = activeTurn.current;
    if (!turn) return;
    activeTurn.current = null;
    turn.controller.abort();
    useChatStore.getState().finishTurn(turn.id, 'stopped');
    inputRef.current?.focus();
  }

  async function runTurn(userMessage: Message, retry = false) {
    if (!ready || !canAsk || activeTurn.current) return;

    const controller = new AbortController();
    const { signal } = controller;
    const { id } = userMessage;
    const chat = useChatStore.getState();
    activeTurn.current = { id, controller };

    function interruptOnPageExit() {
      if (activeTurn.current?.controller !== controller) return;
      activeTurn.current = null;
      chat.finishTurn(id, 'interrupted');
      controller.abort();
    }

    window.addEventListener('beforeunload', interruptOnPageExit);
    window.addEventListener('pagehide', interruptOnPageExit);
    chat.startTurn(userMessage, retry);
    setShowCommandMenu(false);
    setPromptError(null);

    const turnUsage = new TurnUsageAccumulator();
    const planId = 'plan-' + id;
    let previewForNotify = '';
    let hadError = false;

    function updatePlan(update: (plan: QueryPlanData) => QueryPlanData) {
      flushSync(() => chat.updateMessages((current) => current.map((message) =>
        message.id === planId && message.planData
          ? { ...message, planData: update(message.planData) }
          : message
      )));
    }

    try {
      const current = useChatStore.getState().messages;
      const earlier = current.slice(0, current.findIndex((message) => message.id === id));
      const today = new Intl.DateTimeFormat('sv-SE').format(new Date());
      const conversation: ChatCompletionMessageParam[] = [
        {
          role: 'system',
          content: buildSystemPrompt({ userContext: domainContext, locale, serverInstructions: mcpInstructions })
            + '\nToday in the user’s calendar: ' + today
            + '. For an undated current balance use the returned dataCutoff if present, otherwise today. A previous month end is a different request.'
            + calendarComparisonHint(userMessage.content, today),
        },
        ...earlier.filter((message) => !message.isUiMessage && !message.turnStatus)
          .map(({ role, content }) => ({ role, content })),
        { role: 'user', content: userMessage.content },
      ];
      const finalSql = new FinalSqlResult();
      const journalSummaries = new Set<string>();
      const reportAmounts = new Set<string>();
      const balanceScopes = new BalanceScopeSummary();
      const toolsForTurn = selectMcpToolsForQuestion(userMessage.content, mcpTools);
      const intent = financialComparisonIntent(userMessage.content, today);
      const comparison = intent ? new FinancialComparison(intent, locale) : undefined;

      const reportSelection = new SavedReportSelection(userMessage.content);
      const reportAttempts = new Map<string, string>();
      const requiredReports = reportRequirements(userMessage.content).filter(rule => toolsForTurn.some(tool =>
        tool.function.name === rule.name && (!rule.option || Object.hasOwn(tool.function.parameters?.properties ?? {}, rule.option))));
      const requestedReports = new Set<string>();
      let workerUnavailable = false;
      const reportsShown: string[] = [];
      const receipts = new Set<string>();
      const coverageDate = !earlier.length && !domainContext?.trim() &&
        requiredReports.some(r => r.value === 'current_bank_suppliers_taxes') ? simpleCoverageDate(userMessage.content) : undefined;
      let completedReport: string | undefined;
      const wantsRankedJournal = /крупн|наибольш|лидир|топ|largest|leading|top\b/iu.test(userMessage.content);
      let toolFailed = false;

      async function fetchChoice(requestId: string, attempt: 1 | 2, finalOnly: boolean, requiredTool?: string) {
        const messages = [...conversation];
        if (comparison) messages.push({ role: 'system', content: comparison.instruction });
        for (const rule of requiredReports) messages.push({ role: 'system', content: rule.instruction });
        if (receipts.size) messages.push({ role: 'system', content: 'The client will insert the following verified report facts at [[report_facts]]. Put that marker on its own line. Do not repeat amounts in it. Add only other requested analysis.\n' + [...receipts].join('\n') });
        const scopes = balanceScopes.render(locale);
        if (scopes) messages.push({ role: 'system', content: 'Keep each amount tied to the exact balance scope below. The client will show this reconciliation alongside your conclusions.\n' + scopes });
        if (finalSql.hasRows()) messages.push({ role: 'system', content: SQL_RESULT_EXPLANATION });
        if (reportsShown.length) messages.push({ role: 'system', content: 'The full saved report is already displayed, with its title and all returned rows. Do not present a sample as a second report. Describe the actual report and row count.' });
        if (journalSummaries.size) messages.push({ role: 'system', content: JOURNAL_TOTALS_INSTRUCTION });
        const request: ChatCompletionCreateParamsBase = {
          ...GPT_MODEL_GENERAL,
          tools: finalOnly ? undefined : [...GptFunctions, ...toolsForTurn.filter(tool => !(workerUnavailable && tool.function.name === 'run_report_config'))],
          ...(requiredTool ? { tool_choice: { type: 'function' as const, function: { name: requiredTool } } } : {}),
          messages,
        };
        const response = await fetch('/api/openai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Nexus-Request-Id': requestId,
            'X-Nexus-Attempt': String(attempt),
            ...(mcpAuthRequired && mcpKeyVerified ? { Authorization: 'Bearer ' + mcpKey } : {}),
          },
          body: JSON.stringify(request),
          signal,
        });
        if (!response.ok) {
          if (response.status === 401 && response.headers.get('x-mcp-login-required') === '1') {
            window.location.reload();
          }
          if (response.status === 401 || response.status === 403) throw new ChatRequestError('chat.requestAuth');
          if ([408, 500, 502, 503, 504].includes(response.status)) throw new ChatRequestError('chat.modelUnavailable');
          if (response.status === 429) throw new ChatRequestError('chat.requestRateLimit');
          throw new ChatRequestError('chat.requestFailed');
        }

        const data = await response.json() as ChatCompletion;
        signal.throwIfAborted();
        turnUsage.recordApiUsage(data.usage, GPT_MODEL_GENERAL.model);
        const choice = data.choices?.[0];
        if (!usableModelChoice(choice)) throw new ChatRequestError('chat.modelUnavailable');
        return choice;
      }

      async function requestChoice(finalOnly = false, requiredTool?: string) {
        const requestId = crypto.randomUUID?.() ?? '';
        try {
          return await fetchChoice(requestId, 1, finalOnly, requiredTool);
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof TypeError || error instanceof SyntaxError ||
              (error instanceof ChatRequestError && error.translationKey === 'chat.modelUnavailable'))) throw error;
          // Repeat only this model request. Completed accounting calls remain in the conversation.
          return fetchChoice(requestId, 2, finalOnly, requiredTool);
        }
      }

      async function chooseNext(finalOnly = false) {
        const choice = await requestChoice(finalOnly);
        const missing = requiredReports.find(rule => !requestedReports.has(rule.name));
        if (choice.finish_reason === 'stop' && comparison && !requestedReports.has(comparison.tool) &&
            toolsForTurn.some(tool => tool.function.name === comparison.tool)) {
          requestedReports.add(comparison.tool);
          return requestChoice(false, comparison.tool);
        }
        if (choice.finish_reason !== 'stop' || !missing) return choice;
        requestedReports.add(missing.name);
        return requestChoice(false, missing.name);
      }

      let choice: ChatCompletion.Choice = coverageDate ? {
        index: 0, logprobs: null, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, refusal: null,
          tool_calls: [{ type: 'function', id: crypto.randomUUID(), function: { name: 'compare_cash_coverage',
            arguments: JSON.stringify({ preset: 'current_bank_suppliers_taxes', dateEnd: coverageDate }) } }] },
      } : await chooseNext();
      while (choice.finish_reason === 'tool_calls' && choice.message.tool_calls?.length) {
        const proposed = choice.message.tool_calls.filter((call) => call.type === 'function');
        const calls = comparison?.bindCalls(proposed) ?? proposed;
        if (calls.length === 0) break;

        conversation.push({
          role: 'assistant',
          content: choice.message.content || t('chat.callingTools'),
          tool_calls: calls,
        });

        let duplicateCalls = 0;
        for (const call of calls) {
          signal.throwIfAborted();
          const name = call.function.name;
          const time = new Date();
          const toolMessage: Message = {
            id: 'tool-' + id + '-' + call.id,
            role: 'assistant',
            content: '',
            timestamp: time,
            toolName: name,
            toolTitle: toolsList.find((tool) => tool.name === name)?.title,
            isUiMessage: true,
          };

          let result: string;
          const entries: Message[] = [];
          try {
            updatePlan((plan) => markPlanStepRunning(plan, name));
            const input = JSON.parse(call.function.arguments) as Record<string, unknown>;
            const requirement = requiredReports.find(rule => rule.name === name);
            if (requirement?.documentCauses) input.includeDocumentEvidence = true;
            if (requirement?.option === 'includeAnnualClosing') {
              input.includeAnnualClosing = true;
              input.includeRelatedAccounts = true;
            }
            toolMessage.toolInput = input;
            const sqlPresentation = name === AgentToolName.PresentQueryResult
              ? finalSql.present(input) ?? (reportsShown.length && !input.sql ? {
                presented: true, reports: reportsShown, message: 'The full saved report is already displayed.',
              } : undefined)
              : undefined;
            if (name === 'run_report_config') {
              const key = JSON.stringify([input.configId, input.companyKey, input.dateBegin, input.dateEnd, input.limit]);
              if (reportAttempts.has(key)) {
                duplicateCalls++;
                result = reportAttempts.get(key)!;
                conversation.push({ role: 'tool', tool_call_id: call.id, content: projectToolResultForModel(name, result) });
                continue;
              }
              const mismatch = reportSelection.validate(input.configId);
              if (mismatch) {
                if (reportsShown.length) duplicateCalls++;
                conversation.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(mismatch) });
                continue;
              }
              result = workerUnavailable ? JSON.stringify({ error: 'Worker unavailable for this turn' })
                : await processTool(name, { ...input, requestId: crypto.randomUUID?.() }, signal);
              reportAttempts.set(key, result);
              const report = JSON.parse(result);
              workerUnavailable ||= ['WORKER_TIMEOUT','WORKER_QUEUE_TIMEOUT','WORKER_UNAVAILABLE'].includes(report?.code);
              if (!report.error && Array.isArray(report.rows)) {
                reportsShown.push(t('chat.savedReportReceipt', { name: report.configName, id: report.configId, kind: report.reportKind, source: report.source,
                  begin: report.dateBegin, end: report.dateEnd, count: report.rows.length }));
              }
            } else {
              result = sqlPresentation ? JSON.stringify(sqlPresentation) : await processTool(name, input, signal);
            }
            if (name === 'list_report_configs') reportSelection.recordList(JSON.parse(result));
            balanceScopes.capture(name, result);
            comparison?.capture(name, result);
            if ((name === 'get_trial_balance' && /осв|оборотно.сальдов|trial balance/iu.test(userMessage.content)) ||
                name === 'get_account_turnovers' || name === 'compare_cash_coverage' || name === 'get_account_analysis') {
              const receipt = reportReceipt(name, result, locale);
              if (receipt) {
                receipts.add(receipt);
                if (coverageDate && name === 'compare_cash_coverage') completedReport = receipt;
              }
            }
            if (requirement?.documentCauses) {
              const summary = documentCostSummary(result, locale);
              if (summary) {
                receipts.add(summary);
                // This report answers cost ranking, documented quantities, unit values and the first check per article.
                // Preserve additional requests for supplier breakdowns, forecasts, visualizations or other reports.
                if (requiredReports.length === 1 && /по каждой стать|по каждому пункту|for each (?:article|category)/iu.test(userMessage.content) &&
                    !/поставщик|прогноз|график|диаграмм|по цехам|по подразделени|помесячно|план экономии|forecast|chart|by department/iu.test(userMessage.content))
                  completedReport = summary;
              }
            }
            if (comparison?.tool === name) requestedReports.add(name);
            signal.throwIfAborted();
            turnUsage.recordToolCall(name);

            if (/^(?:get_(?:balance|analytics_balance|journal_order|account_analysis|account_turnovers|trial_balance)|summarize_balances|compare_cash_coverage)$/.test(name)) collectReportAmounts(result, reportAmounts);
            const plan = parseQueryPlanFromToolResult(name, result);
            const table = sqlPresentation ? null : parseTableFromToolResult(name, result);
            if (name === 'get_journal_order') {
              const summaryText = journalPeriodSummary(result, locale);
              if (summaryText) journalSummaries.add(summaryText);
            }
            if (plan) {
              chat.updateMessages((messages) => messages.filter((message) => message.id !== planId));
              entries.push({ id: planId, role: 'assistant', content: '', timestamp: time, planData: plan, isUiMessage: true });
            }
            for (const { suffix, data } of accountingReportViews(name, result, table, wantsRankedJournal)) {
              entries.push({
                id: 'table-' + id + '-' + call.id + suffix,
                role: 'assistant',
                content: '',
                timestamp: time,
                tableData: data,
                isUiMessage: true,
              });
            }
            const failed = result.startsWith('{') && Boolean(JSON.parse(result)?.error);
            if (!failed && requirement && (!requirement.option || (requirement.value === undefined
              ? input[requirement.option] != null : input[requirement.option] === requirement.value))) requestedReports.add(name);
            toolFailed ||= failed;
            if (!failed && !plan && (name !== AgentToolName.PresentQueryResult || table || (sqlPresentation && !sqlPresentation.error))) {
              updatePlan((currentPlan) => markPlanStepCompleted(currentPlan, name));
            }
          } catch (error) {
            signal.throwIfAborted();
            toolFailed = true;
            result = JSON.stringify({ error: error instanceof Error ? error.message : 'Tool execution failed' });
            toolMessage.toolInput ??= { _raw: call.function.arguments };
          }

          const modelResult = projectToolResultForModel(name, result);
          if (shouldShowToolCallPanel(name)) {
            toolMessage.toolResult = sanitizeToolResultForUi(name, result);
            toolMessage.toolTokenCounts = await estimateToolTokens(call.function.arguments, modelResult)
              .catch(() => undefined);
            signal.throwIfAborted();
            entries.unshift(toolMessage);
          }
          chat.appendTurnMessages(id, entries);
          if (isSqlQueryTool(name)) finalSql.capture(toolMessage.toolInput ?? {}, result);
          conversation.push({
            role: 'tool',
            tool_call_id: call.id,
            content: modelResult,
          });
        }
        if (comparison?.result || completedReport) break;
        try {
          choice = await chooseNext(duplicateCalls === calls.length);
        } catch (error) {
          signal.throwIfAborted();
          if ((!reportsShown.length && !receipts.size) || (error instanceof ChatRequestError && error.translationKey === 'chat.requestAuth')) throw error;
          choice = { ...choice, finish_reason: 'stop', message: { ...choice.message, content: '', tool_calls: undefined } };
        }
      }

      signal.throwIfAborted();
      if (!toolFailed) updatePlan(markAllPlanStepsCompleted);
      const sqlTable = finalSql.table(t('table.queryResult'));
      if (sqlTable) {
        chat.appendTurnMessages(id, [{
          id: 'table-sql-' + id,
          role: 'assistant',
          content: '',
          timestamp: new Date(),
          tableData: sqlTable,
          isUiMessage: true,
        }]);
      }
      let content = comparison?.result ?? choice.message.content ?? '';
      if (!comparison?.result && journalSummaries.size && !content.includes(JOURNAL_TOTALS_MARKER)) {
        conversation.push({ role: 'assistant', content }, {
          role: 'system', content: 'Revise the final answer using the required journal totals block. Preserve other requested findings.',
        });
        try {
          const revised = (await requestChoice(true)).message.content;
          if (revised?.includes(JOURNAL_TOTALS_MARKER)) content = revised;
        } catch {
          signal.throwIfAborted(); // The completed report can still be displayed if rewriting fails.
        }
      }
      const receiptBlock = [...receipts].join('\n\n');
      const hasReceiptMarker = content.includes('[[report_facts]]');
      content = content.replace('[[report_facts]]', () => receiptBlock).replaceAll('[[report_facts]]', '');
      const finalContent = [completedReport ?? comparison?.result ?? renderJournalTotals(content, journalSummaries, reportAmounts), balanceScopes.render(locale),
        ...[...receipts].filter(receipt => !completedReport && !hasReceiptMarker && !content.includes(receipt)),
        ...reportsShown.filter(receipt => !content.includes(receipt))]
        .filter(Boolean).join('\n\n') || t('chat.noResponse');
      chat.appendTurnMessages(id, [{
        id: 'assistant-' + id,
        role: 'assistant',
        content: finalContent,
        timestamp: new Date(),
        usageMeta: turnUsage.build(GPT_MODEL_GENERAL.model),
      }]);
      chat.finishTurn(id);
      previewForNotify = finalContent;
    } catch (error) {
      if (signal.aborted) return;
      const errorKey = error instanceof ChatRequestError ? error.translationKey : 'chat.requestFailed';
      chat.finishTurn(id, 'error', errorKey);
      previewForNotify = t(errorKey);
      hadError = true;
    } finally {
      window.removeEventListener('beforeunload', interruptOnPageExit);
      window.removeEventListener('pagehide', interruptOnPageExit);
      if (activeTurn.current?.controller === controller) {
        activeTurn.current = null;
        notifyTurnCompleteIfBackground({ preview: previewForNotify, isError: hadError, enabled: completionNotificationsEnabled, t });
      }
    }
  }

  const showSetup = ready && (accessCheckFailed || (access !== null && (!canAsk || Boolean(mcpError))));

  const welcome = ready && messages.length === 0;
  const setupNotice = showSetup && (
    <section aria-label={t('chat.setupTitle')} className="rounded-xl border border-blue-500/30 bg-blue-950/45 p-4 text-sm">
      <h2 className="mb-2 font-semibold text-blue-100">{t('chat.setupTitle')}</h2>
      <ul className="mb-3 space-y-1 text-gray-200">
        {accessCheckFailed && <li>{t('chat.connectionCheckFailed')}</li>}
        {access && !access.openAiConfigured && <li>{t('chat.modelUnavailable')}</li>}
        {access && <li>{t(isConnected ? 'chat.mcpReady' : mcpKeyMissing ? 'chat.mcpMissing' : isConnecting || !mcpError ? 'chat.mcpConnecting' : 'chat.mcpUnavailable')}</li>}
      </ul>
      {mcpKeyMissing && (
        <Link href="/settings" className="inline-flex min-h-9 items-center rounded-lg border border-blue-400/50 px-3 font-semibold text-blue-200 hover:bg-blue-500/20">
          {t('chat.openSettings')}
        </Link>
      )}
    </section>
  );

  return (
    <div className="flex h-full w-full min-w-0 overflow-hidden">
      <h1 className="sr-only">{t('navigation.chat')}</h1>
      <PromptArgsModal
        isOpen={active && showArgsModal}
        onClose={() => setShowArgsModal(false)}
        onSubmit={handleArgsSubmit}
        arguments={
          selectedPrompt ? getUserPromptArguments(selectedPrompt) : []
        }
        promptName={selectedPrompt?.name || ''}
      />

      {active && toolsOpen && <ToolsPanel tools={toolsList} onClose={() => setToolsOpen(false)} />}

      <div className={'chat-main relative flex h-full min-w-0 flex-1 flex-col ' + (welcome ? 'is-welcome' : '')}>
        {domainContext.trim() && (
          <p className="mx-auto w-full max-w-4xl shrink-0 px-3 py-2 text-xs text-gray-400 sm:px-6">
            {t('chat.userContextActive')}
          </p>
        )}

        <PinnedTableDock />

        <MessageList
          active={active}
          ready={ready}
          messages={messages}
          pendingMessage={pendingMessage}
          onRetry={canAsk ? (message) => void runTurn(message, true) : undefined}
          onSuggestFollowUp={handleSuggestFollowUp}
        >
          {!welcome && setupNotice}
          {!welcome && storageFailed && (
            <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-950/60 px-3 py-2 text-sm text-amber-100">
              {t('chat.storageWarning')}
            </p>
          )}
        </MessageList>

        <div
          className={`composer-dock relative mx-auto w-full ${CHAT_CONTENT_MAX_WIDTH} min-w-0 shrink-0 px-3 sm:px-6`}
        >
          {welcome && <>
            <section className="welcome-hero">
              <div><h2>{t('workspace.welcome')}</h2>{!showSetup && <p>{t('workspace.intro')}</p>}</div>
              <AnalysisGraphic />
            </section>
            {setupNotice}
            {storageFailed && <p role="status" className="text-sm text-amber-200">{t('chat.storageWarning')}</p>}
          </>}
          <div className="relative">
            {showCommandMenu && filteredPrompts.length > 0 && (
              <div
                role="listbox"
                id="prompt-commands"
                aria-label={t('workspace.commands')}
                className="absolute bottom-full left-0 right-0 mb-2 max-h-[min(24rem,45dvh)] overflow-auto rounded-lg border border-gray-700 bg-gray-800 shadow-xl z-50 p-1"
              >
                {filteredPrompts.map((prompt, index) => (
                  <button
                    key={prompt.name}
                    ref={index === selectedPromptIndex ? selectedOptionRef : undefined}
                    role="option"
                    id={'prompt-option-' + index}
                    aria-selected={index === selectedPromptIndex}
                    type="button"
                    className={`w-full text-left rounded-md px-4 py-2.5 flex flex-col gap-0.5 transition-colors ${
                      index === selectedPromptIndex
                        ? 'bg-gray-700 text-white'
                        : 'hover:bg-gray-700/80'
                    }`}
                    onClick={() => handleSelectPrompt(prompt)}
                  >
                    <span className="font-medium text-white text-sm">
                      /{prompt.name}
                    </span>
                    {prompt.description && (
                      <span className="text-xs text-gray-400">
                        {prompt.description}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {promptError && <p role="alert" className="pt-2 text-sm text-red-300">{t(promptError)}</p>}
            <InputArea
              inputRef={inputRef}
              input={input}
              onChange={handleInputChange}
              onKeyDown={handleInputKeyDown}
              loading={loading}
              disabled={!ready || !canAsk}
              onSendMessage={handleSendMessage}
              onClearMessage={() => { setInput(''); setShowCommandMenu(false); inputRef.current?.focus(); }}
              onOpenTools={() => setToolsOpen(true)}
              commandIndex={showCommandMenu && filteredPrompts.length ? selectedPromptIndex : undefined}
              onStop={handleStop}
            />
          </div>
          {welcome && canAsk && <div className="welcome-prompts" hidden={Boolean(input)}>
            {['balances', 'activity', 'documents'].map((key) => (
              <button type="button" key={key} onClick={() => handleSuggestFollowUp(t('workspace.' + key + 'Prompt'))}>
                {t('workspace.' + key)}<ArrowUpRight size={15} aria-hidden />
              </button>
            ))}
          </div>}
        </div>
      </div>
    </div>
  );
}
