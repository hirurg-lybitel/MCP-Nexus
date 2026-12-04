'use client';

import { useState } from 'react';
import ResultActions from './ResultActions';
import type { TableDisplayData } from '@/types';
import TableQueryChip from './TableQueryChip';
import TableCellValue from './TableCellValue';
import { useTranslations } from '@/lib/i18n/use-translations';
import { formatRowCount } from '@/lib/i18n/get-messages';
import {
  copyTableTsv,
  downloadTableCsv,
} from '@/lib/chat/table-export';

interface ScalarResultViewProps {
  data: TableDisplayData;
}

export default function ScalarResultView({ data }: ScalarResultViewProps) {
  const { t, locale } = useTranslations();
  const [copyState, setCopyState] = useState<'idle' | 'success' | 'error'>(
    'idle'
  );

  const { title, columns, rows, meta, sql, params } = data;
  const row = rows[0] ?? {};
  const displayTitle = title?.trim() || t('table.scalarTitle');

  const handleCopy = async () => {
    try {
      await copyTableTsv(data, locale);
      setCopyState('success');
    } catch {
      setCopyState('error');
    }
    window.setTimeout(() => setCopyState('idle'), 2000);
  };

  if (columns.length === 0 && rows.length === 0) {
    return (
      <p className="text-sm text-gray-400 italic">{t('table.noRows')}</p>
    );
  }

  return (
    <div className="space-y-2 w-full min-w-0 max-w-full">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl">{displayTitle}</h3>
        <div className="flex flex-col items-end gap-1.5 text-xs text-gray-400 tabular-nums">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {meta?.rowCount != null && (
              <span>
                {formatRowCount(meta.rowCount, locale)}
                {meta.truncated ? ` ${t('table.truncated')}` : ''}
              </span>
            )}
            <ResultActions
              copyLabel={t(copyState === 'success' ? 'table.copySuccess' : copyState === 'error' ? 'table.copyFailed' : 'table.copy')}
              downloadLabel={t('table.downloadCsv')}
              onCopy={handleCopy}
              onDownload={() => downloadTableCsv(data, locale)}
            />
          </div>
        </div>
      </div>


      <dl data-single={columns.length === 1} className="scalar-values rounded-lg border border-gray-600/80 bg-gray-900/60 divide-y divide-gray-700/50">
        {columns.map((col) => (
          <div
            key={col.key}
            className="grid grid-cols-[minmax(6rem,35%)_1fr] gap-x-4 gap-y-0.5 px-3 py-2.5 text-sm"
          >
            <dt className="text-gray-400 font-medium break-words">{col.label}</dt>
            <dd className="text-gray-100 break-words min-w-0">
              <TableCellValue
                value={row[col.key]}
                columnKey={col.key}
                columnLabel={col.label}
                columnMeta={col.meta}
                keyFields={meta?.keyFields}
                locale={locale}
              />
            </dd>
          </div>
        ))}
      </dl>
      <TableQueryChip sql={sql} params={params} />
    </div>
  );
}
