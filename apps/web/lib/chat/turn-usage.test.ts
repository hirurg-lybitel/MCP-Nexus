import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TurnUsageAccumulator, parseApiUsage } from './turn-usage';
import { formatTurnUsageValues } from '@/components/TurnUsageFooter';

describe('parseApiUsage', () => {
  it('parses OpenAI usage object', () => {
    assert.deepEqual(
      parseApiUsage({
        prompt_tokens: 100,
        completion_tokens: 20,
        total_tokens: 120,
      }),
      {
        promptTokens: 100,
        completionTokens: 20,
        totalTokens: 120,
      }
    );
  });

  it('parses cached token details', () => {
    assert.deepEqual(
      parseApiUsage({
        prompt_tokens: 200,
        completion_tokens: 10,
        total_tokens: 210,
        prompt_tokens_details: { cached_tokens: 50 },
      }),
      {
        promptTokens: 200,
        completionTokens: 10,
        totalTokens: 210,
        cachedTokens: 50,
      }
    );
  });
});

describe('TurnUsageAccumulator', () => {
  it('prices Luna cache writes and long context separately for each model call', () => {
    const acc = new TurnUsageAccumulator();
    for (const prompt_tokens of [272_000, 273_000]) {
      acc.recordApiUsage({
        prompt_tokens,
        completion_tokens: 2000,
        prompt_tokens_details: { cached_tokens: 100_000, cache_write_tokens: 50_000 },
      }, 'gpt-6-luna');
    }
    const meta = acc.build('gpt-6-luna');
    const first = (122_000 * 0.1 + 100_000 * 0.01 + 50_000 * 0.125 + 2000 * 0.5) / 1e6;
    const second = ((123_000 * 0.1 + 100_000 * 0.01 + 50_000 * 0.125) * 2 + 2000 * 0.5 * 1.5) / 1e6;
    assert.ok(Math.abs(meta.estimatedCostUsd - (first + second)) < 1e-12);
    assert.equal(meta.usage.cacheWriteTokens, 100_000);
  });

  it('sums usage across LLM rounds and counts tools', () => {
    const acc = new TurnUsageAccumulator();

    acc.recordApiUsage(
      { prompt_tokens: 1000, completion_tokens: 50, total_tokens: 1050 },
      'gpt-4.1-mini'
    );
    acc.recordApiUsage(
      { prompt_tokens: 2000, completion_tokens: 100, total_tokens: 2100 },
      'gpt-4.1-mini'
    );
    acc.recordToolCall('execute_sql');
    acc.recordToolCall('execute_sql');
    acc.recordToolCall('present_query_result');

    const meta = acc.build('gpt-4.1-mini');

    assert.equal(meta.usage.promptTokens, 3000);
    assert.equal(meta.usage.completionTokens, 150);
    assert.equal(meta.resources.llmRoundCount, 2);
    assert.equal(meta.resources.toolCallCount, 3);
    assert.equal(meta.resources.toolCallsByName.execute_sql, 2);
    assert.ok(meta.estimatedCostUsd > 0);
  });
});

describe('formatTurnUsageValues', () => {
  it('formats cost and token counts', () => {
    const values = formatTurnUsageValues({
      model: 'gpt-4.1-mini',
      usage: {
        promptTokens: 3840,
        completionTokens: 210,
        totalTokens: 4050,
      },
      estimatedCostUsd: 0.0023,
      resources: {
        llmRoundCount: 2,
        toolCallCount: 3,
        toolCallsByName: {
          execute_sql: 2,
          present_query_result: 1,
        },
      },
      pricingNote: 'test',
    }, 'en-US');

    assert.deepEqual(values, { cost: '$0.0023', input: '3 840', output: '210' });
  });
});
