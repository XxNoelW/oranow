import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { handle } from '../src/index.js';
import { deleteByEduwId } from '../src/account-delete.js';
import { verifyPassword, hashPassword } from '../src/crypto.js';

function createDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_eduw_account.sql', import.meta.url), 'utf8'));
  return {
    async batch(list) {
      for (const s of list) await s.run();
      return [];
    },
    prepare(query) {
      const statement = db.prepare(query);
      const bound = {
        _args: [],
        bind(...args) {
          bound._args = args;
          return bound;
        },
        async run() {
          statement.run(...bound._args);
          return { success: true };
        },
        async first() {
          return statement.get(...bound._args) || null;
        },
        async all() {
          return { results: statement.all(...bound._args) };
        }
      };
      return bound;
    }
  };
}

function call(env, method, path, body, token) {
  const headers = { 'content-type': 'application/json', origin: 'https://xxnoelw.github.io' };
  if (token) headers.authorization = 'Bearer ' + token;
  return handle(new Request('https://oranow.test' + path, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body)
  }), env);
}

async function json(response) {
  return { status: response.status, body: await response.json(), cors: response.headers.get('access-control-allow-origin') };
}

describe('worker', () => {
  it('hashes passwords with PBKDF2 and rejects a wrong one', async () => {
    const hashed = await hashPassword('correct-horse');
    assert.equal(await verifyPassword('correct-horse', hashed.hash, hashed.salt), true);
    assert.equal(await verifyPassword('wrong-horse', hashed.hash, hashed.salt), false);
  });

  it('signs up, syncs last-write-wins, and shares view or edit', async () => {
    const env = { DB: createDb(), TEST_PASSWORD_AUTH: 'on' };
    const created = await json(await call(env, 'POST', '/api/signup', {
      email: 'diak@example.com',
      password: 'jelszo123',
      name: 'Diák'
    }));
    assert.equal(created.status, 201);
    assert.equal(created.cors, 'https://xxnoelw.github.io');
    const token = created.body.token;

    const again = await json(await call(env, 'POST', '/api/signup', {
      email: 'diak@example.com',
      password: 'jelszo123',
      name: 'Diák'
    }));
    assert.equal(again.status, 409);

    const bad = await json(await call(env, 'POST', '/api/login', { email: 'diak@example.com', password: 'nope1234' }));
    assert.equal(bad.status, 401);

    const doc = { version: 2, updatedAt: '2026-12-05T10:00:00.000Z', timetables: [{ id: 'main', name: '8.B' }] };
    const put = await json(await call(env, 'PUT', '/api/sync', { updatedAt: doc.updatedAt, document: doc }, token));
    assert.equal(put.status, 200);

    const older = { ...doc, updatedAt: '2026-12-05T09:00:00.000Z', timetables: [{ id: 'main', name: 'régi' }] };
    const stale = await json(await call(env, 'PUT', '/api/sync', { updatedAt: older.updatedAt, document: older }, token));
    assert.equal(stale.status, 409);
    assert.equal(stale.body.document.timetables[0].name, '8.B');

    const newer = { ...doc, updatedAt: '2026-12-05T11:00:00.000Z', timetables: [{ id: 'main', name: 'friss' }] };
    assert.equal((await json(await call(env, 'PUT', '/api/sync', { updatedAt: newer.updatedAt, document: newer }, token))).status, 200);

    const view = await json(await call(env, 'POST', '/api/shares', { permission: 'view' }, token));
    const edit = await json(await call(env, 'POST', '/api/shares', { permission: 'edit' }, token));
    assert.equal(view.status, 201);
    assert.equal(view.body.code.length, 8);

    const opened = await json(await call(env, 'GET', '/api/share/' + view.body.code));
    assert.equal(opened.status, 200);
    assert.equal(opened.body.permission, 'view');
    assert.equal(opened.body.document.timetables[0].name, 'friss');

    const denied = await json(await call(env, 'PUT', '/api/share/' + view.body.code, {
      updatedAt: '2026-12-05T12:00:00.000Z',
      document: newer
    }));
    assert.equal(denied.status, 403);

    const edited = await json(await call(env, 'PUT', '/api/share/' + edit.body.code, {
      updatedAt: '2026-12-05T12:00:00.000Z',
      document: { ...newer, updatedAt: '2026-12-05T12:00:00.000Z', timetables: [{ id: 'main', name: 'szülő' }] }
    }));
    assert.equal(edited.status, 200);
    const mine = await json(await call(env, 'GET', '/api/sync', null, token));
    assert.equal(mine.body.document.timetables[0].name, 'szülő');

    await call(env, 'DELETE', '/api/shares/' + view.body.id, null, token);
    const gone = await json(await call(env, 'GET', '/api/share/' + view.body.code));
    assert.equal(gone.status, 404);

    const options = await handle(new Request('https://oranow.test/api/sync', {
      method: 'OPTIONS',
      headers: { origin: 'https://xxnoelw.github.io' }
    }), env);
    assert.equal(options.status, 204);
    assert.equal(options.headers.get('access-control-allow-origin'), 'https://xxnoelw.github.io');
  });
});

