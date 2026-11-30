'use client';

import { Menu, PackageOpen, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import LanguageSwitcher from './LanguageSwitcher';
import { useTranslations } from '@/lib/i18n/use-translations';
import { useEffect, useState } from 'react';
import Modal from './basic/Modal';
import useMobileLayout from './basic/useMobileLayout';

export default function Navigation() {
  const pathname = usePathname();
  const { t } = useTranslations();
  const [menuOpen, setMenuOpen] = useState(false);
  const mobile = useMobileLayout();

  useEffect(() => {
    setMenuOpen(false);
  }, [mobile, pathname]);

  const navItems = [
    { href: '/chat', label: t('navigation.chat') },
    { href: '/settings', label: t('navigation.settings') },
    { href: '/about', label: t('navigation.about') },
  ];

  return (
    <nav aria-label={t('navigation.menu')} className="bg-gray-900 shadow-md fixed top-0 left-0 right-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16">
          <div className="flex">
            <div className="shrink-0 flex items-center">
              <Link href="/" className="flex items-center">
                <PackageOpen className="text-blue-500 mr-2" />
                <span className="text-xl font-bold text-blue-500">
                  {t('navigation.brand')}
                </span>
              </Link>
            </div>
            <div className="hidden sm:ml-6 sm:flex sm:space-x-8">
              {navItems.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={`inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium ${
                      isActive
                        ? 'border-blue-400 text-blue-500'
                        : 'border-transparent text-gray-400 hover:border-gray-300 hover:text-gray-500 dark:text-gray-400 dark:hover:text-gray-300'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="content-center text-end hidden lg:block">
              <h1 className="text-xl font-bold text-white">{t('navigation.title')}</h1>
              <p className="text-sm text-gray-400">
                {t('navigation.subtitle')}
              </p>
            </div>
            <LanguageSwitcher variant="dropdown" />
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="grid size-10 place-items-center rounded-lg border border-gray-700 text-gray-200 sm:hidden"
              aria-label={t('navigation.menu')}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
            >
              <Menu className="size-5" aria-hidden />
            </button>
          </div>
        </div>
      </div>
      <Modal
        open={mobile && menuOpen}
        onClose={() => setMenuOpen(false)}
        label={t('navigation.menu')}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-80 max-w-[90vw] bg-gray-900"
      >
        <div className="min-h-full p-4">
          <div className="mb-4 flex items-center justify-between border-b border-gray-700 pb-3">
            <h2 className="font-semibold">{t('navigation.menu')}</h2>
            <button type="button" onClick={() => setMenuOpen(false)} aria-label={t('tools.close')} className="grid size-10 place-items-center rounded-lg hover:bg-gray-800">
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
    </nav>
  );
}
