import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type Db } from '../src/db/index.js';

const cleanups: Array<() => Promise<void> | void> = [];

function setup() {
  const db = openDatabase(':memory:');
  const config = loadConfig({ NODE_ENV: 'test' });
  const app = buildApp({ config, db });

  cleanups.push(async () => {
    await app.close();
    db.close();
  });

  return { app, db, config };
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    await cleanup?.();
  }
});

async function getHealth(app: FastifyInstance) {
  return app.inject({ method: 'GET', url: '/api/v1/health' });
}

describe('health endpoints', () => {
  it('reports ok with a migrated database', async () => {
    const { app } = setup();
    const response = await getHealth(app);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', db: 'ok' });
  });

  it('exposes a lightweight liveness probe', async () => {
    const { app } = setup();
    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('applies migrations and records them once', () => {
    const { db } = setup();
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
    ).map((row) => row.name);

    expect(tables).toContain('users');
    expect(tables).toContain('app_settings');
    expect(tables).toContain('refresh_tokens');
    expect(tables).toContain('sites');
    expect(tables).toContain('schema_migrations');

    const applied = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as {
      count: number;
    };
    expect(applied.count).toBe(3);
  });

  it('returns a structured 404 error', async () => {
    const { app } = setup();
    const response = await app.inject({ method: 'GET', url: '/api/v1/nope' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('database', () => {
  it('is idempotent when opened twice on the same file', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');

    const dir = mkdtempSync(join(tmpdir(), 'magflow-db-'));
    const file = join(dir, 'test.db');

    const first = openDatabase(file);
    first.close();
    const second: Db = openDatabase(file);
    second.close();

    rmSync(dir, { recursive: true, force: true });
  });
});
