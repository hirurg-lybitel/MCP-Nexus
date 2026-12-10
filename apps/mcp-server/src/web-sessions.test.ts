import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSessions, sessionLifetimeMs } from './web-sessions.js';

test('restart preserves valid sessions, revocation, key rotation and expiry still apply', () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-sessions-'));
  const first = new WebSessions('first key', dir), next = new WebSessions('first key', dir), rotated = new WebSessions('new key', dir);
  try {
    const token = first.issue('https://one', 100);
    first.close();
    assert.ok(next.has(token, 'https://one', 101));
    assert.equal(next.has(token, 'https://two', 101), false);
    assert.equal(rotated.has(token, 'https://one', 101), false);
    assert.equal(next.has(token, 'https://one', 100 + sessionLifetimeMs), false);
    next.revoke(token, 'https://one');
    assert.equal(first.has(token, 'https://one', 102), false);
  } finally { first.close(); next.close(); rotated.close(); rmSync(dir, { recursive: true }); }
});
