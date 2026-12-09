import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { readPublicOrigin } from './gateway-origin.js';
import { webLanHandler } from './web-lan.js';

const authority = '192.0.2.10:4004';
const publicOrigin = new URL('https://nexus.example');
const apiKey = 'test-key';
const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded', Origin: `https://${authority}` };

async function listen(handler: RequestListener) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: (server.address() as AddressInfo).port };
}

describe('LAN web gateway', () => {
  let upstream: Awaited<ReturnType<typeof listen>>;
  let gateway: Awaited<ReturnType<typeof listen>>;

  before(async () => {
    upstream = await listen(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.end(JSON.stringify({
        authorized: req.headers.authorization === `Bearer ${apiKey}`,
        forwardedFor: req.headers['x-forwarded-for'],
        proto: req.headers['x-forwarded-proto'],
        host: req.headers.host,
        forwardedHost: req.headers['x-forwarded-host'],
        forwardedPort: req.headers['x-forwarded-port'],
        cookieForwarded: Boolean(req.headers.cookie),
        path: req.url,
        body,
      }));
    });
    gateway = await listen(webLanHandler({
      localOrigin: new URL(`https://${authority}`), publicOrigin, port: upstream.port, apiKey,
    }));
  });

  after(async () => {
    await Promise.all([gateway, upstream].map(async (item) => {
      if (item) await new Promise<void>((resolve) => item.server.close(() => resolve()));
    }));
  });

  function call({
    headers = {},
    path = '/api/openai',
    method = 'POST',
    body = method === 'POST' ? '{"query":"test"}' : '',
  }: { headers?: Record<string, string>; path?: string; method?: string; body?: string } = {}) {
    return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1',
        port: gateway.port,
        method,
        path,
        headers: { Host: authority, ...headers },
      }, async (res) => {
        let responseBody = '';
        for await (const chunk of res) responseBody += chunk;
        resolve({ status: res.statusCode!, headers: res.headers, body: responseBody });
      });
      req.on('error', reject);
      req.end(body);
    });
  }

  it('redirects signed-out browsers and rejects anonymous API calls without a Basic challenge', async () => {
    const page = await call({ method: 'GET', path: '/settings' });
    assert.equal(page.status, 303);
    assert.equal(page.headers.location, '/login?next=%2Fsettings');
    const login = await call({ method: 'GET', path: '/login?next=%2Fsettings' });
    assert.equal(login.status, 200);
    assert.match(login.body, /MCP Access Key/);
    assert.match(login.body, /name="next" value="\/settings"/);
    const anonymous = await call();
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.headers['www-authenticate'], undefined);
    assert.equal(anonymous.headers['x-mcp-login-required'], '1');
    assert.equal((await call({ headers: { Authorization: 'Bearer wrong-key' } })).status, 401);
    const rejected = await call({ path: '/login', headers: formHeaders, body: 'key=wrong' });
    assert.equal(rejected.status, 401);
    assert.equal(rejected.headers['set-cookie'], undefined);
  });

  it('opens a protected session and forwards it or a Bearer token without trusting client headers', async () => {
    const login = await call({ path: '/login', headers: formHeaders, body: `key=${apiKey}&next=%2Fsettings` });
    assert.equal(login.status, 303);
    assert.equal(login.headers.location, '/settings');
    const setCookie = (login.headers['set-cookie'] as string[])[0]!;
    assert.match(setCookie, /^__Host-mcp_nexus_session=/);
    assert.match(setCookie, /Path=\/; Secure; HttpOnly; SameSite=Strict/);
    assert.doesNotMatch(setCookie, new RegExp(apiKey));
    const Cookie = setCookie.split(';')[0]!;
    const authenticatedHeaders: Array<Record<string, string>> = [{ Cookie }, { Authorization: `Bearer ${apiKey}` }];
    for (const headers of authenticatedHeaders) {
      const result = await call({ headers: { ...headers, 'X-Forwarded-For': '203.0.113.1' } });
      assert.equal(result.status, 200);
      assert.equal(result.headers['cache-control'], 'private, no-store');
      assert.deepEqual(JSON.parse(result.body), {
        authorized: true, forwardedFor: '127.0.0.1', proto: 'https',
        host: authority, forwardedHost: authority, forwardedPort: '4004',
        cookieForwarded: false, path: '/api/openai', body: '{"query":"test"}',
      });
    }

    const logout = await call({ path: '/logout', headers: { ...formHeaders, Cookie } });
    assert.equal(logout.status, 303);
    assert.equal(logout.headers.location, '/login');
    assert.match(String(logout.headers['set-cookie']), /Max-Age=0/);
    assert.equal((await call({ headers: { Cookie } })).status, 401);
  });

  it('authenticates API clients by key independently of the Host header', async () => {
    const headers = { Host: 'proxy.example' };
    assert.equal((await call({ headers })).status, 401);
    assert.equal((await call({ headers: { ...headers, Authorization: 'Bearer invalid' } })).status, 401);
    assert.equal((await call({ headers: { ...headers, Authorization: `Bearer ${apiKey}` } })).status, 200);
  });

  it('logs in on the public domain and forwards its HTTPS authority for the session', async () => {
    const login = await call({
      path: '/login', headers: { ...formHeaders, Host: publicOrigin.host, Origin: publicOrigin.origin },
      body: `key=${apiKey}`,
    });
    assert.equal(login.status, 303);
    const Cookie = (login.headers['set-cookie'] as string[])[0]!.split(';')[0]!;
    const session = await call({
      method: 'GET', path: '/chat',
      headers: { Host: publicOrigin.host, Cookie, 'X-Forwarded-Host': 'other.example' },
    });
    assert.equal(session.status, 200);
    const forwarded = JSON.parse(session.body);
    assert.equal(forwarded.host, publicOrigin.host);
    assert.equal(forwarded.forwardedHost, publicOrigin.host);
    assert.equal(forwarded.forwardedPort, '443');
  });

  it('rejects unknown browser origins even with a matching Host and a valid key', async () => {
    const Authorization = `Bearer ${apiKey}`;
    assert.equal((await call({ headers: { Authorization, Host: 'wrong.example', Origin: 'https://wrong.example' } })).status, 403);
    const crossOrigin = await call({
      path: '/login', headers: { ...formHeaders, Origin: 'https://wrong.example' }, body: `key=${apiKey}`,
    });
    assert.equal(crossOrigin.status, 403);
  });

  it('keeps post-login redirects on the web chat', async () => {
    const login = await call({
      path: '/login', headers: formHeaders, body: `key=${apiKey}&next=%2F%2Fwrong.example`,
    });
    assert.equal(login.status, 303);
    assert.equal(login.headers.location, '/chat');
  });
});

describe('MCP_PUBLIC_ORIGIN', () => {
  it('accepts a single HTTPS origin including an optional port', () => {
    assert.equal(readPublicOrigin(undefined), undefined);
    assert.equal(readPublicOrigin(' https://nexus.example:8443/ ')?.origin, 'https://nexus.example:8443');
    for (const value of ['http://nexus.example', 'https://*.example', 'https://nexus.example/chat', 'https://name@nexus.example']) {
      assert.throws(() => readPublicOrigin(value));
    }
  });
});
