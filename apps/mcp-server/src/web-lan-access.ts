import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthFailureLimiter, loadAuthRateLimitOptions, validateMcpApiKey } from './auth.js';

const sessionCookieName = '__Host-mcp_nexus_session';
const cookieAttributes = 'Path=/; Secure; HttpOnly; SameSite=Strict';
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const pagePaths = new Set(['/chat', '/settings', '/about']);
const noCache = { 'Cache-Control': 'no-store' };

const copy = {
  en: { title: 'Sign in', button: 'Open web chat', invalid: 'This access key did not match.' },
  ru: { title: 'Вход', button: 'Открыть веб-чат', invalid: 'Ключ доступа не подошёл.' },
  be: { title: 'Уваход', button: 'Адкрыць вэб-чат', invalid: 'Ключ доступу не падышоў.' },
};

function redirect(res: ServerResponse, path: string, cookie?: string) {
  res.writeHead(303, {
    ...noCache, Location: path, ...(cookie ? { 'Set-Cookie': cookie } : {}),
  }).end();
}

function loginPage(req: IncomingMessage, res: ServerResponse, next: string, invalid = false) {
  const requested = req.headers['accept-language']?.slice(0, 2).toLowerCase();
  const lang = requested === 'ru' || requested === 'be' ? requested : 'en';
  const text = copy[lang];
  res.writeHead(invalid ? 401 : 200, {
    ...noCache,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  }).end(`<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text.title} · MCP Nexus</title>
<style>
  :root { color-scheme: dark; font-family: system-ui, sans-serif; background: #080f1c; color: #f1f5f9; }
  * { box-sizing: border-box; }
  body { min-height: 100dvh; margin: 0; display: grid; place-items: center; padding: 1.25rem; }
  main { width: min(100%, 26rem); padding: clamp(1.25rem, 5vw, 2rem); background: #111a2b; border: 1px solid #29374e; border-radius: .875rem; }
  p { margin: 0; color: #adbbce; }
  h1 { margin: .55rem 0 1.5rem; font-size: 1.85rem; line-height: 1.15; }
  form { display: grid; gap: .75rem; }
  label { font-size: .92rem; font-weight: 600; }
  input, button { width: 100%; min-height: 2.85rem; border-radius: .5rem; padding: .6rem .75rem; font: inherit; }
  input { color: inherit; background: #0a1322; border: 1px solid #3c4d67; }
  button { color: #fff; background: #2563eb; border: 0; font-weight: 650; cursor: pointer; }
  button:hover { background: #1d4ed8; }
  :focus-visible { outline: 2px solid #93c5fd; outline-offset: 3px; }
  [role="alert"] { color: #fca5a5; font-size: .9rem; }
</style>
<main>
  <p>MCP Nexus</p>
  <h1>${text.title}</h1>
  <form method="post" action="/login">
    <input type="hidden" name="next" value="${next}">
    <label for="key">MCP Access Key</label>
    <input id="key" name="key" type="password" maxlength="512" required autofocus autocomplete="current-password">
    ${invalid ? `<p role="alert">${text.invalid}</p>` : ''}
    <button type="submit">${text.button}</button>
  </form>
</main>
</html>`);
}

async function readLogin(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return undefined;
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > 2048) return undefined;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function nextPage(candidate: string | null, fallback = '/chat') {
  return candidate && pagePaths.has(candidate) ? candidate : fallback;
}

export function createLanWebAccess(apiKey: string, origin: string) {
  const limiter = new AuthFailureLimiter(loadAuthRateLimitOptions());
  const sessions = new Map<string, number>();

  return async (req: IncomingMessage, res: ServerResponse, client: string): Promise<boolean> => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', origin);
      if (url.origin !== origin) throw new Error('Invalid request target');
    } catch {
      res.writeHead(400, noCache).end('Invalid request target');
      return false;
    }

    const cookie = req.headers.cookie?.split(';').map((field) => field.trim())
      .find((field) => field.startsWith(`${sessionCookieName}=`))?.slice(sessionCookieName.length + 1);
    const now = Date.now();
    const hasSession = Boolean(cookie && (sessions.get(cookie) ?? 0) > now);
    if (cookie && !hasSession) sessions.delete(cookie);

    if (url.pathname === '/login' && req.method === 'GET') {
      const next = nextPage(url.searchParams.get('next'));
      if (hasSession) redirect(res, next);
      else loginPage(req, res, next);
      return false;
    }
    if (url.pathname === '/logout' && req.method === 'POST') {
      if (cookie) sessions.delete(cookie);
      redirect(res, '/login', `${sessionCookieName}=; Max-Age=0; ${cookieAttributes}`);
      return false;
    }

    if (limiter.isLocked(client)) {
      res.writeHead(429, { ...noCache, 'Retry-After': '60' }).end('Too many failed sign-in attempts');
      return false;
    }

    if (url.pathname === '/login' && req.method === 'POST') {
      const form = await readLogin(req).catch(() => undefined);
      if (!form) {
        res.writeHead(400, noCache).end('Invalid sign-in request');
        return false;
      }

      const next = nextPage(form.get('next'));
      if (!validateMcpApiKey(form.get('key')?.trim(), apiKey)) {
        limiter.recordFailure(client);
        loginPage(req, res, next, true);
        return false;
      }
      limiter.recordSuccess(client);
      if (cookie) sessions.delete(cookie);
      const issuedAt = Date.now();
      for (const [id, expiry] of sessions) {
        if (expiry <= issuedAt) sessions.delete(id);
      }
      const session = randomBytes(32).toString('base64url');
      sessions.set(session, issuedAt + sessionLifetimeMs);
      redirect(res, next, `${sessionCookieName}=${session}; ${cookieAttributes}`);
      return false;
    }

    const authorization = req.headers.authorization;
    const keyHeader = req.headers['x-api-key'];
    const key = authorization?.startsWith('Bearer ')
      ? authorization.slice(7)
      : typeof keyHeader === 'string' ? keyHeader : undefined;
    if (hasSession || validateMcpApiKey(key, apiKey)) {
      limiter.recordSuccess(client);
      return true;
    }

    if (key !== undefined) limiter.recordFailure(client);
    if (req.method === 'GET' && (url.pathname === '/' || pagePaths.has(url.pathname))) {
      redirect(res, `/login?next=${encodeURIComponent(nextPage(url.pathname))}`);
    } else {
      res.writeHead(401, {
        ...noCache, 'Content-Type': 'application/json', 'X-MCP-Login-Required': '1',
      }).end(JSON.stringify({ error: 'Sign in to MCP Nexus', signInUrl: '/login' }));
    }
    return false;
  };
}
