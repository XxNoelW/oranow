import { hashPassword, randomCode, randomToken, sha256Hex, verifyPassword } from './crypto.js';
import { forgetUser } from './account-delete.js';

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

export async function handle(request, env, ctx) {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  try {
    return await route(request, env, url, ctx);
  } catch (error) {
    console.log(JSON.stringify({ level: 'error', event: 'unhandled', path: url.pathname, message: String(error && error.message || error) }));
    return json({ error: 'server' }, 500, request);
  }
}

async function route(request, env, url, ctx) {
  const path = url.pathname;
  // Sign-up and password log-in are off in production: OraNow uses EDUW Account
  // (one account for every EDUW site). The test suite still uses them.
  if ((path === '/api/signup' || path === '/api/login') && env.TEST_PASSWORD_AUTH !== 'on') return json({ error: 'use-eduw' }, 410, request);
  if (request.method === 'POST' && path === '/api/eduw-login') return eduwLogin(request, env);
  if (request.method === 'POST' && path === '/api/signup') return signup(request, env);
  if (request.method === 'POST' && path === '/api/login') return login(request, env);
  if (request.method === 'POST' && path === '/api/logout') return logout(request, env);
  if (request.method === 'GET' && path === '/api/me') return me(request, env, ctx);
  if (path === '/api/sync') return sync(request, env);
  if (request.method === 'POST' && path === '/api/shares') return createShare(request, env);
  if (request.method === 'GET' && path === '/api/shares') return listShares(request, env);
  if (request.method === 'DELETE' && path.startsWith('/api/shares/')) return revokeShare(request, env, path.slice('/api/shares/'.length));
  if (path.startsWith('/api/share/')) return openShare(request, env, decodeURIComponent(path.slice('/api/share/'.length)));
  return json({ error: 'not-found' }, 404, request);
}

// The only addresses EDUW may send people back to for OraNow.
const EDUW_REDIRECTS = ['https://xxnoelw.github.io/oranow/'];
const LOCAL_REDIRECT = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;

// "Continue with EDUW": swap the one-time code (with the PKCE verifier) for the
// person, then start a normal OraNow session.
async function eduwLogin(request, env) {
  const body = await readJson(request);
  if (body.error) return json({ error: body.error }, 400, request);
  const { code, code_verifier: verifier, redirect_uri: redirectUri } = body.value || {};
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(code)) return json({ error: 'eduw' }, 400, request);
  if (typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) return json({ error: 'eduw' }, 400, request);
  if (typeof redirectUri !== 'string' || !(EDUW_REDIRECTS.some((r) => redirectUri.startsWith(r)) || LOCAL_REDIRECT.test(redirectUri))) return json({ error: 'eduw' }, 400, request);
  if (!env.ACCOUNTS) return json({ error: 'eduw' }, 503, request);
  const data = await env.ACCOUNTS.exchange({ client_id: 'oranow', code, code_verifier: verifier, redirect_uri: redirectUri });
  const account = data && data.account;
  if (!account || typeof account.id !== 'string') return json({ error: 'eduw' }, 401, request);
  const email = String(account.email || '').trim().toLowerCase();
  if (!validEmail(email)) return json({ error: 'eduw' }, 401, request);
  if (!account.email_verified) return json({ error: 'eduw-unverified' }, 403, request);

  let user = await env.DB.prepare('SELECT id, email, name FROM users WHERE eduw_id = ?').bind(account.id).first();
  if (!user) {
    const existing = await env.DB.prepare('SELECT id, email, name, eduw_id FROM users WHERE email = ?').bind(email).first();
    if (existing) {
      // Same verified email already has an OraNow account: link it, keep its timetable.
      // Linked to another EDUW Account: never hand it over while that account exists.
      // If it was deleted, its leftovers are cleared and this person starts fresh.
      if (existing.eduw_id && existing.eduw_id !== account.id) {
        if (await env.ACCOUNTS.exists(existing.eduw_id)) return json({ error: 'eduw' }, 409, request);
        await forgetUser(env, existing.id);
      } else {
        await env.DB.prepare('UPDATE users SET eduw_id = ? WHERE id = ? AND eduw_id IS NULL').bind(account.id, existing.id).run();
        user = { id: existing.id, email: existing.email, name: existing.name };
      }
    }
    if (!user) {
      const id = crypto.randomUUID();
      const name = String(account.name || '').trim().slice(0, 80) || email;
      try {
        await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, password_salt, created_at, eduw_id) VALUES (?, ?, ?, '', '', ?, ?)")
          .bind(id, email, name, new Date().toISOString(), account.id).run();
      } catch (e) {
        if (/UNIQUE/i.test(String(e && e.message))) return json({ error: 'eduw' }, 409, request);
        throw e;
      }
      user = { id, email, name };
    }
  }
  const token = await createSession(env, user.id);
  log('eduw-login', { user: user.id });
  return json({ token, user: { ...user, ...(await planFlags(env, account.id)) } }, 200, request);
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

async function me(request, env, ctx) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: 'auth' }, 401, request);
  // Counts as a visit on the PayHub Accounts tab (same visit within 30 minutes).
  const link = await env.DB.prepare('SELECT eduw_id FROM users WHERE id = ?').bind(user.id).first();
  if (link && link.eduw_id && env.ACCOUNTS) {
    const p = env.ACCOUNTS.seen(link.eduw_id, 'oranow').catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
  }
  return json({ user: { ...user, ...(await planFlags(env, link && link.eduw_id)) } }, 200, request);
}

// Timetable Plus: bought on its own, or included in EDUW Plus, Max or Ultra.
// plus = Timetable Plus unlocked (site plan or a membership that covers OraNow).
// member = any EDUW membership (Plus, Max or Ultra): members-only features.
async function planFlags(env, eduwId) {
  if (!eduwId || !env.ACCOUNTS || !env.ACCOUNTS.plan) return { plus: false, member: false };
  try {
    const plan = await env.ACCOUNTS.plan(eduwId);
    return {
      plus: !!(plan && Array.isArray(plan.unlocks) && plan.unlocks.includes('oranow')),
      member: !!(plan && plan.member),
    };
  } catch (e) {
    return { plus: false, member: false };
  }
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
  async fetch(request, env, ctx) {
    return handle(request, env, ctx);
  }
};
