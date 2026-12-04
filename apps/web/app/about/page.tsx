'use client';

import { ArrowUpRight, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import AnalysisGraphic from '@/components/AnalysisGraphic';
import { useTranslations } from '@/lib/i18n/use-translations';

export default function AboutPage() {
  const { t } = useTranslations();
  return (
    <div className="nx-page about-page">
      <div className="nx-page-inner">
        <section className="about-hero">
          <div>
            <h1 className="page-title">MCP Nexus</h1>
            <p className="page-intro">{t('workspace.aboutIntro')}</p>
            <Link href="/chat" className="nx-primary action-link">{t('about.goToChat')}<ArrowRight size={17} aria-hidden /></Link>
          </div>
          <AnalysisGraphic />
        </section>
        <section className="about-section">
          <h2>{t('about.projectTitle')}</h2>
          <div>
            <p>{t('about.projectLead')} <strong>{t('about.projectMcp')}</strong> {t('about.projectTail')}</p>
            <ul>{['sourceExternal', 'sourceClient', 'sourceServer'].map(key => <li key={key}>{t('about.' + key)}</li>)}</ul>
            <div className="flex flex-wrap gap-4">
              <a className="text-link" href="https://github.com/hirurg-lybitel/MCP-Nexus" target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={15} aria-hidden /></a>
              <a className="text-link" href="https://github.com/hirurg-lybitel/MCP-Nexus#readme" target="_blank" rel="noreferrer">README <ArrowUpRight size={15} aria-hidden /></a>
            </div>
          </div>
        </section>
        <details className="nx-disclosure"><summary>{t('about.stackTitle')}</summary>
          <ul>{['stackNext','stackTs','stackTurbo','stackPnpm','stackTailwind'].map(key => <li key={key}>{t('about.' + key)}</li>)}</ul>
        </details>
      </div>
    </div>
  );
}
