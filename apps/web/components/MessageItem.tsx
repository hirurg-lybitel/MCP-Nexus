'use client';

import { TODO_MESSAGE_ID } from "@/constants";
import type { ExecutionStep, Message, TableDisplayData } from "@/types";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import DataTableView from "./DataTableView";
import ScalarResultView from "./ScalarResultView";
import { detectResultViewMode } from "@/lib/chat/table-result-shape";
import QueryPlanView from "./QueryPlanView";
import ToolCallPanel from "./ToolCallPanel";
import ToolCallMetrics from "./tools/ToolCallMetrics";
import { chatMarkdownComponents } from "@/lib/chat/markdown-components";
import { stripMarkdownTables } from "@/lib/chat/strip-markdown-tables";
import TurnUsageFooter from "./TurnUsageFooter";
import { useLocaleStore } from "@/stores/useLocaleStore";
import { localeToBcp47 } from "@/lib/i18n/types";
import { useTranslations } from "@/lib/i18n/use-translations";
import { useDeveloperModeStore } from "@/stores/useDeveloperModeStore";
import Button from './basic/Button';


interface MessageItemProps {
  message: Message;
  /** Hide GFM tables when data was already shown via present_query_result. */
  presentedTables?: TableDisplayData[];
  onSuggestFollowUp?: (text: string) => void;
  onRetry?: () => void;
  retryDisabled: boolean;
}

function readLegacyPlanSteps(content: string): ExecutionStep[] {
  try {
    const steps: unknown = JSON.parse(content)?.steps;
    if (!Array.isArray(steps)) {
      return [];
    }

    return steps.flatMap<ExecutionStep>((step, index) => {
      const { id, label, status }: Partial<ExecutionStep> = step ?? {};
      if (typeof label !== 'string') {
        return [];
      }

      return [{
        id: typeof id === 'string' ? id : String(index),
        label,
        status: status === 'completed' || status === 'running' || status === 'error'
          ? status
          : 'pending',
      }];
    });
  } catch {
    return [];
  }
}

export default function MessageItem({
  message,
  presentedTables = [],
  onSuggestFollowUp,
  onRetry,
  retryDisabled,
}: MessageItemProps) {
  const isUser = message.role === "user";
  const locale = useLocaleStore((s) => s.locale);
  const { t } = useTranslations();
  const developerMode = useDeveloperModeStore((s) => s.developerMode);
  const statusKey = {
    pending: '',
    stopped: 'chat.requestStopped',
    interrupted: 'chat.requestInterrupted',
    error: message.turnErrorKey ?? 'chat.requestFailed',
  }[message.turnStatus ?? 'pending'];

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString(localeToBcp47(locale), {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const isToolPanel = Boolean(message.toolName);
  const isLegacyPlan = message.id === TODO_MESSAGE_ID;
  const markdownContent =
    presentedTables.length && message.content.trim()
      ? stripMarkdownTables(message.content, locale, presentedTables)
      : message.content;
  const hasBody =
    Boolean(message.tableData) ||
    Boolean(message.planData) ||
    isLegacyPlan ||
    message.content.trim().length > 0 ||
    isToolPanel;

  return (
    <div
      data-message-id={message.id}
      className={`flex gap-2 sm:gap-3 min-w-0 w-full ${
        isUser ? "justify-end" : "justify-start"
      }`}
    >
      {!isUser && !message.tableData && (
        <div className="assistant-mark" role="img" aria-label={t('message.ai')} />
      )}

      <div
        className={`min-w-0 break-words ${message.tableData || message.planData || isLegacyPlan || isToolPanel ? "max-w-full flex-1" : "max-w-2xl"} ${
          isUser
            ? "user-bubble rounded-2xl rounded-br-md border border-slate-600/50 bg-slate-800 px-4 py-2.5 text-slate-100"
            : message.tableData
              ? "chat-surface rounded-2xl p-4 text-slate-100 sm:p-6"
              : "py-1 text-slate-200"
        }`}
      >
        {isToolPanel && developerMode && <ToolCallMetrics message={message} />}
        {isToolPanel ? (
          <ToolCallPanel
            toolName={message.toolName!}
            toolTitle={message.toolTitle}
            toolInput={message.toolInput}
            toolResult={message.toolResult}
            developerMode={developerMode}
            onSuggestFollowUp={onSuggestFollowUp}
          />
        ) : message.planData ? (
          <QueryPlanView steps={message.planData.discoverySteps.map((step) => ({
            label: step.description,
            tool: step.tool,
            status: step.status,
          }))} />
        ) : message.tableData ? (
          detectResultViewMode(message.tableData) === 'scalar' ? (
            <ScalarResultView data={message.tableData} />
          ) : (
            <DataTableView data={message.tableData} messageId={message.id} />
          )
        ) : isLegacyPlan ? (
          <QueryPlanView steps={readLegacyPlanSteps(message.content)} />
        ) : hasBody ? (
          <div className="prose prose-invert prose-sm max-w-none">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={chatMarkdownComponents}
            >
              {markdownContent}
            </ReactMarkdown>
          </div>
        ) : null}

        {statusKey && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-gray-950/85 px-3 py-2 text-sm text-gray-100">
            <p role={message.turnStatus === 'error' ? 'alert' : 'status'}>{t(statusKey)}</p>
            {onRetry && (
              <Button type="button" variant="secondary" size="sm" onClick={onRetry} disabled={retryDisabled}>
                {t('chat.retry')}
              </Button>
            )}
          </div>
        )}

        {!isToolPanel && (
          <>
            {message.usageMeta && !isUser && (
              <TurnUsageFooter meta={message.usageMeta} />
            )}
            <time className="mt-2 block text-xs tabular-nums text-slate-400" dateTime={message.timestamp.toISOString()}>
              {formatTime(message.timestamp)}
            </time>
          </>
        )}
      </div>

      {isUser && <span className="sr-only">{t('message.you')}</span>}
    </div>
  );
}
