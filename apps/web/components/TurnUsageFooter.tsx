'use client';

import { formatCostUsd } from '@/lib/chat/model-pricing';
import type { TurnUsageMeta } from '@/lib/chat/turn-usage';
import { useLocaleStore } from '@/stores/useLocaleStore';
import { localeToBcp47 } from '@/lib/i18n/types';
import { useTranslations } from '@/lib/i18n/use-translations';

function formatTokenCount(value: number, locale: string): string {
  return value.toLocaleString(locale).replaceAll(',', ' ');
}

export function formatTurnUsageValues(meta: TurnUsageMeta, locale: string) {
  const { usage, estimatedCostUsd } = meta;
  return {
    cost: formatCostUsd(estimatedCostUsd),
    input: formatTokenCount(usage.promptTokens, locale),
    output: formatTokenCount(usage.completionTokens, locale),
  };
}

interface TurnUsageFooterProps {
  meta: TurnUsageMeta;
}

export default function TurnUsageFooter({ meta }: TurnUsageFooterProps) {
  const locale = useLocaleStore((s) => s.locale);
  const bcp47 = localeToBcp47(locale);
  const { t } = useTranslations();

  return (
    <details className="mt-2 text-xs text-gray-300">
      <summary className="w-fit cursor-pointer hover:text-white">{t('chat.responseDetails')}</summary>
      <p className="mt-1 break-words" title={meta.pricingNote}>
        {t('chat.usageDetails', formatTurnUsageValues(meta, bcp47))}
      </p>
    </details>
  );
}
