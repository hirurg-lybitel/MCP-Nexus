'use client';

import { Tool } from "@/types";
import { X } from "lucide-react";
import { toolPresentation } from '@/lib/chat/tool-presentation';
import Modal from "./basic/Modal";
import { useTranslations } from "@/lib/i18n/use-translations";

function SchemaViewer({ schema }: { schema: Record<string, unknown> }) {
  const { t } = useTranslations();
  const properties = schema.properties as Record<string, any> || {};
  const required = schema.required as string[] || [];

  return (
    <div className="space-y-3 text-xs">
      {Object.entries(properties).length === 0 ? (
        <p className="text-gray-400 italic">{t('tools.noParameters')}</p>
      ) : (
        <div className="space-y-2">
          {Object.entries(properties).map(([key, prop]) => (
            <div key={key} className="bg-gray-700/50 rounded p-2 space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-blue-300">{key}</span>
                <span className="text-gray-400">
                  {prop.type}
                </span>
                {required.includes(key) && (
                  <span className="px-1.5 py-0.5 bg-red-900/50 text-red-300 rounded text-xs">
                    {t('tools.required')}
                  </span>
                )}
              </div>
              {prop.description && (
                <p className="text-gray-300">{prop.description}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


export default function ToolViewer({ tool, onClose }: { tool: Tool | null, onClose: () => void }) {
  const { t } = useTranslations();
  const { Icon, label } = toolPresentation(tool?.name ?? '', t, tool?.title);
  const summaryKey = 'tools.summaries.' + tool?.name;
  const translated = tool ? t(summaryKey) : '';
  const description = translated === summaryKey ? tool?.description : translated;

  return (
    <Modal open={Boolean(tool)} onClose={onClose} label={label || t('tools.title')} className="fixed inset-0 m-auto w-md max-w-[calc(100%-2rem)] rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
      {tool && <div className="flex max-h-[85dvh] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 p-4 border-b border-gray-700">
          <div className="flex min-w-0 items-center gap-3">
            <Icon className="size-5 shrink-0 text-blue-300" aria-hidden />
            <div className="min-w-0">
              <h2 className="break-words text-lg font-semibold text-slate-50">{label}</h2>
              <code className="break-all text-xs text-slate-400">{tool.name}</code>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('tools.close')}
            className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-gray-700"
          >
            <X className="size-5 text-gray-300" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {description && <div>
            <h3 className="text-sm font-semibold text-gray-300 mb-2">
              {t('tools.description')}
            </h3>
            <p className="text-sm text-gray-300">
              {description}
            </p>
          </div>}

          <div>
            <h3 className="text-sm font-semibold text-gray-300 mb-2">
              {t('tools.parameters')}
            </h3>
            <SchemaViewer schema={tool.inputSchema} />
          </div>
        </div>

      </div>}
    </Modal>
  );
}
