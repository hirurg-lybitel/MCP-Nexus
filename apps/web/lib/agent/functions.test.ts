import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { ChatCompletionFunctionTool } from 'openai/resources';
import { selectMcpToolsForQuestion } from './functions';

const tools: ChatCompletionFunctionTool[] = [
  'get_trial_balance', 'list_report_configs', 'run_report_config', 'find_account',
].map(name => ({ type: 'function', function: { name } }));

it('keeps the standard trial balance separate from saved configurations', () => {
  const actual = selectMcpToolsForQuestion('Построй привычную ОСВ за декабрь 2025', tools);
  assert.deepEqual(actual.map(tool => tool.function.name), ['get_trial_balance', 'find_account']);
});

it('keeps saved report tools for requests that refer to a configuration', () => {
  assert.equal(selectMcpToolsForQuestion('Запусти сохранённую конфигурацию стандартной ОСВ', tools), tools);
  assert.equal(selectMcpToolsForQuestion('Найди настройки отчётов для карты счёта и ОСВ', tools), tools);
});
