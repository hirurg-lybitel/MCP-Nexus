'use client';

import Button from './basic/Button';
import Modal from './basic/Modal';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmVariant?: 'primary' | 'secondary' | 'danger';
  confirmDisabled?: boolean;
}

export default function ConfirmDialog({
  isOpen, onClose, onConfirm, title, message, confirmLabel, cancelLabel,
  confirmVariant = 'danger', confirmDisabled = false,
}: ConfirmDialogProps) {
  return (
    <Modal open={isOpen} onClose={onClose} label={title} className="fixed inset-0 m-auto w-md max-w-[calc(100%-2rem)] rounded-xl border border-gray-700 bg-gray-900 shadow-xl">
      <div className="p-5">
        <h2 className="mb-3 text-lg font-semibold">{title}</h2>
        <p className="text-sm text-gray-300">{message}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} data-initial-focus>
            {cancelLabel}
          </Button>
          <Button type="button" variant={confirmVariant} disabled={confirmDisabled} onClick={() => {
            onConfirm();
            onClose();
          }}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
