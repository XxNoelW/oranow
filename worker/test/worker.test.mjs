import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { handle } from '../src/index.js';
import { verifyPassword, hashPassword } from '../src/crypto.js';

function createDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  return {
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
    const env = { DB: createDb() };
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
