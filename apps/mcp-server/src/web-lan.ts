import { request, type IncomingHttpHeaders, type RequestListener } from 'node:http';
import { createServer, type ServerOptions } from 'node:https';
import { gatewayRequestOrigin } from './gateway-origin.js';
import { createLanWebAccess } from './web-lan-access.js';

const hopByHopHeaders = [
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade',
];

function endToEndHeaders(headers: IncomingHttpHeaders) {
  const forwarded = { ...headers };
  const connectionHeaders = headers.connection?.split(',').map((header) => header.trim().toLowerCase()) ?? [];
  for (const header of [...hopByHopHeaders, ...connectionHeaders]) delete forwarded[header];
  return forwarded;
}

export function webLanHandler(options: {
  localOrigin: URL;
  publicOrigin?: URL;
  port: number;
  apiKey: string;
}): RequestListener {
  const { localOrigin, publicOrigin, port, apiKey } = options;
  const authorize = createLanWebAccess(apiKey);

  return async (req, res) => {
    const client = req.socket.remoteAddress ?? 'unknown';
    const origin = gatewayRequestOrigin(req.headers, localOrigin, publicOrigin);
    if (!origin) {
      res.writeHead(403, { 'Cache-Control': 'no-store' }).end('Forbidden');
      return;
    }

    try {
      if (!await authorize(req, res, client, origin.origin)) return;
    } catch {
      if (!res.headersSent) res.writeHead(503, { 'Cache-Control': 'no-store', 'Retry-After': '1' });
      res.end('Session service unavailable');
      return;
    }

    const headers = endToEndHeaders(req.headers);
    // Pass the authenticated identity to the local web API in its existing format.
    headers.authorization = `Bearer ${apiKey}`;
    headers.host = origin.host;
    delete headers.cookie;
    delete headers['x-api-key'];
    delete headers.forwarded;
    headers['x-forwarded-for'] = client;
    headers['x-forwarded-host'] = origin.host;
    headers['x-forwarded-proto'] = 'https';
    headers['x-forwarded-port'] = origin.port || '443';
    headers['x-mcp-lan-web'] = '1';

    const upstream = request({
      hostname: '127.0.0.1',
      port,
      method: req.method,
      path: req.url,
      headers,
    }, (reply) => {
      const responseHeaders = endToEndHeaders(reply.headers);
      if (req.url?.startsWith('/api/')) responseHeaders['cache-control'] = 'private, no-store';
      res.writeHead(reply.statusCode ?? 502, responseHeaders);
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    upstream.on('error', () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502, { 'Cache-Control': 'no-store' }).end('Web chat unavailable');
    });
    res.on('close', () => upstream.destroy());
    req.on('error', () => upstream.destroy());
    req.pipe(upstream);
  };
}

export function startWebLanListener(
  host: string, port: number, tls: ServerOptions, apiKey: string, publicOrigin?: URL,
) {
  const localOrigin = new URL(`https://${host}:${port}`);
  const server = createServer(tls, webLanHandler({ localOrigin, publicOrigin, port, apiKey }));
  server.on('error', (error) => console.error(`[LAN web] ${error.message}`));
  server.listen(port, host, () => console.error(`Web chat HTTPS listening on ${localOrigin.origin}`));
  return server;
}
