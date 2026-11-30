'use client';

import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { toolPresentation } from '@/lib/chat/tool-presentation';
import { isFirebirdTool } from '@/lib/chat/firebird-tools';
import { useTranslations } from '@/lib/i18n/use-translations';
import ExecuteSqlToolPanel from './tools/ExecuteSqlToolPanel';
import SearchTablesToolPanel from './tools/SearchTablesToolPanel';
import DescribeTableToolPanel from './tools/DescribeTableToolPanel';
import ListTablesToolPanel from './tools/ListTablesToolPanel';

function prettifyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function hasToolError(toolResult?: string): boolean {
  if (!toolResult?.trim()) {
    return false;
  }
  try {
    const data = JSON.parse(toolResult) as unknown;
    return (
      data !== null &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      typeof (data as Record<string, unknown>).error === 'string'
    );
  } catch {
    return false;
  }
}

interface ToolCallPanelProps {
  toolName: string;
  toolTitle?: string;
  toolInput?: Record<string, unknown>;
  toolResult?: string;
  developerMode?: boolean;
  onSuggestFollowUp?: (text: string) => void;
}

function GenericToolCallPanel({
  toolName,
  toolTitle,
  toolInput,
  toolResult,
}: ToolCallPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const { t } = useTranslations();
  const { Icon, label } = toolPresentation(toolName, t, toolTitle);
  const hasDetails =
    (toolInput && Object.keys(toolInput).length > 0) ||
    Boolean(toolResult?.trim());

  return (
    <div className="min-w-0 w-full">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={`flex w-full items-center gap-2 text-left ${
          hasDetails ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
        }`}
        aria-expanded={hasDetails ? expanded : undefined}
      >
        <Icon className="size-4 shrink-0 text-slate-400" aria-hidden />
        <span className="flex-1 min-w-0 truncate text-sm font-medium text-slate-200">
          {t('tools.using', { tool: label })}
        </span>
        {hasDetails && (
          <ChevronDown
            className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>

      {hasDetails && expanded && (
        <div className="mt-2 space-y-2 rounded-md border border-gray-600/80 bg-gray-900/70 p-2.5 text-xs min-w-0">
          {toolInput && Object.keys(toolInput).length > 0 && (
            <div className="space-y-1 min-w-0">
              <span className="text-gray-400 font-medium uppercase tracking-wide text-[10px]">
                {t('tools.input')}
              </span>
              <pre className="overflow-x-auto max-h-48 rounded bg-gray-950/80 p-2 text-gray-200 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
                {prettifyJson(JSON.stringify(toolInput))}
              </pre>
            </div>
          )}
          {toolResult?.trim() && (
            <div className="space-y-1 min-w-0">
              <span className="text-gray-400 font-medium uppercase tracking-wide text-[10px]">
                {t('tools.result')}
              </span>
              <pre className="overflow-x-auto max-h-64 rounded bg-gray-950/80 p-2 text-gray-200 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
                {prettifyJson(toolResult)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ToolCallPanel({
  toolName,
  toolTitle,
  toolInput,
  toolResult,
  developerMode = false,
  onSuggestFollowUp,
}: ToolCallPanelProps) {
  const defaultExpanded = useMemo(
    // () => hasToolError(toolResult), // TODO: Uncomment this when we have a way to handle tool errors
    () => false,
    [toolResult]
  );

  const panelProps = {
    toolInput,
    toolResult,
    defaultExpanded,
    developerMode,
    onSuggestFollowUp,
  };

  if (isFirebirdTool(toolName)) {
    switch (toolName) {
    case 'run_sql':
    case 'execute_sql':
      return <ExecuteSqlToolPanel toolName={toolName} {...panelProps} />;
    case 'search_tables':
      return <SearchTablesToolPanel {...panelProps} />;
    case 'describe_table':
      return <DescribeTableToolPanel {...panelProps} />;
    case 'list_tables':
      return <ListTablesToolPanel {...panelProps} />;
    default:
      break;
    }
  }

  return (
    <GenericToolCallPanel
      toolName={toolName}
      toolTitle={toolTitle}
      toolInput={toolInput}
      toolResult={toolResult}
      developerMode={developerMode}
    />
  );
}
