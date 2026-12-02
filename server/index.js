import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultImageModel, handleChat } from './design-chat.js';
import { RequestError, readJson, sendJson } from './http.js';
import { maxWorkspaceBytes, openWorkspaces } from './workspaces.js';

const defaultDist = fileURLToPath(new URL('../dist', import.meta.url));
const mime = {
  '.css': 'text/css', '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain',
};

async function serveApp(request, response, path, dist) {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new RequestError(405, 'Method not allowed.');
  const filename = resolve(dist, path === '/' ? 'index.html' : '.' + decodeURIComponent(path));
  if (!filename.startsWith(dist + sep) || !mime[extname(filename)]) throw new RequestError(404, 'File not found.');
  const file = await stat(filename).catch(() => null);
  if (!file?.isFile()) throw new RequestError(404, 'File not found.');
  response.writeHead(200, { 'Content-Type': mime[extname(filename)], 'Content-Length': file.size,
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  if (request.method === 'HEAD') return response.end();
  const stream = createReadStream(filename);
  stream.once('error', () => response.destroy());
  response.once('close', () => stream.destroy());
  stream.pipe(response);
}

function positiveInteger(value, fallback) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error('AI request limits must be positive integers.');
  return parsed;
}

function checkOrigin(request, publicOrigins) {
  const { origin, host, 'sec-fetch-site': fetchSite } = request.headers;
  // A browser's exact Origin is authoritative, including when a preview proxy
  // rewrites Host or forwards metadata from a cross-site navigation.
  const allowed = publicOrigins.size ? publicOrigins.has(origin) : origin === `https://${host}` || origin === `http://${host}`;
  if (origin !== undefined ? !allowed : ['cross-site', 'same-site'].includes(fetchSite)) {
    throw new RequestError(403, 'Open this request from Forme.');
  }
}

export function createFormeServer({ env = process.env, dist = defaultDist } = {}) {
  const publicOrigins = new Set((env.FORME_PUBLIC_ORIGIN || '').split(',')
    .map((origin) => origin.trim()).filter(Boolean).map((origin) => new URL(origin).origin));
  const accountLimit = positiveInteger(env.FORME_AI_DAILY_LIMIT, 20);
  const globalLimit = positiveInteger(env.FORME_AI_GLOBAL_DAILY_LIMIT, 100);
  const workspaces = openWorkspaces(env.FORME_DB_PATH || join(homedir(), '.local/share/forme-studio/workspaces.sqlite'), {
    secureCookie: env.FORME_COOKIE_SECURE !== '0',
  });
  const apiKey = env.OPENROUTER_API_KEY;
  const model = env.FORME_CHAT_MODEL || 'google/gemini-3.5-flash';
  const imageModel = env.FORME_IMAGE_MODEL || defaultImageModel;
  const root = resolve(dist);
  const server = createServer({ requestTimeout: 45_000, headersTimeout: 15_000 }, async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'");
    try {
      const path = new URL(request.url, 'http://forme').pathname;
      if (!path.startsWith('/api/')) return await serveApp(request, response, path, root);
      const { method } = request;
      if (method !== 'GET') checkOrigin(request, publicOrigins);
      const account = workspaces.account(request);
      if (path === '/api/session') {
        if (method === 'GET') return sendJson(response, 200, { account });
        throw new RequestError(405, 'Method not allowed.');
      }
      if (path === '/api/register' || path === '/api/sign-in') {
        if (method !== 'POST') throw new RequestError(405, 'Method not allowed.');
        const result = await workspaces.authenticate(request, await readJson(request, 8192), path === '/api/register');
        return sendJson(response, path === '/api/register' ? 201 : 200, { account: result.account }, { 'Set-Cookie': result.cookie });
      }
      if (path === '/api/design-chat' && method === 'GET') {
        const available = !!apiKey && !!account && request.headers['x-forme-account'] === account.id;
        return sendJson(response, 200, { available, signInRequired: !!apiKey && !available,
          ...(available && { usage: workspaces.usage(account.id, accountLimit) }) });
      }
      if (!['/api/workspace', '/api/design-chat', '/api/sign-out'].includes(path)) throw new RequestError(404, 'Unknown request.');
      if (!account || request.headers['x-forme-account'] !== account.id) {
        throw new RequestError(401, 'Your session changed. Sign in again to continue.');
      }
      if (path === '/api/sign-out' && method === 'POST') {
        return sendJson(response, 200, { account: null }, { 'Set-Cookie': workspaces.signOut(request) });
      }
      if (path === '/api/workspace' && method === 'GET') return sendJson(response, 200, workspaces.load(account.id));
      if (path === '/api/workspace' && method === 'PUT') {
        const input = await readJson(request, maxWorkspaceBytes);
        const saved = workspaces.save(account.id, input);
        if (!saved) throw new RequestError(409, 'This workspace changed in another tab or device.');
        return sendJson(response, 200, saved);
      }
      if (path === '/api/design-chat' && method === 'POST') {
        return await handleChat(request, response, { apiKey, model, imageModel,
          reserve: () => workspaces.reserveAI(account.id, accountLimit, globalLimit) });
      }
      throw new RequestError(405, 'Method not allowed.');
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 500;
      if (status === 500 && !request.destroyed) console.error('Forme request failed', error.code ?? error.name);
      sendJson(response, status, { error: status === 500 ? 'Forme could not complete this request.' : error.message },
        request.complete ? {} : { Connection: 'close' });
    }
  });
  server.once('close', () => workspaces.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const port = Number(process.env.PORT || 4177);
  createFormeServer().listen(port, '0.0.0.0', () => console.log(`Forme Studio listening on port ${port}`));
}
