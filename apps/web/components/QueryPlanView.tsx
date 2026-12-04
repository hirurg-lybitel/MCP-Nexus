'use client';

import { useId, useState } from 'react';
import { ChevronDown, Circle, CircleAlert, CircleCheck, ListTodo, Loader2 } from 'lucide-react';
import type { ExecutionStep } from '@/types';
import { toolLabel } from '@/lib/chat/tool-presentation';
import { useTranslations } from '@/lib/i18n/use-translations';

interface PlanStep {
  id?: string;
  label: string;
  tool?: string;
  status?: ExecutionStep['status'];
}

const stepPresentation = {
  pending: { icon: Circle, color: 'text-slate-400' },
  running: { icon: Loader2, color: 'text-blue-300 motion-safe:animate-spin' },
  completed: { icon: CircleCheck, color: 'text-slate-300' },
  error: { icon: CircleAlert, color: 'text-rose-300' },
};

export default function QueryPlanView({ steps }: { steps: readonly PlanStep[] }) {
  const [expanded, setExpanded] = useState(true);
  const listId = useId();
  const { t } = useTranslations();

  if (steps.length === 0) {
    return null;
  }

  const completed = steps.filter((step) => step.status === 'completed').length;

  return (
    <div className="chat-plan-card w-full min-w-0 overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={listId}
        className="chat-plan-toggle flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-white/5 sm:px-4"
      >
        <ListTodo aria-hidden="true" size={16} className="shrink-0 text-slate-300" />
        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-100 [overflow-wrap:anywhere]">
          {t('plan.title')}
        </span>
        <span className="max-w-1/2 text-right text-xs tabular-nums text-slate-300">
          {t('plan.progress', { completed, total: steps.length })}
        </span>
        <ChevronDown
          aria-hidden="true"
          size={16}
          className={`shrink-0 text-slate-400 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      <div id={listId} className="plan-steps" data-open={expanded} inert={!expanded} aria-hidden={!expanded}>
        <div className="min-h-0 overflow-hidden">
          <ul className="space-y-0.5 border-t border-(--chat-plan-edge) px-2 py-2 sm:px-3">
            {steps.map((step, index) => {
              const status = step.status ?? 'pending';
              const { icon: Icon, color } = stepPresentation[status];
              const active = status === 'running';
              const tool = step.tool?.replace(/^functions\./i, '');
              const label = step.label?.trim() || (tool ? toolLabel(tool, t) : t('plan.step'));

              return (
                <li
                  key={step.id ?? index}
                  className={`flex min-w-0 items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm leading-5 ${active ? 'bg-blue-400/10 text-slate-100' : 'text-slate-300'}`}
                >
                  <Icon aria-hidden="true" size={16} strokeWidth={1.75} className={`mt-0.5 shrink-0 ${color}`} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="sr-only">{t(`plan.status.${status}`)}{' '}</span>
                    {label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
