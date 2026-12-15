import type { ChatCompletion } from 'openai/resources';

/** Match the browser's retry decision when the provider returns HTTP 200 without an answer. */
export function usableModelChoice(choice: ChatCompletion.Choice | undefined): choice is ChatCompletion.Choice {
  const message = choice?.message;
  return Boolean(message && (message.tool_calls?.length || choice?.finish_reason === 'content_filter' ||
    (typeof message.content === 'string' && message.content.trim())));
}
