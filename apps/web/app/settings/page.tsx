'use client';

import Button from '@/components/basic/Button';
import Card from '@/components/basic/Card';
import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useDeveloperModeStore } from '@/stores/useDeveloperModeStore';
import { useDomainContextStore } from '@/stores/useDomainContextStore';
import { useMcpKeyStore } from '@/stores/useMcpKeyStore';
import { useNotificationSettingsStore } from '@/stores/useNotificationSettingsStore';
import { MAX_DOMAIN_CONTEXT_CHARS } from '@/constants';
import { useTranslations } from '@/lib/i18n/use-translations';
import { localeToBcp47 } from '@/lib/i18n/types';
import { useLocaleStore } from '@/stores/useLocaleStore';
import {
  playCompletionChime,
  requestNotificationPermission,
  showAssistantCompleteNotification,
} from '@/lib/notifications/assistant-complete';

function observePermission(refresh: () => void) {
  window.addEventListener('focus', refresh);
  let status: PermissionStatus | undefined;
  let active = true;
  navigator.permissions?.query({ name: 'notifications' }).then(result => {
    if (!active) return;
    status = result;
    status.addEventListener('change', refresh);
  }).catch(() => undefined);
  return () => {
    active = false;
    window.removeEventListener('focus', refresh);
    status?.removeEventListener('change', refresh);
  };
}

