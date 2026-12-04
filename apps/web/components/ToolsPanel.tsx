'use client';

import { ArrowLeft, ChevronRight, Search, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { toolLabel } from '@/lib/chat/tool-presentation';
import { useTranslations } from '@/lib/i18n/use-translations';
import type { Tool } from '@/types';
import Modal from './basic/Modal';
import ToolViewer from './ToolViewer';

export default function ToolsPanel({ tools, onClose }: { tools: Tool[]; onClose: () => void }) {
  const { t } = useTranslations();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Tool | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const lastTool = useRef<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const term = query.trim().toLocaleLowerCase();
  const filtered = tools.filter(tool => (toolLabel(tool.name, t, tool.title) + ' ' + tool.name).toLocaleLowerCase().includes(term));
  const title = selected ? toolLabel(selected.name, t, selected.title) : t('tools.title');

  useLayoutEffect(() => {
    if (selected) {
      lastTool.current = selected.name;
      back.current?.focus();
    } else if (lastTool.current) {
      Array.from(list.current?.querySelectorAll('button') ?? []).find(button => button.value === lastTool.current)?.focus();
    }
  }, [selected]);

  return (
    <Modal open onClose={onClose} label={title} className="tool-dialog chat-surface">
      <div className="tool-catalog">
        <header className="catalog-header">
          {selected && <button ref={back} className="icon-control" type="button" onClick={() => setSelected(null)} aria-label={t('tools.title')}><ArrowLeft size={18} aria-hidden /></button>}
          <h2>{title}</h2>
          <button type="button" className="icon-control" onClick={onClose} aria-label={t('tools.close')}><X size={19} aria-hidden /></button>
        </header>
        {selected ? <ToolViewer tool={selected} /> : <>
          <label className="catalog-search">
            <Search size={17} aria-hidden />
            <input data-initial-focus type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t('workspace.findTool')} placeholder={t('workspace.findTool')} />
          </label>
          <div className="tool-list" ref={list}>
            {filtered.map(tool => (
              <button type="button" className="tool-row" key={tool.name} value={tool.name} onClick={() => setSelected(tool)}>
                <span className="tool-mark" aria-hidden />{toolLabel(tool.name, t, tool.title)}<ChevronRight size={15} aria-hidden />
              </button>
            ))}
            {!filtered.length && <p role="status" className="p-4 text-gray-400">{t(term ? 'workspace.noMatches' : 'tools.noTools')}</p>}
          </div>
        </>}
      </div>
    </Modal>
  );
}
