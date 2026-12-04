'use client';

import { Check, ChevronDown, Globe } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  LOCALE_LABELS,
  LOCALE_NAMES,
  LOCALES,
  localeToBcp47,
  type Locale,
} from '@/lib/i18n/types';
import { useTranslations } from '@/lib/i18n/use-translations';
import { useLocaleStore } from '@/stores/useLocaleStore';

interface LanguageSwitcherProps {
  variant?: 'segmented' | 'dropdown';
}

export default function LanguageSwitcher({
  variant = 'segmented',
}: LanguageSwitcherProps) {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const { t } = useTranslations();

  if (variant === 'dropdown') {
    return (
      <LanguageDropdown
        locale={locale}
        setLocale={setLocale}
        ariaLabel={t('language.label')}
      />
    );
  }

  return (
    <div
      className="flex rounded-lg border border-gray-700 bg-gray-800/80 p-0.5"
      role="group"
      aria-label={t('language.label')}
    >
      {LOCALES.map((code) => {
        const active = locale === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => setLocale(code)}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
              active
                ? 'bg-blue-600 text-white'
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700/80'
            }`}
            aria-pressed={active}
          >
            {LOCALE_LABELS[code]}
          </button>
        );
      })}
    </div>
  );
}

function LanguageDropdown({
  locale,
  setLocale,
  ariaLabel,
}: {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  ariaLabel: string;
}) {
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [initialIndex, setInitialIndex] = useState<number | null>(null);
  const open = initialIndex !== null;

  useEffect(() => {
    if (initialIndex === null) return;
    menu.current?.querySelectorAll('button')[initialIndex]?.focus();

    function dismissOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setInitialIndex(null);
    }

    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [initialIndex]);

  function closeAndRestoreFocus() {
    setInitialIndex(null);
    trigger.current?.focus();
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || (event.key === 'Tab' && event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
      return;
    }

    const items = Array.from(event.currentTarget.querySelectorAll('button'));
    const index = items.findIndex((item) => item === document.activeElement);
    const last = items.length - 1;
    let next: number;
    switch (event.key) {
    case 'ArrowDown':
      next = index === last ? 0 : index + 1;
      break;
    case 'ArrowUp':
      next = index <= 0 ? last : index - 1;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = last;
      break;
    default:
      return;
    }
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div ref={root} className="locale-switcher" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setInitialIndex(null);
    }}>
      <button
        ref={trigger}
        type="button"
        className="locale-control"
        aria-label={ariaLabel + ' · ' + LOCALE_NAMES[locale]}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setInitialIndex(open ? null : LOCALES.indexOf(locale))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setInitialIndex(event.key === 'ArrowDown' ? 0 : LOCALES.length - 1);
          }
        }}
      >
        <Globe size={16} aria-hidden />
        <span>{LOCALE_LABELS[locale]}</span>
        <ChevronDown className="locale-chevron" size={14} aria-hidden />
      </button>
      {open && (
        <div ref={menu} id={menuId} className="locale-menu" role="menu" aria-label={ariaLabel} onKeyDown={handleMenuKeyDown}>
          {LOCALES.map((code) => (
            <button
              key={code}
              type="button"
              role="menuitemradio"
              aria-checked={locale === code}
              tabIndex={-1}
              onClick={() => {
                setLocale(code);
                closeAndRestoreFocus();
              }}
            >
              <span lang={localeToBcp47(code)}>{LOCALE_NAMES[code]}</span>
              {locale === code && <Check size={16} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
