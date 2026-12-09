'use client';

import { useEffect, useState } from 'react';
import { estimateSavedToolTokens, type ToolTokenCounts } from '@/lib/chat/tool-tokens';
import { localeToBcp47 } from '@/lib/i18n/types';
import { useTranslations } from '@/lib/i18n/use-translations';
import type { Message } from '@/types';

export default function ToolCallMetrics({ message }: { message: Message }) {
  const { locale, t } = useTranslations();
  const [restored, setRestored] = useState<ToolTokenCounts>();
  useEffect(() => {
    if (message.toolTokenCounts) return;
    let active = true;
    estimateSavedToolTokens(message).then(counts => {
      if (active) setRestored(counts);
    }).catch(() => {});
    return () => { active = false; };
  }, [message]);

  const counts = message.toolTokenCounts ?? restored;
  const format = (count?: number) => count?.toLocaleString(localeToBcp47(locale)) ?? '—';
  return (
    <div className="mb-1 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-slate-300">
      <code className="break-all font-mono text-slate-100">{message.toolName}</code>
      <span className="tabular-nums">
        {t('tools.payloadTokens', { args: format(counts?.arguments), result: format(counts?.result) })}
      </span>
    </div>
  );
}
