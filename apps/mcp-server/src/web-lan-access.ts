import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthFailureLimiter, loadAuthRateLimitOptions, validateMcpApiKey } from './auth.js';

const sessionCookieName = '__Host-mcp_nexus_session';
const cookieAttributes = 'Path=/; Secure; HttpOnly; SameSite=Strict';
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const pagePaths = new Set(['/chat', '/settings', '/about']);
const noCache = { 'Cache-Control': 'no-store' };

const copy = {
  en: { key: 'MCP Access Key', title: 'Sign in', button: 'Open web chat', invalid: 'This access key did not match.' },
  ru: { key: 'Ключ доступа MCP', title: 'Вход', button: 'Открыть веб-чат', invalid: 'Ключ доступа не подошёл.' },
  be: { key: 'Ключ доступу MCP', title: 'Уваход', button: 'Адкрыць вэб-чат', invalid: 'Ключ доступу не падышоў.' },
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
  :root { color-scheme: dark; font-family: system-ui, sans-serif; background: #101719; color: #eff4ee; }
  * { box-sizing: border-box; }
  body { min-height: 100dvh; margin: 0; display: grid; place-items: center; background: radial-gradient(ellipse at 60% 20%, #1a2a27, transparent 65%); padding: 1.25rem; }
  main { width: min(100%, 26rem); padding: clamp(1.25rem, 5vw, 2rem); background: #192325; border: 1px solid #354345; border-radius: 1.25rem; box-shadow: 0 22px 65px #0003; }
  p { margin: 0; color: #a9b9b6; }
  h1 { letter-spacing: -.04em; margin: .75rem 0 1.5rem; font-size: 2.4rem; line-height: 1.15; }
  .brand { display: flex; align-items: center; gap: .6rem; font-weight: 600; }
  .brand svg { width: 1.5rem; height: 1.5rem; fill: #9ae2ca; }
  form { display: grid; gap: .75rem; }
  label { font-size: .92rem; font-weight: 600; }
  input, button { width: 100%; min-height: 2.85rem; border-radius: .5rem; padding: .6rem .75rem; font: inherit; }
  input { color: inherit; background: #101819; border: 1px solid #465957; }
  button { color: #122a22; background: #9ae2ca; border: 0; font-weight: 650; cursor: pointer; }
  button:hover { background: #b2efd9; }
  :focus-visible { outline: 2px solid #9ae2ca; outline-offset: 3px; }
  [role="alert"] { color: #fca5a5; font-size: .9rem; }
</style>
<main>
  <p class="brand"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.688 2.343a2.588 2.588 0 00-3.61 0l-9.626 9.44a.863.863 0 01-1.203 0 .823.823 0 010-1.18l9.626-9.44a4.313 4.313 0 016.016 0 4.116 4.116 0 011.204 3.54 4.3 4.3 0 013.609 1.18l.05.05a4.115 4.115 0 010 5.9l-8.706 8.537a.274.274 0 000 .393l1.788 1.754a.823.823 0 010 1.18.863.863 0 01-1.203 0l-1.788-1.753a1.92 1.92 0 010-2.754l8.706-8.538a2.47 2.47 0 000-3.54l-.05-.049a2.588 2.588 0 00-3.607-.003l-7.172 7.034-.002.002-.098.097a.863.863 0 01-1.204 0 .823.823 0 010-1.18l7.273-7.133a2.47 2.47 0 00-.003-3.537z"></path><path d="M14.485 4.703a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a4.115 4.115 0 000 5.9 4.314 4.314 0 006.016 0l7.12-6.982a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a2.588 2.588 0 01-3.61 0 2.47 2.47 0 010-3.54l7.12-6.982z"></path></svg>MCP Nexus</p>
  <h1>${text.title}</h1>
  <form method="post" action="/login">
    <input type="hidden" name="next" value="${next}">
    <label for="key">${text.key}</label>
    <input id="key" name="key" type="password" maxlength="512" required ${invalid ? 'aria-invalid="true" aria-describedby="key-error"' : ''} autofocus autocomplete="current-password">
    ${invalid ? `<p role="alert" id="key-error">${text.invalid}</p>` : ''}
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