export default function SettingsPage() {
  const { developerMode, setDeveloperMode } = useDeveloperModeStore();
  const {
    completionNotificationsEnabled,
    setCompletionNotificationsEnabled,
  } = useNotificationSettingsStore();
  const { domainContext, setDomainContext, clearDomainContext } =
    useDomainContextStore();
  const {
    mcpKey,
    isValidated,
    saveValidatedMcpKey,
    setValidated,
    clearMcpKey,
  } = useMcpKeyStore();
  const locale = useLocaleStore((s) => s.locale);
  const { t } = useTranslations();

  const [managedAccess, setManagedAccess] = useState<boolean | null>(null);
  const [mcpKeyInput, setMcpKeyInput] = useState(mcpKey);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [mcpSaving, setMcpSaving] = useState(false);
  const notificationPermission = useSyncExternalStore(
    observePermission,
    () => 'Notification' in window ? Notification.permission : 'unsupported',
    () => 'default'
  );
  const [notificationTesting, setNotificationTesting] = useState(false);
  const numberLocale = localeToBcp47(locale);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/settings/mcp-auth-status', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (response.status === 401 && response.headers.get('x-mcp-login-required') === '1') {
          window.location.reload();
          return;
        }
        if (!response.ok) return;
        const status: { managed?: boolean } = await response.json();
        if (!controller.signal.aborted) setManagedAccess(Boolean(status.managed));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);


  const handleVerifyMcpKey = useCallback(async () => {
    setMcpError(null);
    setMcpSaving(true);

    try {
      const response = await fetch('/api/settings/validate-mcp-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: mcpKeyInput }),
      });

      const data = (await response.json()) as {
        valid?: boolean;
        error?: string;
        message?: string;
      };

      if (!response.ok || !data.valid) {
        setValidated(false);
        setMcpError(
          response.status === 401
            ? t('settings.mcpInvalid')
            : data.error ?? t('settings.mcpVerifyFailed')
        );
        return;
      }

      saveValidatedMcpKey(mcpKeyInput);
    } catch {
      setValidated(false);
      setMcpError(t('settings.mcpVerifyFailed'));
    } finally {
      setMcpSaving(false);
    }
  }, [mcpKeyInput, saveValidatedMcpKey, setValidated, t]);

  const handleClearMcpKey = useCallback(() => {
    clearMcpKey();
    setMcpKeyInput('');
    setMcpError(null);
  }, [clearMcpKey]);

  const handleTestNotification = useCallback(async () => {
    setNotificationTesting(true);

    try {
      const permission = await requestNotificationPermission();

      if (permission === 'granted') {
        playCompletionChime();
        showAssistantCompleteNotification({
          title: t('notifications.testTitle'),
          body: t('notifications.testBody'),
          tag: 'mcp-nexus-assistant-test',
        });
      }
    } finally {
      setNotificationTesting(false);
    }
  }, [t]);

  return (
    <div className="nx-page settings-page">
      <div className="nx-page-inner">
        <h1 className="page-title">{t('settings.title')}</h1>
        <p className="page-intro">
          {t(managedAccess === false ? 'settings.subtitle' : 'settings.personalSubtitle')}
        </p>

        <div className="settings-layout">
          <nav className="settings-index" aria-label={t('navigation.settings')}>
            {[(managedAccess === false ? ['mcp'] : []), ['domain', 'notifications'], (managedAccess ? ['session'] : []), ['developer']].flat().map((key) => (
              <a key={key} href={'#' + key}>{t('settings.' + key + 'Title')}</a>
            ))}
          </nav>
          <div className="min-w-0">
            {managedAccess === false && <Card id="mcp" title={t('settings.mcpTitle')}>
              <div className="space-y-4">
                <p className="text-sm text-gray-400">
                  {t('settings.mcpDescription')}
                </p>
                <div className="flex flex-col gap-2">
                  <label htmlFor="mcp-key">{t('workspace.mcpKey')}</label>
                  <input
                    id="mcp-key"
                    type="password"
                    value={mcpKeyInput}
                    aria-invalid={Boolean(mcpError)}
                    aria-describedby={mcpError ? 'mcp-error' : undefined}
                    onChange={(e) => {
                      setMcpKeyInput(e.target.value);
                      setMcpError(null);
                      if (isValidated) {
                        setValidated(false);
                      }
                    }}
                    placeholder={t('settings.mcpPlaceholder')}
                    className="w-full px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder:text-gray-600"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={handleVerifyMcpKey}
                      disabled={mcpSaving || !mcpKeyInput.trim()}
                    >
                      {mcpSaving ? t('settings.verifying') : t('settings.verifyAndSave')}
                    </Button>
                    {(mcpKey || isValidated) && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={handleClearMcpKey}
                      >
                        {t('settings.removeKey')}
                      </Button>
                    )}
                  </div>
                  {isValidated && (
                    <p className="text-sm text-green-400">
                      {t('settings.mcpVerified')}
                    </p>
                  )}
                  {mcpError && (
                    <p id="mcp-error" role="alert" className="text-sm text-red-400">{mcpError}</p>
                  )}
                </div>
              </div>
            </Card>}

            <Card id="domain" title={t('settings.domainTitle')}>
              <div className="space-y-4">
                <p className="text-sm text-gray-400">
                  {t('settings.domainDescription')}{' '}
                  <Link href="/chat" className="text-blue-400 hover:underline">
                    {t('navigation.chat')}
                  </Link>
                  {t('settings.domainDescriptionEnd')}
                </p>
                <textarea aria-label={t('settings.domainTitle')}
                  value={domainContext}
                  onChange={(e) => setDomainContext(e.target.value)}
                  placeholder={t('settings.domainPlaceholder')}
                  rows={5}
                  className="w-full px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder:text-gray-600 resize-y min-h-[160px]"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <p
                    className={`text-sm ${
                      domainContext.length >= MAX_DOMAIN_CONTEXT_CHARS
                        ? 'text-amber-400'
                        : 'text-gray-500'
                    }`}
                  >
                    {t('settings.characters', {
                      current: domainContext.length.toLocaleString(numberLocale),
                      max: MAX_DOMAIN_CONTEXT_CHARS.toLocaleString(numberLocale),
                    })}
                  </p>
                  {domainContext && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={clearDomainContext}
                      className="w-fit"
                    >
                      {t('settings.clear')}
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            <Card id="notifications" title={t('settings.notificationsTitle')}>
              <div className="space-y-4">
                <p className="text-sm text-gray-400">
                  {t('settings.notificationsDescription')}
                </p>
                <label className="flex items-center gap-3 cursor-pointer w-fit">
                  <input
                    type="checkbox"
                    checked={completionNotificationsEnabled}
                    onChange={(e) =>
                      setCompletionNotificationsEnabled(e.target.checked)
                    }
                    className="h-4 w-4 rounded border-gray-600 bg-gray-800 text-blue-500 focus:ring-2 focus:ring-blue-500 focus:ring-offset-0 focus:ring-offset-gray-900"
                  />
                  <span className="text-sm text-gray-200">
                    {t('settings.completionNotifications')}
                  </span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    onClick={handleTestNotification}
                    disabled={
                      notificationTesting || notificationPermission === 'unsupported'
                    }
                  >
                    {notificationTesting
                      ? t('settings.testingNotification')
                      : t('settings.testNotification')}
                  </Button>
                  {notificationPermission === 'granted' && (
                    <p className="text-sm text-green-400">
                      {t('settings.notificationsPermissionGranted')}
                    </p>
                  )}
                  {notificationPermission === 'default' && (
                    <p className="text-sm text-gray-500">
                      {t('settings.notificationsPermissionDefault')}
                    </p>
                  )}
                  {notificationPermission === 'denied' && (
                    <p className="text-sm text-amber-400">
                      {t('settings.notificationsPermissionDenied')}
                    </p>
                  )}
                  {notificationPermission === 'unsupported' && (
                    <p className="text-sm text-gray-500">
                      {t('settings.notificationsUnsupported')}
                    </p>
                  )}
                </div>
              </div>
            </Card>

            {managedAccess && (
              <Card id="session" title={t('settings.sessionTitle')}>
                <p className="mb-4 text-sm text-gray-400">{t('settings.sessionDescription')}</p>
                <form action="/logout" method="post">
                  <Button type="submit" variant="secondary" size="sm">
                    {t('settings.signOut')}
                  </Button>
                </form>
              </Card>
            )}

            <Card id="developer" title={t('settings.developerTitle')}>
              <div className="space-y-4">
                <p className="text-sm text-gray-400">
                  {t('settings.developerDescription')}
                </p>
                <label className="flex items-center gap-3 cursor-pointer w-fit">
                  <input
                    type="checkbox"
                    checked={developerMode}
                    onChange={(e) => setDeveloperMode(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-600 bg-gray-800 text-blue-500 focus:ring-2 focus:ring-blue-500 focus:ring-offset-0 focus:ring-offset-gray-900"
                  />
                  <span className="text-sm text-gray-200">{t('settings.developerMode')}</span>
                </label>
              </div>
            </Card>

          </div>
        </div>
      </div>
    </div>
  );
}
