import { hashPassword, randomCode, randomToken, sha256Hex, verifyPassword } from './crypto.js';

const ALLOWED_ORIGIN = 'https://xxnoelw.github.io';
const MAX_BODY = 600000;
const SESSION_DAYS = 30;

function allowedOrigin(request) {
  const origin = request.headers.get('origin') || '';
  if (origin === ALLOWED_ORIGIN) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return '';
}

function corsHeaders(request) {
  const origin = allowedOrigin(request);
  const headers = {
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-max-age': '86400',
    vary: 'Origin'
  };
  if (origin) headers['access-control-allow-origin'] = origin;
  return headers;
}

function json(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders(request) }
  });
}

function log(event, fields) {
  console.log(JSON.stringify({ level: 'info', event, ...fields }));
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return { error: 'too-large' };
  if (!text) return { value: {} };
  try {
    return { value: JSON.parse(text) };
  } catch (e) {
    return { error: 'bad-json' };
  }
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function sessionExpiry() {
  return new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
}

async function createSession(env, userId) {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), userId, sessionExpiry())
    .run();
  return token;
}

async function userFrom(request, env) {
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  return env.DB.prepare(
    `SELECT users.id AS id, users.email AS email, users.name AS name
     FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`
  ).bind(await sha256Hex(token), new Date().toISOString()).first();
}

function cleanDocument(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = JSON.stringify(value);
  if (raw.length > 500000) return null;
  return raw;
}

function newerOrEqual(client, server) {
  if (!server) return true;
  if (!client) return false;
  return client >= server;
}

async function saveDocument(env, userId, body, updatedAt) {
  await env.DB.prepare(
    `INSERT INTO documents (user_id, body, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`
  ).bind(userId, body, updatedAt).run();
}

export async function handle(request, env) {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  try {
    return await route(request, env, url);
  } catch (error) {
    console.log(JSON.stringify({ level: 'error', event: 'unhandled', path: url.pathname, message: String(error && error.message || error) }));
    return json({ error: 'server' }, 500, request);
  }
}

async function route(request, env, url) {
  const path = url.pathname;
  if (request.method === 'POST' && path === '/api/signup') return signup(request, env);
  if (request.method === 'POST' && path === '/api/login') return login(request, env);
  if (request.method === 'POST' && path === '/api/logout') return logout(request, env);
  if (request.method === 'GET' && path === '/api/me') return me(request, env);
  if (path === '/api/sync') return sync(request, env);
  if (request.method === 'POST' && path === '/api/shares') return createShare(request, env);
  if (request.method === 'GET' && path === '/api/shares') return listShares(request, env);
  if (request.method === 'DELETE' && path.startsWith('/api/shares/')) return revokeShare(request, env, path.slice('/api/shares/'.length));
  if (path.startsWith('/api/share/')) return openShare(request, env, decodeURIComponent(path.slice('/api/share/'.length)));
  return json({ error: 'not-found' }, 404, request);
}

async function signup(request, env) {
  const body = await readJson(request);
  if (body.error) return json({ error: body.error }, body.error === 'too-large' ? 413 : 400, request);
  const email = String(body.value.email || '').trim().toLowerCase();
  const password = String(body.value.password || '');
  const name = String(body.value.name || '').trim().slice(0, 80);
  if (!validEmail(email) || password.length < 8 || password.length > 200) return json({ error: 'invalid' }, 400, request);
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) return json({ error: 'taken' }, 409, request);
  const id = crypto.randomUUID();
  const hashed = await hashPassword(password);
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO users (id, email, name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, email, name || email, hashed.hash, hashed.salt, now).run();
  const token = await createSession(env, id);
  log('signup', { user: id });
  return json({ token, user: { id, email, name: name || email } }, 201, request);
}

async function login(request, env) {
  const body = await readJson(request);
  if (body.error) return json({ error: body.error }, 400, request);
  const email = String(body.value.email || '').trim().toLowerCase();
  const password = String(body.value.password || '');
  const user = await env.DB.prepare('SELECT id, email, name, password_hash, password_salt FROM users WHERE email = ?').bind(email).first();
  if (!user || !(await verifyPassword(password, user.password_hash, user.password_salt))) {
    return json({ error: 'auth' }, 401, request);
  }
  const token = await createSession(env, user.id);
  log('login', { user: user.id });
  return json({ token, user: { id: user.id, email: user.email, name: user.name } }, 200, request);
}

