'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Download, Ellipsis } from 'lucide-react';
import { useTranslations } from '@/lib/i18n/use-translations';

interface ResultActionsProps {
  copyLabel: string;
  downloadLabel: string;
  onCopy: () => void;
  onDownload: () => void;
}

export default function ResultActions({ copyLabel, downloadLabel, onCopy, onDownload }: ResultActionsProps) {
  const { t } = useTranslations();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <div className="result-actions" ref={root} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      <button ref={trigger} type="button" className="icon-control" aria-expanded={open} aria-label={t('workspace.resultActions')} title={t('workspace.resultActions')} onClick={() => setOpen(!open)}><Ellipsis size={18} aria-hidden /></button>
      {open && <div className="result-action-list">
        <button type="button" onClick={onCopy}><Copy size={16} aria-hidden /><span aria-live="polite">{copyLabel}</span></button>
        <button type="button" onClick={() => { onDownload(); close(); }}><Download size={16} aria-hidden />{downloadLabel}</button>
      </div>}
    </div>
  );
}
