'use client';

import { useId, useState } from 'react';
import Button from './basic/Button';
import Modal from './basic/Modal';
import { useTranslations } from '@/lib/i18n/use-translations';

interface PromptArgsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (args: Record<string, string>) => void;
  arguments: Array<{ name: string; description?: string; required?: boolean }>;
  promptName: string;
}

export default function PromptArgsModal({ isOpen, onClose, onSubmit, arguments: fields, promptName }: PromptArgsModalProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const id = useId();
  const { t } = useTranslations();
  const title = t('promptModal.title', { name: promptName });

  function close() {
    setValues({});
    setErrors([]);
    onClose();
  }

  return (
    <Modal open={isOpen} onClose={close} label={title} className="fixed inset-0 m-auto w-md max-w-[calc(100%-2rem)] max-h-[85dvh] rounded-xl border border-gray-700 bg-gray-900 shadow-xl">
      <form className="space-y-4 p-5" noValidate onSubmit={(event) => {
        event.preventDefault();
        const missing = fields.filter((field) => field.required && !values[field.name]?.trim()).map((field) => field.name);
        setErrors(missing);
        if (missing.length) {
          document.getElementById(id + '-' + missing[0])?.focus();
          return;
        }
        onSubmit(values);
        close();
      }}>
        <h2 className="text-lg font-semibold">{title}</h2>
        {fields.map(({ name, description, required }) => {
          const fieldId = id + '-' + name;
          const invalid = errors.includes(name);
          return (
            <div key={name}>
              <label htmlFor={fieldId} className="mb-1 block text-sm font-medium text-gray-200">
                {name} {required ? t('promptModal.requiredLabel') : t('promptModal.optionalLabel')}
              </label>
              {description && <p id={fieldId + '-hint'} className="mb-1 text-xs text-gray-400">{description}</p>}
              <input
                id={fieldId}
                value={values[name] ?? ''}
                required={required}
                aria-invalid={invalid}
                aria-describedby={[description && fieldId + '-hint', invalid && fieldId + '-error'].filter(Boolean).join(' ') || undefined}
                onChange={(event) => {
                  setValues({ ...values, [name]: event.target.value });
                  setErrors(errors.filter((error) => error !== name));
                }}
                className="w-full rounded-lg border border-gray-700 bg-gray-800 p-2 text-gray-100 focus-visible:outline-2 focus-visible:outline-blue-400"
              />
              {invalid && <p id={fieldId + '-error'} className="mt-1 text-xs text-red-300">{t('promptModal.required')}</p>}
            </div>
          );
        })}
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" onClick={close}>{t('promptModal.cancel')}</Button>
          <Button type="submit">{t('promptModal.submit')}</Button>
        </div>
      </form>
    </Modal>
  );
}
