import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { GPT_MODEL_GENERAL } from '@/constants';

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const providerId = /^req_[a-zA-Z0-9]{8,64}$/;

// Never persist arbitrary strings from the provider, thrown errors or request body.
const knownCodes = new Set([
  'invalid_api_key', 'invalid_project', 'model_not_found', 'permission_denied', 'insufficient_permissions',
  'insufficient_quota', 'billing_hard_limit_reached', 'rate_limit_exceeded', 'context_length_exceeded',
  'invalid_request_error', 'unsupported_value', 'server_error', 'service_unavailable', 'timeout',
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ENETUNREACH',
  'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
]);

type Failure = 'rate_limit' | 'mcp_auth' | 'missing_model_key' | 'invalid_request' |
  'upstream_auth' | 'upstream_http' | 'network' | 'timeout' | 'aborted' | 'invalid_json' | 'empty_response';

type Details = {
  provider?: 'openai' | 'proxy';
  upstream?: Response;
  code?: unknown;
};

// Next can load the settings and chat routes in separate bundles in the same process.
const state = globalThis as typeof globalThis & { nexusModelLogWrite?: Promise<void> };

async function appendBounded(path: string, line: Buffer, maxBytes: number) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const size = await stat(path).then(s => s.size, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return 0;
    throw error;
  });
  if (size + line.length <= maxBytes) {
    await appendFile(path, line, { mode: 0o600 });
    return;
  }

  // Keep complete recent lines and leave headroom so a burst doesn't rotate on every write.
  const fits = line.length <= maxBytes;
  const budget = fits ? Math.max(0, Math.floor(maxBytes * 0.75) - line.length) : maxBytes;
  if (!fits && size <= maxBytes) throw new Error('Record too large');
  const file = await open(path, 'r');
  let tail: Buffer;
  try {
    const bytes = Buffer.alloc(Math.min(size, budget + 1));
    const { bytesRead } = await file.read(bytes, 0, bytes.length, size - bytes.length);
    const chunk = bytes.subarray(0, bytesRead);
    const start = size > budget ? chunk.indexOf(10) + 1 : 0;
    tail = chunk.subarray(start, chunk.lastIndexOf(10) + 1);
    if (tail.length > budget) tail = Buffer.alloc(0);
  } finally {
    await file.close();
  }

  // Replace only after a complete write, so failed rotation leaves the old journal intact.
  const temp = path + '.tmp';
  try {
    await writeFile(temp, fits ? Buffer.concat([tail, line]) : tail, { mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
  if (!fits) throw new Error('Record too large');
}

export function modelErrorReporter(request: Request, endpoint: 'chat' | 'settings' = 'chat') {
  const started = performance.now();
  const id = request.headers.get('x-nexus-request-id') ?? '';
  const requestId = uuid.test(id) ? id : randomUUID();
  const attempt = request.headers.get('x-nexus-attempt') === '2' ? 2 : 1;

  return async (reason: Failure, status: number, { provider, upstream, code }: Details = {}) => {
    const upstreamId = upstream?.headers.get('x-request-id');
    const record = {
      ts: new Date().toISOString(), endpoint, requestId, attempt, model: GPT_MODEL_GENERAL.model,
      durationMs: Math.round(performance.now() - started), reason, status, provider,
      upstreamStatus: upstream?.status,
      upstreamRequestId: upstreamId && providerId.test(upstreamId) ? upstreamId : undefined,
      code: typeof code === 'string' && knownCodes.has(code) ? code : undefined,
    };
    const path = resolve(process.env.MODEL_ERROR_LOG_DIR?.trim() || 'logs', 'model-errors.jsonl');
    const configured = Number(process.env.MODEL_ERROR_LOG_MAX_BYTES);
    const limit = Number.isSafeInteger(configured) && configured > 0 ? configured : DEFAULT_MAX_BYTES;
    const line = Buffer.from(JSON.stringify(record) + '\n');
    const previous = state.nexusModelLogWrite ?? Promise.resolve();
    state.nexusModelLogWrite = previous.then(() => appendBounded(path, line, limit)).catch(() => {
      console.warn('[model-errors] Cannot save event. Check log directory permissions, free space and byte limit.');
    });
    await state.nexusModelLogWrite;
  };
}
