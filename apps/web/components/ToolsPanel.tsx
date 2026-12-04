'use client';

import { ChevronRight, PanelLeftClose, PanelsTopLeft, X } from 'lucide-react';
import { useState } from 'react';
import ToolViewer from './ToolViewer';
import Modal from './basic/Modal';
import { toolLabel } from '@/lib/chat/tool-presentation';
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

  function renderTools() {
    return (
      <div className="tool-list min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-3">
        {tools.map((tool) => {
          const label = toolLabel(tool.name, t, tool.title);
          return (
            <button
              key={tool.name}
              type="button"
              onClick={() => setSelectedTool(tool)}
              aria-label={label}
              aria-haspopup="dialog"
              className="tool-row flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left"
            >
              <span className="tool-mark relative" aria-hidden>
                <ChevronRight className="tool-row-arrow absolute size-3.5" />
              </span>
              <span className="min-w-0 flex-1 break-words text-sm font-medium leading-snug">{label}</span>
            </button>
          );
        })}
        {tools.length === 0 && (
          <p className="py-8 text-center text-sm text-gray-400">{t('tools.noTools')}</p>
        )}
      </div>
    );
  }

  return (
    <>
      <aside
        aria-label={t('tools.title')}
        className={'tool-rail hidden h-full shrink-0 flex-col overflow-hidden sm:flex ' +
          (expanded ? 'tool-surface w-72' : 'w-14')}
      >
        <button
          type="button"
          className={'tool-toggle flex min-h-14 shrink-0 items-center gap-3 text-sm font-semibold text-slate-100 ' +
            (expanded ? 'w-72 border-b border-slate-400/15 px-5' : 'justify-center')}
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          aria-label={t('tools.title')}
          title={t('tools.title')}
        >
          <span className="tool-emblem"><PanelsTopLeft className="size-4" aria-hidden /></span>
          {expanded && <>
            <span>{t('tools.title')}</span>
            <PanelLeftClose className="ms-auto size-4 text-slate-400" aria-hidden />
          </>}
        </button>
        {expanded && renderTools()}
      </aside>

      <Modal
        open={active && mobileOpen}
        onClose={() => {
          setSelectedTool(null);
          onCloseMobile();
        }}
        label={t('tools.title')}
        className="tool-drawer tool-surface fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-80 max-w-[90vw]"
      >
        <div className="flex h-full flex-col">
          <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-slate-400/15 px-5 py-2">
            <span className="tool-emblem"><PanelsTopLeft className="size-4" aria-hidden /></span>
            <h2 className="flex-1 text-sm font-semibold">{t('tools.title')}</h2>
            <button type="button" onClick={onCloseMobile} aria-label={t('tools.close')} className="grid size-10 place-items-center rounded-lg hover:bg-gray-800">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          {renderTools()}
        </div>
      </Modal>

      <ToolViewer tool={active ? selectedTool : null} onClose={() => setSelectedTool(null)} />
    </>
  );
}
