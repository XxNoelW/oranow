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

export function signup(email, password, name) {
  return request('/api/signup', { method: 'POST', body: JSON.stringify({ email, password, name }) });
}

export function login(email, password) {
  return request('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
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
