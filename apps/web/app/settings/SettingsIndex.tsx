import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from '@/lib/i18n/use-translations';

function linkedSection(sections: HTMLElement[]) {
  return sections.find(section => section.id === location.hash.slice(1));
}

function currentSection(sections: HTMLElement[]) {
  const offset = parseFloat(getComputedStyle(sections[0]).scrollMarginTop);
  const control = document.activeElement;
  const focused = sections.find(section => section.contains(control));
  if (focused && control) {
    const { top, bottom } = control.getBoundingClientRect();
    if (bottom > offset && top < window.innerHeight) return focused;
  }

  // Several links can land at the same scroll position near the end.
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  if (window.scrollY >= maxScroll - 1) {
    const target = linkedSection(sections);
    if (target && target.getBoundingClientRect().top >= offset - 1) return target;
    return window.scrollY > 0 ? sections[sections.length - 1] : sections[0];
  }

  // Keep short sections active until at least half has scrolled past the header.
  const visibleHeight = window.innerHeight - offset;
  return sections.find(section => {
    const { bottom, height } = section.getBoundingClientRect();
    return bottom > offset + Math.min(visibleHeight / 3, height / 2);
  }) ?? sections[sections.length - 1];
}

export default function SettingsIndex({ managedAccess }: { managedAccess: boolean | null }) {
  const { t } = useTranslations();
  const ids = useMemo(() => [
    ...(managedAccess === false ? ['mcp'] : []),
    'domain',
    'notifications',
    ...(managedAccess ? ['session'] : []),
    'developer',
  ], [managedAccess]);
  const [current, setCurrent] = useState(ids[0]);

  useEffect(() => {
    const sections = ids.map(id => document.getElementById(id)!);
    const updateCurrent = () => setCurrent(currentSection(sections).id);

    // The access check can insert a section above the original fragment target.
    if (managedAccess !== null) linkedSection(sections)?.scrollIntoView();

    const observer = new ResizeObserver(updateCurrent);
    sections.forEach(section => observer.observe(section));
    window.addEventListener('scroll', updateCurrent, { passive: true });
    window.addEventListener('resize', updateCurrent);
    window.addEventListener('hashchange', updateCurrent);
    window.addEventListener('focusin', updateCurrent);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', updateCurrent);
      window.removeEventListener('resize', updateCurrent);
      window.removeEventListener('hashchange', updateCurrent);
      window.removeEventListener('focusin', updateCurrent);
    };
  }, [ids, managedAccess]);

  return (
    <nav className="settings-index" aria-label={t('navigation.settings')}>
      {ids.map(id => (
        <a
          key={id}
          href={'#' + id}
          aria-current={current === id ? 'location' : undefined}
        >
          {t('settings.' + id + 'Title')}
        </a>
      ))}
    </nav>
  );
}
