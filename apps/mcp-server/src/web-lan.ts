import { request, type IncomingHttpHeaders, type RequestListener } from 'node:http';
import { createServer, type ServerOptions } from 'node:https';
import type { BlockList } from 'node:net';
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
  authority: string;
  allowedClients: BlockList;
  port: number;
  apiKey: string;
}): RequestListener {
  const { authority, allowedClients, port, apiKey } = options;
  const origin = `https://${authority}`;
  const authorize = createLanWebAccess(apiKey, origin);

  return async (req, res) => {
    const client = req.socket.remoteAddress;
    if (!client || !allowedClients.check(client)
        || req.headers.host !== authority
        || (req.headers.origin !== undefined && req.headers.origin !== origin)) {
      res.writeHead(403, { 'Cache-Control': 'no-store' }).end('Forbidden');
      return;
    }

    if (!await authorize(req, res, client)) return;

    const headers = endToEndHeaders(req.headers);
    // Pass the authenticated identity to the local web API in its existing format.
    headers.authorization = `Bearer ${apiKey}`;
    delete headers.cookie;
    delete headers['x-api-key'];
    delete headers.forwarded;
    headers['x-forwarded-for'] = client;
    headers['x-forwarded-host'] = authority;
    headers['x-forwarded-proto'] = 'https';
    headers['x-forwarded-port'] = String(port);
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
  host: string, port: number, tls: ServerOptions, allowedClients: BlockList, apiKey: string
) {
  const authority = `${host}:${port}`;
  const server = createServer(tls, webLanHandler({ authority, allowedClients, port, apiKey }));
  server.on('error', (error) => console.error(`[LAN web] ${error.message}`));
  server.listen(port, host, () => console.error(`Web chat HTTPS listening on https://${authority}`));
  return server;
}
