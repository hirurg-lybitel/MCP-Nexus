import { readFileSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { isIPv4 } from 'node:net';
import { loadFirebirdConfig } from '@mcp-nexus/db-firebird';
import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import {
  getDefaultAuthLimiter,
  getMcpApiKey,
  requireMcpAuth,
} from './auth.js';
import { createServer } from './create-server.js';
import { gatewayRequestOrigin, readPublicOrigin } from './gateway-origin.js';
import { checkWorkerLogin } from './startup.js';
import { startWebLanListener } from './web-lan.js';

type McpApp = ReturnType<typeof createMcpExpressApp>;

function startLanListeners(port: number, mountMcp: (app: McpApp) => void, apiKey: string) {
  const host = process.env.MCP_LAN_HOST?.trim();
  if (!host) return;

  try {
    const keyPath = process.env.MCP_LAN_TLS_KEY?.trim();
    const certPath = process.env.MCP_LAN_TLS_CERT?.trim();
    if (!isIPv4(host) || host === '0.0.0.0' || host.startsWith('127.')) {
      throw new Error('MCP_LAN_HOST must be the IPv4 address of the LAN interface');
    }
    if (!keyPath || !certPath) {
      throw new Error('MCP_LAN_TLS_KEY and MCP_LAN_TLS_CERT are required');
    }

    const publicOrigin = readPublicOrigin(process.env.MCP_PUBLIC_ORIGIN);
    const localOrigin = new URL(`https://${host}:${port}`);
    const app = createMcpExpressApp({ host });
    app.use((req, res, next) => {
      if (!gatewayRequestOrigin(req.headers, localOrigin, publicOrigin)) {
        res.sendStatus(403);
        return;
      }
      // Rate-limit by the socket peer, including when that peer is a reverse proxy.
      delete req.headers['x-forwarded-for'];
      next();
    });
    mountMcp(app);

    const tls = {
      key: readFileSync(keyPath),
      cert: readFileSync(certPath),
    };
    const mcp = createHttpsServer(tls, app);
    mcp.on('error', (error) => console.error(`[LAN] ${error.message}`));
    mcp.listen(port, host, () => console.error(`MCP HTTPS listening on ${localOrigin.origin}/mcp`));

    const webPort = process.env.MCP_LAN_WEB_PORT?.trim();
    const web = webPort && /^\d+$/.test(webPort) && Number(webPort) > 0
      && Number(webPort) <= 65535 && Number(webPort) !== port
      ? startWebLanListener(host, Number(webPort), tls, apiKey, publicOrigin)
      : undefined;
    if (webPort && !web) console.error('[LAN web] MCP_LAN_WEB_PORT must be a valid port distinct from MCP_PORT');
    return { mcp, web };
  } catch (error) {
    console.error(`[LAN] ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function startHttpServer(port: number, host = '127.0.0.1'): void {
  const apiKey = getMcpApiKey();
  if (!apiKey) {
    throw new Error(
      'HTTP mode requires MCP_API_KEY (Authorization: Bearer <key>).'
    );
  }

  const handler = createMcpHandler(createServer, {
    legacy: 'stateless',
    responseMode: 'json',
  });
  const node = toNodeHandler(handler);
  const app = createMcpExpressApp({ host });
  const limiter = getDefaultAuthLimiter();

  function mountMcp(target: McpApp) {
    target.use('/mcp', (req, res, next) => requireMcpAuth(req, res, next, limiter));
    target.all('/mcp', (req, res) => {
      void node(req, res, req.body);
    });
  }
  mountMcp(app);

  app.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'mcp-nexus', transport: 'http' });
  });

  app.get('/ready', (_req, res) => {
    void (async () => {
      const fb = loadFirebirdConfig();
      const worker = await checkWorkerLogin();
      const ready = Boolean(fb) && Boolean(getMcpApiKey());
      res.status(ready ? 200 : 503).json({
        ok: ready,
        firebird: Boolean(fb),
        mcpApiKey: Boolean(getMcpApiKey()),
        worker: {
          configured: worker.configured,
          reachable: worker.reachable,
          loginOk: worker.ok,
          // message is safe (no password)
          message: worker.message,
        },
      });
    })();
  });

  const server = app.listen(port, host, () => {
    console.error(`MCP HTTP listening on http://${host}:${port}/mcp`);
  });
  const lan = startLanListeners(port, mountMcp, apiKey);

  const shutdown = async () => {
    await handler.close();
    server.close();
    lan?.mcp.close();
    lan?.web?.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