async function logout(request, env) {
  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Bearer ')) {
    const hash = await sha256Hex(header.slice(7).trim());
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
  }
  return json({ ok: true }, 200, request);
}

async function me(request, env) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: 'auth' }, 401, request);
  return json({ user }, 200, request);
}

async function sync(request, env) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: 'auth' }, 401, request);
  const row = await env.DB.prepare('SELECT body, updated_at FROM documents WHERE user_id = ?').bind(user.id).first();
  if (request.method === 'GET') {
    return json({
      updatedAt: row ? row.updated_at : null,
      document: row ? JSON.parse(row.body) : null
    }, 200, request);
  }
  if (request.method !== 'PUT') return json({ error: 'method' }, 405, request);
  const body = await readJson(request);
  if (body.error) return json({ error: body.error }, body.error === 'too-large' ? 413 : 400, request);
  const document = cleanDocument(body.value.document);
  const updatedAt = typeof body.value.updatedAt === 'string' ? body.value.updatedAt : '';
  if (!document || Number.isNaN(Date.parse(updatedAt))) return json({ error: 'invalid' }, 400, request);
  if (row && !newerOrEqual(updatedAt, row.updated_at)) {
    return json({ error: 'stale', updatedAt: row.updated_at, document: JSON.parse(row.body) }, 409, request);
  }
  await saveDocument(env, user.id, document, updatedAt);
  return json({ ok: true, updatedAt }, 200, request);
}

async function createShare(request, env) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: 'auth' }, 401, request);
  const body = await readJson(request);
  if (body.error) return json({ error: body.error }, 400, request);
  const permission = body.value.permission === 'edit' ? 'edit' : 'view';
  const code = randomCode();
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO shares (id, code_hash, user_id, permission, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
    .bind(id, await sha256Hex(code), user.id, permission, new Date().toISOString()).run();
  log('share-create', { user: user.id, permission });
  return json({ id, code, permission }, 201, request);
}

async function listShares(request, env) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: 'auth' }, 401, request);
  const rows = await env.DB.prepare(
    'SELECT id, permission, created_at, revoked_at FROM shares WHERE user_id = ? ORDER BY created_at DESC'
  ).bind(user.id).all();
  return json({ shares: rows.results || [] }, 200, request);
}

async function revokeShare(request, env, id) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: 'auth' }, 401, request);
  await env.DB.prepare('UPDATE shares SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
    .bind(new Date().toISOString(), id, user.id).run();
  return json({ ok: true }, 200, request);
}

async function openShare(request, env, code) {
  if (!code) return json({ error: 'not-found' }, 404, request);
  const share = await env.DB.prepare(
    'SELECT user_id, permission, revoked_at FROM shares WHERE code_hash = ?'
  ).bind(await sha256Hex(code)).first();
  if (!share || share.revoked_at) return json({ error: 'not-found' }, 404, request);
  const row = await env.DB.prepare('SELECT body, updated_at FROM documents WHERE user_id = ?').bind(share.user_id).first();
  if (request.method === 'GET') {
    return json({
      permission: share.permission,
      updatedAt: row ? row.updated_at : null,
      document: row ? JSON.parse(row.body) : null
    }, 200, request);
  }
  if (request.method !== 'PUT') return json({ error: 'method' }, 405, request);
  if (share.permission !== 'edit') return json({ error: 'forbidden' }, 403, request);
  const body = await readJson(request);
  if (body.error) return json({ error: body.error }, 400, request);
  const document = cleanDocument(body.value.document);
  const updatedAt = typeof body.value.updatedAt === 'string' ? body.value.updatedAt : '';
  if (!document || Number.isNaN(Date.parse(updatedAt))) return json({ error: 'invalid' }, 400, request);
  if (row && !newerOrEqual(updatedAt, row.updated_at)) {
    return json({ error: 'stale', updatedAt: row.updated_at, document: JSON.parse(row.body) }, 409, request);
  }
  await saveDocument(env, share.user_id, document, updatedAt);
  return json({ ok: true, updatedAt }, 200, request);
}

export default {
  async fetch(request, env) {
    return handle(request, env);
  }
};
