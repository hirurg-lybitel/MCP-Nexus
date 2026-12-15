import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { POST } from '@/app/api/openai/route';
import { GET as status } from '@/app/api/settings/mcp-auth-status/route';

const auth = { Authorization: 'Bearer test-mcp-key' };
const messages = [{ role: 'user', content: 'Hello' }];
const envKeys = [
  'MCP_API_KEY', 'MCP_LAN_WEB_PORT', 'OPENAI_API_KEY', 'OPENAI_PROJECT_KEY', 'OPENAI_SECURITY_KEY',
  'MODEL_ERROR_LOG_DIR', 'MODEL_ERROR_LOG_MAX_BYTES',
] as const;
const original = new Map(envKeys.map(key => [key, process.env[key]]));
let dir: string;
let log: string;

function events() {
  const contents = readFileSync(log, 'utf8');
  assert.ok(contents.endsWith('\n'));
  return contents.trimEnd().split('\n').map(line => JSON.parse(line));
}

function chatRequest(headers: Record<string, string>, extra = {}) {
  return new Request('http://localhost/api/openai', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, ...extra }),
  });
}

describe('server-configured model access', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nexus-model-test-'));
    log = join(dir, 'model-errors.jsonl');
    process.env.MODEL_ERROR_LOG_DIR = dir;
    delete process.env.MODEL_ERROR_LOG_MAX_BYTES;
    process.env.MCP_API_KEY = 'test-mcp-key';
    process.env.MCP_LAN_WEB_PORT = '4004';
    process.env.OPENAI_API_KEY = 'test-model-key';
    process.env.OPENAI_PROJECT_KEY = 'proj_test';
    delete process.env.OPENAI_SECURITY_KEY;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('reports model availability independently of the LAN gateway', async () => {
    assert.deepEqual(await (await status(chatRequest({}))).json(), { managed: false, authRequired: true, openAiConfigured: true });
    assert.deepEqual(await (await status(chatRequest({ ...auth, 'x-mcp-lan-web': '1' }))).json(), { managed: true, authRequired: false, openAiConfigured: true });
    delete process.env.OPENAI_API_KEY;
    assert.equal((await (await status(chatRequest(auth))).json()).openAiConfigured, false);
    assert.equal(events()[0].reason, 'missing_model_key');
    assert.equal(events()[0].endpoint, 'settings');
  });

  it('uses the server key for an authenticated request and ignores client credentials', async t => {
    const upstream = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.openai.com/v1/chat/completions');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), 'Bearer test-model-key');
      assert.equal(headers.get('openai-project'), 'proj_test');
      const payload = JSON.parse(String(init.body));
      assert.deepEqual(payload.messages, messages);
      assert.equal(payload.model, 'gpt-6-luna');
      assert.equal(payload.reasoning_effort, 'none');
      assert.ok(!('openai_api_key' in payload) && !('security_key' in payload));
      return Response.json({ choices: [] });
    });
    assert.equal((await POST(chatRequest({}, { security_key: 'old-browser-key' }))).status, 401);
    assert.equal((await POST(chatRequest(auth))).status, 200);
    assert.equal((await POST(chatRequest(auth, { openai_api_key: 'client-key', security_key: 'legacy' }))).status, 200);
    delete process.env.OPENAI_API_KEY;
    assert.equal((await POST(chatRequest(auth))).status, 503);
    assert.equal(upstream.mock.callCount(), 2);
    assert.deepEqual(events().map(e => e.reason), ['mcp_auth', 'empty_response', 'empty_response', 'missing_model_key']);
  });

  it('reads the optional standalone proxy key from the server and keeps gateway sessions direct', async t => {
    process.env.OPENAI_SECURITY_KEY = 'test-proxy-key';
    const upstream = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      const payload = JSON.parse(String(init.body));
      if (url === 'https://api.openai.com/v1/chat/completions') {
        assert.ok(!('security_key' in payload));
      } else {
        assert.equal(url, 'https://chatgpt-proxy.gdmn.app/openai');
        assert.equal(payload.security_key, 'test-proxy-key');
        assert.equal(payload.openai_api_key, 'test-model-key');
      }
      return Response.json({});
    });
    await POST(chatRequest(auth));
    await POST(chatRequest({ ...auth, 'x-mcp-lan-web': '1' }));
    assert.deepEqual(upstream.mock.calls.map(call => call.arguments[0]), [
      'https://chatgpt-proxy.gdmn.app/openai',
      'https://api.openai.com/v1/chat/completions',
    ]);
    assert.deepEqual(events().map(e => e.provider), ['proxy', 'openai']);
  });

  it('keeps the original and mapped HTTP status, safe provider codes and retry correlation only', async t => {
    const requestId = 'c33724ef-6d3d-4c7f-b553-f36f08ee067c';
    const providerId = 'req_0123456789abcdef';
    const secret = 'sensitive-chat-content';
    let attempt = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      attempt++;
      return Response.json({ error: { code: attempt === 1 ? 'invalid_api_key' : secret, message: secret } }, {
        status: attempt === 1 ? 403 : 429, headers: { 'x-request-id': attempt === 1 ? providerId : secret },
      });
    });
    for (const n of [1, 2]) {
      const request = chatRequest({ ...auth, 'x-nexus-request-id': requestId, 'x-nexus-attempt': String(n) },
        { messages: [{ role: 'user', content: secret }] });
      const response = await POST(request);
      assert.equal(response.status, n === 1 ? 502 : 429);
      if (n === 1) assert.deepEqual(await response.json(), { error: 'Server model credentials were rejected' });
    }
    const [first, second] = events();
    assert.deepEqual([first.status, first.upstreamStatus, first.reason, first.code, first.upstreamRequestId],
      [502, 403, 'upstream_auth', 'invalid_api_key', providerId]);
    assert.deepEqual([second.status, second.reason, second.code, second.upstreamRequestId],
      [429, 'upstream_http', undefined, undefined]);
    assert.deepEqual(events().map(e => [e.requestId, e.attempt]), [[requestId, 1], [requestId, 2]]);
    assert.ok(first.durationMs >= 0 && Number.isFinite(Date.parse(first.ts)));
    assert.equal(first.model, 'gpt-6-luna');
    assert.doesNotMatch(readFileSync(log, 'utf8'), /sensitive-chat-content|test-model-key|test-mcp-key|proj_test/);
  });

  it('distinguishes timeouts, resets, malformed responses and empty answers', async t => {
    const cases = [
      () => { throw new TypeError('secret', { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }); },
      () => { throw new TypeError('secret', { cause: { code: 'ECONNRESET' } }); },
      () => new Response('secret'),
      () => Response.json({ choices: [{ message: { content: '  ' } }] }),
      () => new Response('secret', { status: 504 }),
    ];
    t.mock.method(globalThis, 'fetch', async () => cases.shift()!());
    for (const expected of [504, 502, 200, 200, 504]) {
      assert.equal((await POST(chatRequest({ ...auth, 'x-nexus-request-id': 'secret' }))).status, expected);
    }
    assert.deepEqual(events().map(e => e.reason), ['timeout', 'network', 'invalid_json', 'empty_response', 'upstream_http']);
    assert.equal(events()[1].code, 'ECONNRESET');
    assert.doesNotMatch(readFileSync(log, 'utf8'), /secret/);
  });

  it('preserves normal, tool and filtered responses without logging them', async t => {
    let payload: object;
    t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
    for (const choice of [
      { message: { content: 'Привет!' } }, { message: { tool_calls: [{}] } },
      { message: { content: null }, finish_reason: 'content_filter' },
    ]) {
      payload = { choices: [choice] };
      assert.deepEqual(await (await POST(chatRequest(auth))).json(), payload);
    }
    assert.deepEqual(readdirSync(dir), []);
  });

  it('rotates one file by bytes, serializes parallel writes and honours a reduced limit', async () => {
    process.env.MODEL_ERROR_LOG_MAX_BYTES = '1600';
    const id = (n: number) => 'c33724ef-6d3d-4c7f-b553-' + String(n).padStart(12, '0');
    const fail = (n: number) => POST(chatRequest({ 'x-nexus-request-id': id(n) }));
    writeFileSync(log, JSON.stringify({ text: 'Ю'.repeat(2500) }) + '\n');
    for (let n = 0; n < 24; n += 3) {
      await Promise.all([fail(n), fail(n + 1), fail(n + 2)]);
      assert.ok(statSync(log).size <= 1600);
      const rows = events();
      assert.deepEqual(rows.map(e => e.requestId), Array.from({ length: rows.length }, (_, i) => id(n + 3 - rows.length + i)));
      assert.ok(rows.length >= 3);
    }
    process.env.MODEL_ERROR_LOG_MAX_BYTES = '360';
    await fail(24);
    assert.ok(statSync(log).size <= 360);
    assert.deepEqual(events().map(e => e.requestId), [id(24)]);
    assert.deepEqual(readdirSync(dir), ['model-errors.jsonl']);
  });

  it('does not break the API when a record cannot fit or the path is unwritable', async t => {
    const warning = t.mock.method(console, 'warn', () => {});
    process.env.MODEL_ERROR_LOG_MAX_BYTES = '8';
    assert.equal((await POST(chatRequest({}))).status, 401);
    assert.deepEqual(readdirSync(dir), []);
    writeFileSync(join(dir, 'blocked'), '');
    process.env.MODEL_ERROR_LOG_DIR = join(dir, 'blocked');
    delete process.env.MODEL_ERROR_LOG_MAX_BYTES;
    assert.equal((await POST(chatRequest({}))).status, 401);
    assert.equal(warning.mock.callCount(), 2);
  });
});
