import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { POST } from '@/app/api/openai/route';
import { GET as status } from '@/app/api/settings/mcp-auth-status/route';

const auth = { Authorization: 'Bearer test-mcp-key' };
const messages = [{ role: 'user', content: 'Hello' }];
const envKeys = ['MCP_API_KEY', 'MCP_LAN_WEB_PORT', 'OPENAI_API_KEY', 'OPENAI_PROJECT_KEY', 'OPENAI_SECURITY_KEY'] as const;
const original = new Map(envKeys.map(key => [key, process.env[key]]));

function chatRequest(headers: Record<string, string>, extra = {}) {
  return new Request('http://localhost/api/openai', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, ...extra }),
  });
}

describe('server-configured model access', () => {
  beforeEach(() => {
    process.env.MCP_API_KEY = 'test-mcp-key';
    process.env.MCP_LAN_WEB_PORT = '4004';
    process.env.OPENAI_API_KEY = 'test-model-key';
    process.env.OPENAI_PROJECT_KEY = 'proj_test';
    delete process.env.OPENAI_SECURITY_KEY;
  });
  afterEach(() => {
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
  });
});
