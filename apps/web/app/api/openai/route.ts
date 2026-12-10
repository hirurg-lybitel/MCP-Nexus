import { GPT_MODEL_GENERAL, GPT_PROXY_URL } from '@/constants';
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
  const rateLimitKey = `openai-proxy:${getClientRateLimitKey(request)}`;
  if (!checkRateLimit(rateLimitKey, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const access = validateClientMcpAuth(request.headers.get('authorization'), request.headers.get('x-api-key'));
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const openaiApiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openaiApiKey) {
    return NextResponse.json(
      { error: 'OpenAI not configured on server' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const { messages, tools, tool_choice } = body as Record<string, unknown>;
  if (tool_choice !== undefined && (!tool_choice || typeof tool_choice !== 'object' ||
      !('type' in tool_choice) || tool_choice.type !== 'function' || !('function' in tool_choice) ||
      !tool_choice.function || typeof tool_choice.function !== 'object' || !('name' in tool_choice.function) ||
      typeof tool_choice.function.name !== 'string' || !Array.isArray(tools) ||
      !tools.some(t => t?.type === 'function' && t.function?.name === (tool_choice.function as { name: string }).name))) {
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

  const upstream = await fetch(proxyKey ? GPT_PROXY_URL : 'https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify(proxyKey
      ? { ...params, security_key: proxyKey, openai_api_key: openaiApiKey, ...(project ? { project } : {}) }
      : params),
    signal: request.signal,
  });

  if (upstream.status === 401 || upstream.status === 403) {
    return NextResponse.json({ error: 'Server model credentials were rejected' }, { status: 502 });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' },
  });
}
