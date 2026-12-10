import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const sessionLifetimeMs = 8 * 60 * 60 * 1000;

/** Revocable browser sessions shared by successive instances of the same gateway. */
export class WebSessions {
  private db?: DatabaseSync;

  constructor(private readonly apiKey: string, private readonly directory = process.env.MCP_WEB_SESSION_DIR ||
    join(process.env.LOCALAPPDATA || process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'mcp-nexus', 'web')) {}

  private database() {
    if (!this.db) {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(join(this.directory, 'sessions.sqlite'));
      try {
        db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
      } catch (error) { db.close(); throw error; }
      this.db = db;
    }
    return this.db;
  }

  private digest(token: string, origin: string) {
    return createHmac('sha256', this.apiKey).update(origin).update('\0').update(token).digest('hex');
  }

  has(token: string | undefined, origin: string, now = Date.now()) {
    return !!token && /^[A-Za-z0-9_-]{43}$/.test(token) &&
      !!this.database().prepare('SELECT 1 FROM sessions WHERE digest=? AND expires>?').get(this.digest(token, origin), now);
  }

  issue(origin: string, now = Date.now()) {
    const db = this.database();
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
    db.prepare('INSERT INTO sessions VALUES (?, ?)').run(this.digest(token, origin), now + sessionLifetimeMs);
    return token;
  }

  revoke(token: string | undefined, origin: string) {
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) this.database().prepare('DELETE FROM sessions WHERE digest=?').run(this.digest(token, origin));
  }

  close() { this.db?.close(); this.db = undefined; }
}

