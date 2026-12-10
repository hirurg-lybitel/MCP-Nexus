'use client';

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import MessageItem from './MessageItem';
import ThinkingIndicator from './ThinkingIndicator';
import { CHAT_CONTENT_MAX_WIDTH } from '@/constants';
import type { Message } from '@/types';
import { presentedTablesByMessage } from '@/lib/chat/strip-markdown-tables';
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
  const [readingAnchor, setReadingAnchor] = useState<Message | null>(null);
  const developerMode = useDeveloperModeStore((state) => state.developerMode);
  const { t } = useTranslations();

  const visibleMessages = useMemo(() => messages.filter((message) =>
    !isToolCallPanelMessage(message) || isToolPanelVisible(message.toolName!, developerMode)
  ), [developerMode, messages]);

  const presentedTables = useMemo(() => presentedTablesByMessage(visibleMessages), [visibleMessages]);
  const lastVisible = visibleMessages.at(-1);
  const unread = readingAnchor && readingAnchor !== lastVisible && visibleMessages.some(m => m.id === readingAnchor.id);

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
    }
    if (followsBottom.current) element.scrollTop = element.scrollHeight;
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
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 48;
    if (atBottom) setReadingAnchor(null);
    else if (followsBottom.current) setReadingAnchor(lastVisible ?? null);
    followsBottom.current = atBottom;
  }

  function goToLatest() {
    const element = viewport.current;
    if (!element) return;
    setReadingAnchor(null);
    element.focus({ preventScroll: true });
    element.scrollTo({
      top: element.scrollHeight,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <div className="chat-transcript-area relative min-h-0 min-w-0 flex-1">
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

          {visibleMessages.map((message) => (
            <MessageItem
              key={message.id}
              message={message}
              presentedTables={presentedTables.get(message.id)}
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
