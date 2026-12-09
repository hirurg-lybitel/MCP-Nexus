import { projectToolResultForModel } from '@/lib/agent/agent-tool-projector';
import type { Message } from '@/types';

export interface ToolTokenCounts {
  arguments?: number;
  result?: number;
}

// Count the payload as ordinary text, even when it contains token delimiters.
// The public o200k_base vocabulary gives an estimate for Luna.
const ordinaryText = { disallowedSpecial: new Set<string>() };

export async function estimateToolTokens(args?: string, result?: string): Promise<ToolTokenCounts> {
  const { countTokens } = await import('gpt-tokenizer/encoding/o200k_base');
  return {
    arguments: args === undefined ? undefined : countTokens(args, ordinaryText),
    result: result === undefined ? undefined : countTokens(result, ordinaryText),
  };
}

export function estimateSavedToolTokens(message: Message) {
  const { toolName, toolInput, toolResult } = message;
  // These older cards kept a sanitized transcript, so the model payload is unknown.
  const canRestoreResult = toolName && toolName !== 'describe_table' && toolName !== 'execute_sql';
  return estimateToolTokens(
    JSON.stringify(toolInput),
    canRestoreResult && toolResult !== undefined ? projectToolResultForModel(toolName, toolResult) : undefined,
  );
}
