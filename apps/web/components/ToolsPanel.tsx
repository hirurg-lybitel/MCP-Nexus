'use client';

import { ChevronDown, DatabaseZap, X, Zap } from 'lucide-react';
import { useState } from 'react';
import ToolViewer from './ToolViewer';
import Modal from './basic/Modal';
import { GptFunctions } from '@/lib/openai/functions';
import { useTranslations } from '@/lib/i18n/use-translations';
import type { Tool } from '@/types';

interface ToolsPanelProps {
  tools: Tool[];
  active: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export default function ToolsPanel({ tools, active, mobileOpen, onCloseMobile }: ToolsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [selectedTool, setSelectedTool] = useState<Tool | null>(null);
  const { t } = useTranslations();

  function renderTools(showLabels: boolean) {
    return (
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {tools.map((tool) => {
          const hostTool = GptFunctions.some((item) => item.function.name === tool.name);
          const Icon = hostTool ? Zap : DatabaseZap;
          return (
            <button
              key={tool.name}
              type="button"
              onClick={() => setSelectedTool(tool)}
              aria-label={tool.name}
              title={showLabels ? undefined : tool.name}
              className={'flex w-full gap-2 rounded-lg bg-gray-800 p-3 text-left hover:bg-gray-700 ' +
                (showLabels ? 'items-start' : 'justify-center')}
            >
              <Icon className="size-4 shrink-0 text-yellow-400" aria-hidden />
              {showLabels && (
                <span className="min-w-0 space-y-1">
                  <span className="block break-all text-xs font-semibold">{tool.name}</span>
                  <span className="line-clamp-2 text-xs text-gray-400">{tool.description}</span>
                </span>
              )}
            </button>
          );
        })}
        {showLabels && tools.length === 0 && (
          <p className="py-8 text-center text-sm text-gray-400">{t('tools.noTools')}</p>
        )}
      </div>
    );
  }

  return (
    <>
      <aside
        aria-label={t('tools.title')}
        className={'hidden h-full shrink-0 flex-col overflow-hidden border-r border-gray-800 bg-gray-900 transition-[width] duration-300 sm:flex ' +
          (expanded ? 'w-72' : 'w-16')}
      >
        <button
          type="button"
          className="flex min-h-12 w-full items-center justify-center gap-2 border-b border-gray-800 px-2 text-sm font-semibold text-gray-200 hover:bg-gray-800"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          aria-label={t('tools.title')}
          title={t('tools.title')}
        >
          <Zap className="size-4 shrink-0 text-blue-400" aria-hidden />
          {expanded && t('tools.title')}
          <ChevronDown className={'size-3 shrink-0 transition-transform ' + (expanded ? '' : '-rotate-90')} aria-hidden />
        </button>
        {renderTools(expanded)}
      </aside>

      <Modal
        open={active && mobileOpen}
        onClose={() => {
          setSelectedTool(null);
          onCloseMobile();
        }}
        label={t('tools.title')}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-80 max-w-[90vw] bg-gray-900"
      >
        <div className="flex h-full flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-gray-700 px-4 py-2">
            <h2 className="font-semibold">{t('tools.title')}</h2>
            <button type="button" onClick={onCloseMobile} aria-label={t('tools.close')} className="grid size-10 place-items-center rounded-lg hover:bg-gray-800">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          {renderTools(true)}
        </div>
      </Modal>

      <ToolViewer tool={active ? selectedTool : null} onClose={() => setSelectedTool(null)} />
    </>
  );
}