describe('EDUW Account login', () => {
  const good = { code: 'c'.repeat(43), code_verifier: 'v'.repeat(43), redirect_uri: 'https://xxnoelw.github.io/oranow/' };
  function eduwEnv(reply, alive = []) {
    const calls = [], seen = [];
    const ACCOUNTS = { exchange: async (b) => { calls.push(b); return reply; }, seen: async (id, site) => { seen.push([id, site]); }, exists: async (id) => alive.includes(id), plan: async (id) => ({ unlocks: id.startsWith('PLUS') ? ['oranow'] : [], member: id.startsWith('PLUS') }) };
    const DB = createDb();
    return { env: { DB, ACCOUNTS }, calls, seen, DB };
  }
  const acct = (id, email, verified = true) => ({ account: { id, email, email_verified: verified, name: 'Diák Dóra' } });

  it('creates the OraNow account on first EDUW login, reuses it after, and counts visits', async () => {
    const { env, calls, seen } = eduwEnv(acct('E1', 'Dora@Example.com'));
    const first = await json(await call(env, 'POST', '/api/eduw-login', good));
    assert.equal(first.status, 200);
    assert.equal(first.body.user.email, 'dora@example.com');
    assert.equal(first.body.user.name, 'Diák Dóra');
    assert.deepEqual(calls[0], { client_id: 'oranow', ...good });
    const second = await json(await call(env, 'POST', '/api/eduw-login', good));
    assert.equal(second.body.user.id, first.body.user.id);
    const me = await json(await call(env, 'GET', '/api/me', undefined, first.body.token));
    assert.equal(me.status, 200);
    assert.deepEqual(seen, [['E1', 'oranow']]);
  });

  it('tells the app whether the person has Timetable Plus and a membership', async () => {
    for (const [id, plus] of [['FREE', false], ['PLUS1', true]]) {
      const { env } = eduwEnv(acct(id, id.toLowerCase() + '@example.com'));
      const login = await json(await call(env, 'POST', '/api/eduw-login', good));
      assert.equal(login.body.user.plus, plus);
      assert.equal(login.body.user.member, plus);
      const me = await json(await call(env, 'GET', '/api/me', undefined, login.body.token));
      assert.equal(me.body.user.plus, plus);
      assert.equal(me.body.user.member, plus);
    }
  });

  it('turns off password sign-up and log-in in production', async () => {
    const { env } = eduwEnv(acct('E2', 'a@example.com'));
    for (const path of ['/api/signup', '/api/login']) {
      const r = await json(await call(env, 'POST', path, { email: 'a@example.com', password: 'password123', name: 'A' }));
      assert.equal(r.status, 410);
      assert.equal(r.body.error, 'use-eduw');
    }
  });

  it('refuses unverified email, bad codes and foreign redirects', async () => {
    assert.equal((await call(eduwEnv(acct('E3', 'u@example.com', false)).env, 'POST', '/api/eduw-login', good)).status, 403);
    assert.equal((await call(eduwEnv({ error: 'invalid_grant' }).env, 'POST', '/api/eduw-login', good)).status, 401);
    const f = eduwEnv(acct('E4', 'f@example.com'));
    assert.equal((await call(f.env, 'POST', '/api/eduw-login', { ...good, redirect_uri: 'https://evil.example/oranow/' })).status, 400);
    assert.equal(f.calls.length, 0);
  });

  it('deleting the EDUW Account removes everything, and the same email can start again', async () => {
    const { env } = eduwEnv(acct('D1', 'del@example.com'));
    const first = await json(await call(env, 'POST', '/api/eduw-login', good));
    assert.equal(first.status, 200);
    assert.equal(await deleteByEduwId(env, 'D1'), 1);
    assert.equal((await call(env, 'GET', '/api/me', undefined, first.body.token)).status, 401);
    env.ACCOUNTS.exchange = async () => acct('D2', 'del@example.com');
    const again = await json(await call(env, 'POST', '/api/eduw-login', good));
    assert.equal(again.status, 200);
    assert.notEqual(again.body.user.id, first.body.user.id);
  });

  it('an old link to a deleted EDUW Account is cleared; a live one is protected', async () => {
    const stale = eduwEnv(acct('NEW', 'x@example.com'));
    const live = eduwEnv(acct('NEW', 'x@example.com'), ['OTHER']);
    for (const e of [stale, live]) {
      await e.env.DB.prepare("INSERT INTO users (id, email, name, password_hash, password_salt, created_at, eduw_id) VALUES ('old', 'x@example.com', 'X', '', '', '', ?)").bind(e === stale ? 'GONE' : 'OTHER').run();
    }
    assert.equal((await call(stale.env, 'POST', '/api/eduw-login', good)).status, 200);
    assert.equal((await call(live.env, 'POST', '/api/eduw-login', good)).status, 409);
  });
});
