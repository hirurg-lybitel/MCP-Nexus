'use client';

import { Menu, Trash, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import LanguageSwitcher from './LanguageSwitcher';
import { useTranslations } from '@/lib/i18n/use-translations';
import { useEffect, useState } from 'react';
import Modal from './basic/Modal';
import useMobileLayout from './basic/useMobileLayout';
import ConfirmDialog from './ConfirmDialog';
import { useChatStore } from '@/stores/useChatStore';

export default function Navigation() {
  const pathname = usePathname();
  const { t } = useTranslations();
  const mobile = useMobileLayout();
  useEffect(() => {
    const page = pathname.slice(1);
    if (['chat', 'about', 'settings'].includes(page)) document.title = t('navigation.' + page) + ' · MCP Nexus';
  }, [pathname, t]);

  const navItems = [
    { href: '/chat', label: t('navigation.chat') },
    { href: '/settings', label: t('navigation.settings') },
    { href: '/about', label: t('navigation.about') },
  ];

  return (
    <nav aria-label={t('navigation.menu')} className="nx-nav fixed inset-x-0 top-0 z-50">
      <div className="max-w-7xl mx-auto px-2 min-[360px]:px-4 sm:px-6 lg:px-8">
        <div className="flex h-[calc(4rem-1px)] justify-between">
          <div className="flex">
            <div className="shrink-0 flex items-center">
              <Link href="/chat" className="flex items-center">
                <span className="nx-logo" aria-hidden />
                <span className="text-lg font-semibold tracking-tight text-slate-100">
                  {t('navigation.brand')}
                </span>
              </Link>
            </div>
            <div className="hidden sm:ms-8 sm:flex sm:items-center sm:gap-1">
              {navItems.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className="nx-nav-link">
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-1 sm:gap-3">
            {pathname === '/chat' && <ClearHistoryAction />}
            <LanguageSwitcher variant="dropdown" />
            {mobile && <MobileMenu key={pathname} pathname={pathname} navItems={navItems} />}
          </div>
        </div>
      </div>

    </nav>
  );
}

function ClearHistoryAction() {
  const { t } = useTranslations();
  const hasMessages = useChatStore((state) => state.messages.length > 0);
  const loading = useChatStore((state) => state.messages.some((message) => message.turnStatus === 'pending'));
  const [open, setOpen] = useState(false);

  if (!hasMessages) return null;

  return (
    <>
      <button
        type="button"
        className="icon-control disabled:opacity-50"
        onClick={() => setOpen(true)}
        disabled={loading}
        aria-haspopup="dialog"
        aria-label={t('chat.clearHistory')}
        title={t('chat.clearHistory')}
      >
        <Trash size={16} aria-hidden />
      </button>
      <ConfirmDialog
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={() => useChatStore.getState().clearHistory()}
        title={t('chat.clearHistoryConfirmTitle')}
        message={t('chat.clearHistoryConfirmMessage')}
        confirmLabel={t('chat.clearHistoryConfirm')}
        cancelLabel={t('promptModal.cancel')}
        confirmDisabled={loading}
      />
    </>
  );
}

function MobileMenu({ pathname, navItems }: { pathname: string; navItems: { href: string; label: string }[] }) {
  const { t } = useTranslations();
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setMenuOpen(true)}
        className="grid size-11 place-items-center rounded-lg border border-gray-700 text-gray-200 sm:hidden"
        aria-label={t('navigation.menu')}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
      >
        <Menu className="size-5" aria-hidden />
      </button>
      <Modal
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        label={t('navigation.menu')}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-80 max-w-[90vw] bg-gray-900"
      >
        <div className="min-h-full p-4">
          <div className="mb-4 flex items-center justify-between border-b border-gray-700 pb-3">
            <h2 className="font-semibold">{t('navigation.menu')}</h2>
            <button type="button" onClick={() => setMenuOpen(false)} aria-label={t('tools.close')} className="grid size-11 place-items-center rounded-lg hover:bg-gray-800">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              aria-current={pathname === item.href ? 'page' : undefined}
              className="block rounded-lg px-3 py-3 text-gray-200 hover:bg-gray-800 aria-[current=page]:bg-blue-500/15 aria-[current=page]:text-blue-300"
            >
              {item.label}
            </Link>
          ))}
        </div>
      </Modal>
    </>
  );
}
