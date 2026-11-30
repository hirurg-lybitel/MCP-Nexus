'use client';

import { Send, Square, X } from 'lucide-react';
import type { Ref } from 'react';
import { useTranslations } from '@/lib/i18n/use-translations';
import Button from './basic/Button';

interface InputAreaProps {
  disabled?: boolean;
  input: string;
  inputRef: Ref<HTMLTextAreaElement>;
  loading: boolean;
  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSendMessage: () => void;
  onClearMessage: () => void;
  onStop: () => void;
}

export default function InputArea({
  disabled = false, input, inputRef, loading, onChange,
  onKeyDown, onSendMessage, onClearMessage, onStop,
}: InputAreaProps) {
  const { t } = useTranslations();

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    onKeyDown?.(event);
    if (!event.defaultPrevented && event.key === 'Enter' && !event.shiftKey && !loading) {
      event.preventDefault();
      onSendMessage();
    }
  }

  return (
    <form
      className="space-y-2 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && !loading) onSendMessage();
      }}
    >
      <div className="flex items-end gap-1.5 rounded-xl border border-gray-700 bg-gray-800 p-1.5 focus-within:border-blue-400 sm:gap-2">
        <textarea
          ref={inputRef}
          value={input}
          onChange={onChange}
          onKeyDown={handleKeyDown}
          aria-label={t('chat.messageInput')}
          placeholder={t('chat.messagePlaceholder')}
          disabled={disabled}
          rows={1}
          className="field-sizing-content min-h-10 max-h-36 min-w-0 flex-1 resize-none rounded-md px-2 py-2 text-base text-gray-100 placeholder:text-gray-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        />
        {input.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={onClearMessage}
            aria-label={t('chat.clearDraft')}
            title={t('chat.clearDraft')}
            className="grid size-10 shrink-0 place-items-center rounded-lg text-gray-300 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-blue-400"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
        {loading ? (
          <Button
            key="stop"
            type="button"
            onClick={(event) => {
              event.preventDefault();
              onStop();
            }}
            variant="secondary"
            size="sm"
            className="flex min-h-10 shrink-0 items-center gap-1.5"
          >
            <Square className="size-3.5" aria-hidden />
            {t('chat.stop')}
          </Button>
        ) : (
          <Button
            key="send"
            type="submit"
            disabled={disabled || !input.trim()}
            aria-label={t('chat.send')}
            title={t('chat.send')}
            className="grid size-10 shrink-0 place-items-center p-0!"
          >
            <Send className="size-4" aria-hidden />
          </Button>
        )}
      </div>
      {!disabled && (
        <p className="hidden px-1 text-xs text-gray-400 sm:block">{t('chat.keyboardHint')}</p>
      )}
    </form>
  );
}
