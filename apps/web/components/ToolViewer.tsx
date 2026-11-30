'use client';

import { Tool } from "@/types";
import { X, Zap } from "lucide-react";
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

  return (
    <Modal open={Boolean(tool)} onClose={onClose} label={tool?.name ?? t('tools.title')} className="fixed inset-0 m-auto w-md max-w-[calc(100%-2rem)] rounded-xl border border-gray-700 bg-gray-800 shadow-xl">
      {tool && <div className="flex max-h-[85dvh] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 p-4 border-b border-gray-700">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-yellow-500" />
            <h2 className="break-all text-lg font-bold text-white">
              {tool.name}
            </h2>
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
          <div>
            <h3 className="text-sm font-semibold text-gray-300 mb-2">
              {t('tools.description')}
            </h3>
            <p className="text-sm text-gray-300">
              {tool.description}
            </p>
          </div>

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
