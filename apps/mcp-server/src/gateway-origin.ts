import type { IncomingHttpHeaders } from 'node:http';

export function readPublicOrigin(value: string | undefined): URL | undefined {
  if (!value?.trim()) return undefined;
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/'
      || url.search || url.hash || url.hostname.includes('*')) {
    throw new Error('MCP_PUBLIC_ORIGIN must be an HTTPS origin such as https://nexus.gdmn.app');
  }
  return url;
}

/** Only configured origins may initiate browser requests or supply the upstream authority. */
export function gatewayRequestOrigin(
  headers: IncomingHttpHeaders, localOrigin: URL, publicOrigin?: URL,
): URL | undefined {
  if (headers.origin !== undefined) {
    if (headers.origin === localOrigin.origin) return localOrigin;
    if (headers.origin === publicOrigin?.origin) return publicOrigin;
    return undefined;
  }
  const host = headers.host?.toLowerCase().replace(/:443$/, '');
  return publicOrigin && host === publicOrigin.host ? publicOrigin : localOrigin;
}
