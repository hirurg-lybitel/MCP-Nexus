'use client';

import { Tool } from "@/types";


import { useTranslations } from "@/lib/i18n/use-translations";

function SchemaViewer({ schema }: { schema: Record<string, unknown> }) {
  const { t } = useTranslations();
  const properties = schema.properties as Record<string, { type?: string; description?: string }> || {};
  const required = schema.required as string[] || [];

  return (
    <div className="space-y-3 text-xs">
      {Object.entries(properties).length === 0 ? (
        <p className="text-gray-400 italic">{t('tools.noParameters')}</p>
      ) : (
        <div className="space-y-2">
          {Object.entries(properties).map(([key, prop]) => (
            <div key={key} className="rounded-lg border border-slate-400/10 bg-slate-400/5 px-3 py-2.5 space-y-1">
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


export default function ToolViewer({ tool }: { tool: Tool }) {
  const { t } = useTranslations();
  const summaryKey = 'tools.summaries.' + tool.name;
  const translated = t(summaryKey);
  const description = translated === summaryKey ? tool.description : translated;

  return (
    <div className="tool-detail">
      <code className="break-all text-xs text-gray-400">{tool.name}</code>
      {description && <p className="my-4 text-sm leading-relaxed">{description}</p>}
      <h3 className="mb-2 font-semibold">{t('tools.parameters')}</h3>
      <SchemaViewer schema={tool.inputSchema} />
    </div>
  );
}
