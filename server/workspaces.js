import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { RequestError } from './http.js';

const scrypt = promisify(scryptCallback);
const tokenLifetime = 30 * 24 * 60 * 60;
const cookieName = 'forme_session';
const rateWindow = 15 * 60 * 1000;
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const emptyWorkspace = '{"projects":[],"folders":[]}';
export const maxWorkspaceBytes = 24 * 1024 * 1024;

function credentials(input) {
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 256) {
    throw new RequestError(400, 'Enter an email address and a password of 12 to 256 characters.');
  }
  return { email, password };
}

function validList(list, validRecord) {
  if (!Array.isArray(list)) return false;
  const ids = new Set();
  return list.every((item) => {
    if (typeof item?.id !== 'string' || !item.id || item.id.length > 160 || ids.has(item.id) || !validRecord(item)) return false;
    ids.add(item.id);
    return true;
  });
}

function workspacePayload(input) {
  const { chats } = input ?? {};
  if (!Number.isSafeInteger(input?.revision) || input.revision < 0 ||
      !validList(input.projects, validDesign) ||
      !validList(input.folders, (folder) => typeof folder.name === 'string') ||
      (chats !== undefined && !validList(chats, (chat) => typeof chat.title === 'string' && chat.title.length <= 100 &&
        Number.isFinite(chat.updated) && validList(chat.turns, (turn) =>
          ['user', 'assistant'].includes(turn.role) && typeof turn.text === 'string' && turn.text.length <= 2000 &&
          (turn.concept === undefined || (turn.role === 'assistant' && typeof turn.concept?.id === 'string' &&
            validDesign(turn.concept))) && (turn.note === undefined || (typeof turn.note === 'string' && turn.note.length <= 300)))))) {
    throw new RequestError(400, 'This workspace contains an unreadable project, folder, or chat.');
  }
  return JSON.stringify({ projects: input.projects, folders: input.folders, chats });
}

function validDesign(project) {
  return typeof project.title === 'string' && Number.isFinite(project.width) &&
    Number.isFinite(project.height) && Array.isArray(project.pages) && project.pages.length > 0 &&
    project.pages.every((page) => Array.isArray(page?.elements));
}

export function openWorkspaces(path, { secureCookie }) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspaces (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS request_limits (
      bucket TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      requests INTEGER NOT NULL,
      PRIMARY KEY (bucket, expires_at)
    );
    CREATE INDEX IF NOT EXISTS limit_expiry ON request_limits(expires_at);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
  `);
  const findAccount = db.prepare('SELECT * FROM accounts WHERE email = ?');
  const addAccount = db.prepare('INSERT INTO accounts (id, email, salt, password_hash) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING');
  const findSession = db.prepare(`SELECT a.id, a.email FROM sessions s
    JOIN accounts a ON a.id = s.account_id WHERE token_hash = ? AND expires_at > ?`);
  const addSession = db.prepare('INSERT INTO sessions VALUES (?, ?, ?)');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const expireSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const findWorkspace = db.prepare('SELECT revision, data FROM workspaces WHERE account_id = ?');
  const saveWorkspace = db.prepare(`INSERT INTO workspaces (account_id, revision, data)
    SELECT ?, 1, ? WHERE ? = 0 OR EXISTS (SELECT 1 FROM workspaces WHERE account_id = ?)
    ON CONFLICT(account_id) DO UPDATE SET revision = revision + 1, data = excluded.data
    WHERE revision = ?
    RETURNING revision`);
  const expireLimits = db.prepare('DELETE FROM request_limits WHERE expires_at <= ?');
  const takeRequest = db.prepare(`INSERT INTO request_limits VALUES (?, ?, 1)
    ON CONFLICT(bucket, expires_at) DO UPDATE SET requests = requests + 1
    WHERE requests < ? RETURNING requests`);
  const getRequests = db.prepare('SELECT requests FROM request_limits WHERE bucket = ? AND expires_at = ?');

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function sessionToken(request) {
    return (request.headers.cookie ?? '').match(/(?:^|;\s*)forme_session=([a-f\d]{64})(?:;|$)/)?.[1];
  }

  function cookie(token, maxAge) {
    return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
  }

  return {
    async authenticate(request, input, register) {
      const { email, password } = credentials(input);
      const now = Date.now();
      const until = (Math.floor(now / rateWindow) + 1) * rateWindow;
      transaction(() => {
        expireLimits.run(now);
        if (!takeRequest.get('auth:ip:' + request.socket.remoteAddress, until, 120) ||
            !takeRequest.get('auth:email:' + email, until, 10) ||
            (register && !takeRequest.get('auth:registrations', until, 40))) {
          throw new RequestError(429, 'Too many sign-in or registration attempts. Try again in 15 minutes.');
        }
      });
      const existing = findAccount.get(email);
      const salt = register ? randomBytes(16).toString('hex') : existing?.salt ?? '00000000000000000000000000000000';
      const hash = await scrypt(password, salt, 64);
      let id = existing?.id;
      if (register) {
        id = randomUUID();
        if (!addAccount.run(id, email, salt, hash.toString('hex')).changes) {
          throw new RequestError(409, 'An account already uses this email. Sign in to continue.');
        }
      } else if (!existing || !timingSafeEqual(Buffer.from(existing.password_hash, 'hex'), hash)) {
        throw new RequestError(401, 'The email or password is incorrect.');
      }
      const token = randomBytes(32).toString('hex');
      transaction(() => {
        expireSessions.run(now);
        const previous = sessionToken(request);
        if (previous) deleteSession.run(hashToken(previous));
        addSession.run(hashToken(token), id, now + tokenLifetime * 1000);
      });
      return { account: { id, email }, cookie: cookie(token, tokenLifetime) };
    },
    account(request) {
      const token = sessionToken(request);
      return (token && findSession.get(hashToken(token), Date.now())) || null;
    },
    signOut(request) {
      const token = sessionToken(request);
      if (token) deleteSession.run(hashToken(token));
      return cookie('', 0);
    },
    load(id) {
      const row = findWorkspace.get(id);
      return { revision: row?.revision ?? 0, ...JSON.parse(row?.data ?? emptyWorkspace) };
    },
    save(id, input) {
      const data = workspacePayload(input);
      return saveWorkspace.get(id, data, input.revision, id, input.revision);
    },
    usage(id, accountLimit) {
      const day = 86_400_000;
      const resetsAt = (Math.floor(Date.now() / day) + 1) * day;
      return { used: getRequests.get('ai:account:' + id, resetsAt)?.requests ?? 0, limit: accountLimit, resetsAt };
    },
    reserveAI(id, accountLimit, globalLimit) {
      const { resetsAt } = this.usage(id, accountLimit);
      return transaction(() => {
        expireLimits.run(Date.now());
        if (!takeRequest.get('ai:global', resetsAt, globalLimit)) {
          throw new RequestError(429, 'Forme’s daily AI capacity has been reached. Try local drafting or return after midnight UTC.');
        }
        const result = takeRequest.get('ai:account:' + id, resetsAt, accountLimit);
        if (!result) throw new RequestError(429, 'Your daily AI limit has been reached. Try local drafting or return after midnight UTC.');
        return { used: result.requests, limit: accountLimit, resetsAt };
      });
    },
    close: () => db.close(),
  };
}
