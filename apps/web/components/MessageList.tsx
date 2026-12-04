'use client';

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import MessageItem from './MessageItem';
import ThinkingIndicator from './ThinkingIndicator';
import { CHAT_CONTENT_MAX_WIDTH } from '@/constants';
import type { Message } from '@/types';
import { shouldStripTablesAfterPresentation } from '@/lib/chat/strip-markdown-tables';
import { isToolCallPanelMessage, isToolPanelVisible } from '@/lib/chat/tool-ui';
import { useDeveloperModeStore } from '@/stores/useDeveloperModeStore';
import { useTranslations } from '@/lib/i18n/use-translations';

interface MessageListProps {
  active: boolean;
  ready: boolean;
  messages: Message[];
  pendingMessage?: Message;
  children?: ReactNode;
  onRetry?: (message: Message) => void;
  onSuggestFollowUp?: (text: string) => void;
}

export default function MessageList({
  active, ready, messages, pendingMessage, children, onRetry, onSuggestFollowUp,
}: MessageListProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const lastMessageId = useRef<string | null | undefined>(undefined);
  const latestId = messages.at(-1)?.id;
  const followsBottom = useRef(true);
  const [unread, setUnread] = useState(false);
  const developerMode = useDeveloperModeStore((state) => state.developerMode);
  const { t } = useTranslations();

  const visibleMessages = useMemo(() => messages.filter((message) =>
    !isToolCallPanelMessage(message) || isToolPanelVisible(message.toolName!, developerMode)
  ), [developerMode, messages]);

  useLayoutEffect(() => {
    const previous = lastMessageId.current;
    lastMessageId.current = active && ready ? latestId ?? null : undefined;
    if (!active || !ready || previous === undefined || !latestId || latestId === previous) return;
    const element = viewport.current?.querySelector(`[data-message-id="${CSS.escape(latestId)}"]`);
    element?.classList.add('chat-message-enter');
    return () => element?.classList.remove('chat-message-enter');
  }, [active, ready, latestId]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!active || !ready || !element) return;
    if (visibleMessages.length === 0) {
      followsBottom.current = true;
      setUnread(false);
    }
    if (followsBottom.current) element.scrollTop = element.scrollHeight;
    else setUnread(true);
  }, [active, ready, visibleMessages, pendingMessage]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!active || !element) return;
    const observer = new ResizeObserver(() => {
      if (followsBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [active]);

  function handleScroll(element: HTMLDivElement) {
    if (!element.clientHeight) return;
    followsBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 48;
    if (followsBottom.current) setUnread(false);
  }

  function goToLatest() {
    const element = viewport.current;
    if (!element) return;
    setUnread(false);
    element.focus({ preventScroll: true });
    element.scrollTo({
      top: element.scrollHeight,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <div className="relative min-h-0 min-w-0 flex-1">
      <div
        ref={viewport}
        onScroll={(event) => handleScroll(event.currentTarget)}
        aria-label={t('chat.transcript')}
        role="region"
        tabIndex={0}
        className="h-full overflow-x-hidden overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400"
      >
        <div className={'mx-auto w-full ' + CHAT_CONTENT_MAX_WIDTH + ' min-w-0 space-y-4 px-3 py-4 sm:px-6 sm:py-6'}>
          {children}
          {ready && messages.length === 0 && (
            <div className="mx-auto max-w-lg py-8 text-center sm:py-12">
              <h2 className="text-xl font-semibold text-gray-100">{t('chat.emptyTitle')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-gray-400">{t('chat.emptySubtitle')}</p>
            </div>
          )}

          {visibleMessages.map((message, index) => (
            <MessageItem
              key={message.id}
              message={message}
              stripMarkdownTables={shouldStripTablesAfterPresentation(visibleMessages, index)}
              onSuggestFollowUp={onSuggestFollowUp}
              onRetry={onRetry ? () => onRetry(message) : undefined}
              retryDisabled={Boolean(pendingMessage)}
            />
          ))}

          <div role="status" aria-atomic="true">
            {pendingMessage && <ThinkingIndicator key={pendingMessage.id} />}
          </div>
        </div>
      </div>
      {unread && (
        <button
          type="button"
          onClick={goToLatest}
          className="absolute inset-x-0 bottom-2 mx-auto flex min-h-10 w-fit items-center gap-2 rounded-full border border-blue-400/60 bg-gray-900 px-4 text-sm font-medium text-blue-200 shadow-lg hover:bg-gray-800"
        >
          {t('chat.latestAnswer')}
          <ArrowDown className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
