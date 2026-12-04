'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import Modal from './basic/Modal';

interface TableResultOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  closeLabel: string;
  children: ReactNode;
}

export default function TableResultOverlay({ isOpen, onClose, title, closeLabel, children }: TableResultOverlayProps) {
  const active = usePathname() === '/chat';

  useEffect(() => {
    if (isOpen && !active) onClose();
  }, [active, isOpen, onClose]);

  return (
    <Modal open={active && isOpen} onClose={onClose} label={title?.trim() || closeLabel} className="fixed inset-0 m-0 h-dvh w-screen max-h-none max-w-none bg-gray-950">
      <div className="flex h-full flex-col p-3 sm:p-6">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-700/80 pb-2">
          <h2 className={title ? 'min-w-0 break-words text-xl font-semibold text-slate-100' : 'sr-only'}>{title || closeLabel}</h2>
          <button
            type="button"
            onClick={onClose}
            title={closeLabel}
            aria-label={closeLabel}
            className="ms-auto grid size-11 shrink-0 place-items-center rounded-lg border border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto pt-3">{children}</div>
      </div>
    </Modal>
  );
}
