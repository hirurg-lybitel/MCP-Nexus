import { GPT_MODEL_GENERAL, GPT_PROXY_URL } from '@/constants';
import { modelErrorReporter } from '@/lib/chat/model-error-log';
import { usableModelChoice } from '@/lib/chat/model-choice';
import {
  checkRateLimit,
  getClientRateLimitKey,
  isManagedLanWebRequest,
  validateClientMcpAuth,
} from '@/lib/mcp/auth';
import { NextResponse } from 'next/server';

/** Agent turns call the proxy many times (tool loop); allow burst per minute. */
const RATE_LIMIT_MAX = 120;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export async function POST(request: Request) {
  const report = modelErrorReporter(request);
  const rateLimitKey = `openai-proxy:${getClientRateLimitKey(request)}`;
  if (!checkRateLimit(rateLimitKey, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)) {
    await report('rate_limit', 429);
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const access = validateClientMcpAuth(request.headers.get('authorization'), request.headers.get('x-api-key'));
  if (!access.ok) {
    await report('mcp_auth', access.status);
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const openaiApiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openaiApiKey) {
    await report('missing_model_key', 503);
    return NextResponse.json(
      { error: 'OpenAI not configured on server' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    await report('invalid_request', 400);
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    await report('invalid_request', 400);
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const { messages, tools, tool_choice } = body as Record<string, unknown>;
  if (tool_choice !== undefined && (!tool_choice || typeof tool_choice !== 'object' ||
      !('type' in tool_choice) || tool_choice.type !== 'function' || !('function' in tool_choice) ||
      !tool_choice.function || typeof tool_choice.function !== 'object' || !('name' in tool_choice.function) ||
      typeof tool_choice.function.name !== 'string' || !Array.isArray(tools) ||
      !tools.some(t => t?.type === 'function' && t.function?.name === (tool_choice.function as { name: string }).name))) {
    await report('invalid_request', 400);
    return NextResponse.json({ error: 'Requested function is not in the tool list' }, { status: 400 });
  }
  const params = { ...GPT_MODEL_GENERAL, messages, tools, tool_choice };
  const project = process.env.OPENAI_PROJECT_KEY?.trim();
  const proxyKey = !isManagedLanWebRequest(request) && process.env.OPENAI_SECURITY_KEY?.trim();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (!proxyKey) {
    headers.set('Authorization', 'Bearer ' + openaiApiKey);
    if (project?.startsWith('proj_')) headers.set('OpenAI-Project', project);
  }

  const provider = proxyKey ? 'proxy' : 'openai';
  let upstream: Response | undefined;
  let bytes: ArrayBuffer;
  try {
    upstream = await fetch(proxyKey ? GPT_PROXY_URL : 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(proxyKey
        ? { ...params, security_key: proxyKey, openai_api_key: openaiApiKey, ...(project ? { project } : {}) }
        : params),
      signal: request.signal,
    });
    // Chat Completions here is non-streaming. A reset can also happen after the headers arrive.
    bytes = await upstream.arrayBuffer();
  } catch (error) {
    const failure = error as { name?: string; cause?: { code?: string }; code?: string } | null;
    const code = failure?.cause?.code ?? failure?.code;
    const aborted = request.signal.aborted || failure?.name === 'AbortError';
    const timeout = failure?.name === 'TimeoutError' || code === 'ETIMEDOUT' ||
      (typeof code === 'string' && code.endsWith('_TIMEOUT'));
    const status = aborted ? 499 : timeout ? 504 : 502;
    await report(aborted ? 'aborted' : timeout ? 'timeout' : 'network', status, { provider, upstream, code });
    return NextResponse.json({ error: 'Model request failed' }, { status });
  }

  let result;
  try {
    result = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    // Gateways can return HTML or an empty body on errors. Preserve the HTTP status.
  }
  const details = { provider, upstream, code: result?.error?.code ?? result?.error?.type } as const;
  if (upstream.status === 401 || upstream.status === 403) {
    await report('upstream_auth', 502, details);
    return NextResponse.json({ error: 'Server model credentials were rejected' }, { status: 502 });
  }
  if (!upstream.ok) {
    await report('upstream_http', upstream.status, details);
  } else if (result === undefined) {
    await report('invalid_json', upstream.status, details);
  } else if (!usableModelChoice(result?.choices?.[0])) {
    await report('empty_response', upstream.status, details);
  }
  return new Response(upstream.body === null ? null : bytes, {
    status: upstream.status,
    headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' },
  });
}
