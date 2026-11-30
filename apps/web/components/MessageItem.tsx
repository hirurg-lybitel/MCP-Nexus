'use client';

import { TODO_MESSAGE_ID } from "@/constants";
import { ExecutionStep, Message } from "@/types";
import { ListTodo, Loader, Square, SquareCheckBig } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import DataTableView from "./DataTableView";
import ScalarResultView from "./ScalarResultView";
import { detectResultViewMode } from "@/lib/chat/table-result-shape";
import QueryPlanView from "./QueryPlanView";
import ToolCallPanel from "./ToolCallPanel";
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
  stripMarkdownTables?: boolean;
  onSuggestFollowUp?: (text: string) => void;
  onRetry?: () => void;
  retryDisabled: boolean;
}

export default function MessageItem({
  message,
  stripMarkdownTables: stripTables = false,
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
  const markdownContent =
    stripTables && message.content.trim()
      ? stripMarkdownTables(message.content, locale)
      : message.content;
  const hasBody =
    Boolean(message.tableData) ||
    Boolean(message.planData) ||
    message.id === TODO_MESSAGE_ID ||
    message.content.trim().length > 0 ||
    isToolPanel;

  return (
    <div
      data-message-id={message.id}
      className={`flex gap-2 sm:gap-3 min-w-0 w-full ${
        isUser ? "justify-end" : "justify-start"
      }`}
    >
      {!isUser && (
        <div className="size-7 sm:size-8 rounded-full bg-blue-600 flex items-center justify-center shrink-0">
          <span className="text-white text-sm font-semibold">{t('message.ai')}</span>
        </div>
      )}

      <div
        className={`rounded-lg px-3 sm:px-4 min-w-0 break-words ${
          hasBody ? "py-3" : "py-2"
        } ${message.tableData || message.planData || isToolPanel ? "max-w-full flex-1" : "max-w-2xl"} ${
          isUser
            ? "bg-blue-600 text-white rounded-br-none"
            : "bg-gray-800 text-gray-100 rounded-bl-none"
        }`}
      >
        {isToolPanel ? (
          <ToolCallPanel
            toolName={message.toolName!}
            toolInput={message.toolInput}
            toolResult={message.toolResult}
            developerMode={developerMode}
            onSuggestFollowUp={onSuggestFollowUp}
          />
        ) : message.planData ? (
          <QueryPlanView data={message.planData} />
        ) : message.tableData ? (
          detectResultViewMode(message.tableData) === 'scalar' ? (
            <ScalarResultView data={message.tableData} />
          ) : (
            <DataTableView data={message.tableData} messageId={message.id} />
          )
        ) : message.id === TODO_MESSAGE_ID
          ? ((() => {
            let steps: ExecutionStep[] | undefined;
            try {
              steps = JSON.parse(message.content)?.steps;
            } catch (err) {
              console.error(`Failed to parse message content: ${err}`);
            }

            return (
              <div className="rounded-lg my-2 space-y-2">
                <div className="flex items-center gap-2">
                  <ListTodo className="w-4 h-4 text-yellow-400" />
                  <h4 className="text-sm font-medium text-yellow-400">{t('plan.todo')}</h4>
                  <span className="text-xs opacity-60">{steps?.length}</span>
                </div>
                {steps?.map((step: ExecutionStep) => (
                  <div key={step.id} className="flex items-center gap-2 text-sm">
                    {step.status === 'running' && <Loader className="w-4 h-4 animate-spin" />}
                    {step.status === 'completed' && <SquareCheckBig className="w-4 h-4" />}
                    {step.status === 'pending' && <Square className="w-4 h-4" />}
                    <span className={step.status === 'completed' ? 'line-through text-slate-400' : ''}>
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            );
          })()
            
          )
          : hasBody ? (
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
            <time className="text-xs text-white/85 mt-2 block" dateTime={message.timestamp.toISOString()}>
              {formatTime(message.timestamp)}
            </time>
          </>
        )}
      </div>

      {isUser && (
        <div className="hidden size-8 rounded-full bg-gray-700 sm:flex items-center justify-center shrink-0">
          <span className="text-white text-sm font-semibold">{t('message.you')}</span>
        </div>
      )}
    </div>
  );
}
