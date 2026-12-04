import { GPT_MODEL_GENERAL, GPT_PROXY_URL } from '@/constants';
import {
  checkRateLimit,
  getClientRateLimitKey,
  isManagedLanWebRequest,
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

  const payload = body as Record<string, unknown>;
  if (isManagedLanWebRequest(request)) {
    const project = process.env.OPENAI_PROJECT_KEY?.trim();
    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openaiApiKey}`,
        ...(project?.startsWith('proj_') ? { 'OpenAI-Project': project } : {}),
      },
      body: JSON.stringify({
        ...GPT_MODEL_GENERAL,
        messages: payload.messages,
        tools: payload.tools,
      }),
      signal: request.signal,
    });
    if (upstream.status === 401 || upstream.status === 403) {
      return NextResponse.json({ error: 'Server OpenAI credentials were rejected' }, { status: 502 });
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' },
    });
  }

  const securityKey =
    typeof payload.security_key === 'string' ? payload.security_key.trim() : '';

  if (!securityKey) {
    return NextResponse.json({ error: 'security_key is required' }, { status: 400 });
  }

  const project = process.env.OPENAI_PROJECT_KEY?.trim();
  const { security_key: _securityKey, ...chatParams } = payload;

  const upstream = await fetch(GPT_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...chatParams,
      security_key: securityKey,
      openai_api_key: openaiApiKey,
      ...(project ? { project } : {}),
    }),
    signal: request.signal,
  });

  const contentType = upstream.headers.get('content-type');
  const responseHeaders = new Headers();
  if (contentType) {
    responseHeaders.set('content-type', contentType);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
