import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { accountingDemos } from './accounting-demos.js';

const localeArg = z.enum(['en', 'ru', 'by']).optional()
  .describe('UI language for the prompt text (en, ru, by)');

const productGroupPrompt = {
  en: 'Show the top 7 product groups, including the number of products in each group. Also add the percentage of products in each group relative to the total number of products in these groups.',
  ru: 'Покажи топ 7 групп товаров, включая количество товаров в каждой группе. Также покажи процент товаров в каждой группе относительно общего количества товаров в этих группах.',
  by: 'Пакажы топ 7 груп тавараў, уключаючы колькасць тавараў у кожнай групе. Таксама пакажы працэнт тавараў у кожнай групе адносна агульнай колькасці тавараў у гэтых групах.',
};

function userPrompt(text: string) {
  return { messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] };
}

export function registerFirebirdPrompts(server: McpServer) {
  server.registerPrompt('query_table_rows_prompt', {
    title: 'Product groups overview',
    description: 'Show the seven largest product groups with counts and shares.',
    argsSchema: z.object({ locale: localeArg }),
  }, ({ locale = 'en' }) => userPrompt(productGroupPrompt[locale]));

  server.registerPrompt('query_table_rows', {
    title: 'Query table rows',
    description: 'Fetch a small read-only sample from a table in the connected Gedemin database.',
    argsSchema: z.object({
      tableName: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_$]*$/)
        .describe('Firebird table name, e.g. GD_GOOD or GD_UNIT'),
      limit: z.string().trim().regex(/^[1-9]\d*$/).optional()
        .describe('Maximum rows to fetch (default 10, maximum 50)'),
      locale: localeArg,
    }),
  }, ({ tableName, limit, locale = 'en' }) => {
    const table = tableName.toUpperCase();
    const rows = limit === undefined ? 10 : Math.min(Number(limit), 50);
    const text = {
      en: `Show up to ${rows} rows from the Firebird table ${table}. Check its schema first and select only the relevant columns.`,
      ru: `Покажи до ${rows} строк из таблицы Firebird ${table}. Сначала проверь её структуру и выбери только нужные столбцы.`,
      by: `Пакажы да ${rows} радкоў з табліцы Firebird ${table}. Спачатку правер яе структуру і выберы толькі патрэбныя слупкі.`,
    };
    return userPrompt(text[locale]);
  });

  for (const demo of accountingDemos) {
    server.registerPrompt(demo.name, {
      title: demo.title,
      description: demo.description,
      argsSchema: z.object({ locale: localeArg }),
    }, ({ locale = 'en' }) => userPrompt(demo[locale]));
  }
}
