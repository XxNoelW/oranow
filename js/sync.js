import { SYNC_URL } from './config.js';

const TOKEN_KEY = 'oranow.session';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) { /* private mode */ }
}

async function request(path, options) {
  const headers = { 'content-type': 'application/json' };
  const token = getToken();
  if (token) headers.authorization = 'Bearer ' + token;
  let response;
  try {
    response = await fetch(SYNC_URL + path, {
      method: options && options.method || 'GET',
      headers,
      body: options && options.body
    });
  } catch (e) {
    return { ok: false, status: 0, data: { error: 'offline' } };
  }
  let data = {};
  try { data = await response.json(); } catch (e) { data = {}; }
  return { ok: response.ok, status: response.status, data };
}

// ---- EDUW Account: one login for every EDUW site ----
const EDUW_BASE = 'https://eduw.knoel99-morcik.workers.dev';
const EDUW_KEY = 'oranow.eduw.pending';

function b64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Sends the browser to the EDUW Account page; it comes back with ?code&state.
export async function eduwStart() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const redirectUri = location.origin + location.pathname;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  sessionStorage.setItem(EDUW_KEY, JSON.stringify({ verifier, state, redirectUri }));
  const q = new URLSearchParams({ client_id: 'oranow', redirect_uri: redirectUri, state, code_challenge: b64url(new Uint8Array(hash)), code_challenge_method: 'S256' });
  location.assign(EDUW_BASE + '/oauth/authorize?' + q.toString());
}

// Just back from EDUW? Finishes the sign-in. Returns null when there is nothing to do.
export async function eduwFinish() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const st = params.get('state');
  if (!code || !st) return null;
  params.delete('code');
  params.delete('state');
  const rest = params.toString();
  history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(EDUW_KEY) || 'null'); } catch (e) { pending = null; }
  sessionStorage.removeItem(EDUW_KEY);
  if (!pending || pending.state !== st) return { ok: false, status: 400, data: { error: 'eduw' } };
  return request('/api/eduw-login', { method: 'POST', body: JSON.stringify({ code, code_verifier: pending.verifier, redirect_uri: pending.redirectUri }) });
}

export function logout() {
  return request('/api/logout', { method: 'POST', body: '{}' });
}

export async function syncDocument(env) {
  const got = await request('/api/sync');
  if (!got.ok && got.status !== 404) return got;
  const localAt = env.updatedAt || '';
  const serverAt = got.data && got.data.updatedAt || '';
  if (got.data && got.data.document && serverAt > localAt) {
    return { ok: true, replace: got.data.document, updatedAt: serverAt };
  }
  if (!localAt) return { ok: true };
  const put = await request('/api/sync', {
    method: 'PUT',
    body: JSON.stringify({ updatedAt: localAt, document: env })
  });
  if (put.status === 409 && put.data && put.data.document) {
    return { ok: true, replace: put.data.document, updatedAt: put.data.updatedAt };
  }
  return put;
}

export function createShare(permission) {
  return request('/api/shares', { method: 'POST', body: JSON.stringify({ permission }) });
}

export function listShares() {
  return request('/api/shares');
}

export function revokeShare(id) {
  return request('/api/shares/' + encodeURIComponent(id), { method: 'DELETE' });
}

export function openShare(code) {
  return request('/api/share/' + encodeURIComponent(code));
}

export function saveShare(code, env) {
  return request('/api/share/' + encodeURIComponent(code), {
    method: 'PUT',
    body: JSON.stringify({ updatedAt: env.updatedAt, document: env })
  });
}
