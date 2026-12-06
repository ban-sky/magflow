import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';
import { StoragesService } from '../src/services/storages.js';
import { WebdavStorageAdapter } from '../src/storage/adapters.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

describe('StoragesService', () => {
  it('creates a local storage and its adapter passes the test', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'magflow-local-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const db = openDatabase(':memory:');
    const storages = new StoragesService(db);

    const storage = storages.create({
      name: 'NAS',
      kind: 'local',
      enabled: true,
      config: { directory: dir },
    });

    expect(storage.detail).toBe(dir);
    await expect(storages.test(storage.id)).resolves.toBeUndefined();
    expect(storages.firstEnabled()).toBe(storage.id);
  });

  it('rejects a relative local directory', async () => {
    const db = openDatabase(':memory:');
    const storages = new StoragesService(db);

    expect(() =>
      storages.create({
        name: 'Bad',
        kind: 'local',
        enabled: true,
        config: { directory: './data' },
      }),
    ).toThrow('绝对路径');
  });

  it('requires a valid WebDAV base URL', () => {
    const db = openDatabase(':memory:');
    const storages = new StoragesService(db);

    expect(() =>
      storages.create({
        name: 'Bad',
        kind: 'webdav',
        enabled: true,
        config: { baseUrl: 'ftp://x' },
      }),
    ).toThrow('http');
  });
});

describe('WebdavStorageAdapter', () => {
  it('creates folders and PUTs files with basic auth', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'magflow-webdav-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const source = path.join(dir, 'Matrix');
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, 'movie.mkv'), 'video');

    const calls: Array<{ url: string; method: string; auth: string | null }> = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      calls.push({
        url,
        method: init.method ?? 'GET',
        auth:
          init.headers instanceof Headers
            ? init.headers.get('authorization')
            : ((init.headers as Record<string, string> | undefined)?.authorization ?? null),
      });
      return new Response('', { status: init.method === 'MKCOL' ? 201 : 201 });
    }) as unknown as typeof fetch;

    const adapter = new WebdavStorageAdapter(
      { baseUrl: 'http://dav.test/dav', username: 'u', password: 'p', rootPath: '/cloud' },
      fetchFn,
    );

    const remote = await adapter.upload(source, 'Matrix');
    expect(remote).toBe('/cloud/Matrix');

    const mkcols = calls.filter((call) => call.method === 'MKCOL').map((call) => call.url);
    expect(mkcols).toContain('http://dav.test/dav/cloud');
    expect(mkcols).toContain('http://dav.test/dav/cloud/Matrix');

    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.url).toBe('http://dav.test/dav/cloud/Matrix/movie.mkv');
    expect(put?.auth).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
  });

  it('reports authentication failures on test()', async () => {
    const fetchFn = (async () => new Response('', { status: 401 })) as unknown as typeof fetch;
    const adapter = new WebdavStorageAdapter(
      { baseUrl: 'http://dav.test', username: 'u' },
      fetchFn,
    );

    await expect(adapter.test()).rejects.toThrow('认证失败');
  });
});

describe('storage API', () => {
  it('lets an admin add and test a storage while members only read', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'magflow-api-storage-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const db = openDatabase(':memory:');
    const app = buildApp({ config: loadConfig({ NODE_ENV: 'test' }), db });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'admin', password: 'correct-horse-9' },
    });
    const token = register.json().accessToken as string;

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/storages',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'NAS', kind: 'local', config: { directory: dir } },
    });
    expect(created.statusCode).toBe(201);
    const storageId = created.json().storage.id as string;

    const tested = await app.inject({
      method: 'POST',
      url: `/api/v1/storages/${storageId}/test`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(tested.statusCode).toBe(200);
    expect(tested.json()).toEqual({ ok: true });

    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${token}` },
      payload: { username: 'viewer', password: 'correct-horse-9', role: 'member' },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'viewer', password: 'correct-horse-9' },
    });
    const memberToken = login.json().accessToken as string;

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/storages',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { name: 'X', kind: 'local', config: { directory: dir } },
    });
    expect(forbidden.statusCode).toBe(403);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/storages',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(listed.json().storages).toHaveLength(1);
  });
});
