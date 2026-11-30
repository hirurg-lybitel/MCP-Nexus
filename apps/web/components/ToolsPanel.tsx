'use client';

import { ChevronDown, PanelsTopLeft, X } from 'lucide-react';
import { useState } from 'react';
import ToolViewer from './ToolViewer';
import Modal from './basic/Modal';
import { toolPresentation } from '@/lib/chat/tool-presentation';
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
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {tools.map((tool) => {
          const { Icon, label } = toolPresentation(tool.name, t, tool.title);
          return (
            <button
              key={tool.name}
              type="button"
              onClick={() => setSelectedTool(tool)}
              aria-label={label}
              title={showLabels ? undefined : label}
              className={'group flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-blue-400 ' +
                (showLabels ? '' : 'justify-center')}
            >
              <Icon className="size-[18px] shrink-0 text-slate-400 group-hover:text-blue-300" strokeWidth={1.75} aria-hidden />
              {showLabels && (
                <span className="min-w-0 break-words text-sm font-medium leading-snug">{label}</span>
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
          <PanelsTopLeft className="size-4 shrink-0 text-slate-300" aria-hidden />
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
