import { readFileSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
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

    const networkAddress = Object.values(networkInterfaces()).flat()
      .find((address) => address?.family === 'IPv4' && address.address === host);
    const prefix = Number(networkAddress?.cidr?.split('/')[1]);
    if (!Number.isInteger(prefix) || prefix < 1) {
      throw new Error('Could not determine the subnet for MCP_LAN_HOST');
    }
    const clients = new BlockList();
    clients.addSubnet(host, prefix);

    const app = createMcpExpressApp({ host, allowedHosts: [host] });
    const origin = new URL(`https://${host}:${port}`).origin;
    app.use((req, res, next) => {
      const clientAddress = req.socket.remoteAddress;
      if (!clientAddress || !isIPv4(clientAddress) || !clients.check(clientAddress)
          || (req.headers.origin !== undefined && req.headers.origin !== origin)) {
        res.sendStatus(403);
        return;
      }
      // This listener receives direct connections. Rate-limit by the socket peer.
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
    mcp.listen(port, host, () => console.error(`MCP HTTPS listening on ${origin}/mcp`));

    const webPort = process.env.MCP_LAN_WEB_PORT?.trim();
    const web = webPort && /^\d+$/.test(webPort) && Number(webPort) > 0
      && Number(webPort) <= 65535 && Number(webPort) !== port
      ? startWebLanListener(host, Number(webPort), tls, clients, apiKey)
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
