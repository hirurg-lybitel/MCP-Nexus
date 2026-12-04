'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from '@/lib/i18n/use-translations';

export default function ThinkingIndicator() {
  const { t } = useTranslations();
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center gap-2.5 py-2 text-sm text-slate-200">
      <span className="thinking-dots" aria-hidden="true">
        <span /><span /><span />
      </span>
      {t('chat.thinking')}
      {seconds >= 3 && (
        <span aria-hidden="true" className="border-s border-slate-700 ps-2.5 text-xs tabular-nums text-slate-400">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
      )}
    </div>
  );
}
