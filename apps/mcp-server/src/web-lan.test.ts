import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request, type RequestListener } from 'node:http';
import { BlockList, type AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { webLanHandler } from './web-lan.js';

const authority = '192.0.2.10:4004';
const apiKey = 'test-key';
const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded', Origin: `https://${authority}` };

async function listen(handler: RequestListener) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: (server.address() as AddressInfo).port };
}

describe('LAN web gateway', () => {
  const allowedClients = new BlockList();
  let upstream: Awaited<ReturnType<typeof listen>>;
  let gateway: Awaited<ReturnType<typeof listen>>;
  let deniedGateway: Awaited<ReturnType<typeof listen>>;

  before(async () => {
    allowedClients.addSubnet('127.0.0.1', 32);
    upstream = await listen(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.end(JSON.stringify({
        authorized: req.headers.authorization === `Bearer ${apiKey}`,
        forwardedFor: req.headers['x-forwarded-for'],
        proto: req.headers['x-forwarded-proto'],
        cookieForwarded: Boolean(req.headers.cookie),
        path: req.url,
        body,
      }));
    });
    gateway = await listen(webLanHandler({ authority, allowedClients, port: upstream.port, apiKey }));
    deniedGateway = await listen(webLanHandler({
      authority, allowedClients: new BlockList(), port: upstream.port, apiKey,
    }));
  });

  after(async () => {
    await Promise.all([gateway, deniedGateway, upstream].map(async (item) => {
      if (item) await new Promise<void>((resolve) => item.server.close(() => resolve()));
    }));
  });

  function call({
    headers = {},
    port = gateway.port,
    path = '/api/openai',
    method = 'POST',
    body = method === 'POST' ? '{"query":"test"}' : '',
  }: { headers?: Record<string, string>; port?: number; path?: string; method?: string; body?: string } = {}) {
    return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1',
        port,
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
        cookieForwarded: false, path: '/api/openai', body: '{"query":"test"}',
      });
    }

    const logout = await call({ path: '/logout', headers: { ...formHeaders, Cookie } });
    assert.equal(logout.status, 303);
    assert.equal(logout.headers.location, '/login');
    assert.match(String(logout.headers['set-cookie']), /Max-Age=0/);
    assert.equal((await call({ headers: { Cookie } })).status, 401);
  });

  it('rejects unauthorized peers, host names and cross-origin requests even with the key', async () => {
    const Authorization = `Bearer ${apiKey}`;
    assert.equal((await call({ headers: { Authorization }, port: deniedGateway.port })).status, 403);
    assert.equal((await call({ headers: { Authorization, Host: 'wrong.example:4004' } })).status, 403);
    assert.equal((await call({ headers: { Authorization, Origin: 'https://wrong.example' } })).status, 403);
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
