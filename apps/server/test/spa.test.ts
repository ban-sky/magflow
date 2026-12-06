import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';

const dir = mkdtempSync(join(tmpdir(), 'magflow-web-'));
mkdirSync(join(dir, 'assets'));
writeFileSync(join(dir, 'index.html'), '<!doctype html><title>MagFlow Test</title>');
writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("ok")');

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('SPA serving', () => {
  it('serves index.html for client routes and keeps API 404s as JSON', async () => {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' });
    const db = openDatabase(config.DATABASE_PATH);
    const app = buildApp({ config, db, webDist: dir });

    const page = await app.inject({ method: 'GET', url: '/tasks' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('MagFlow Test');

    const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(asset.statusCode).toBe(200);

    const missing = await app.inject({ method: 'GET', url: '/api/v1/unknown' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('not_found');

    await app.close();
    db.close();
  });

  it('returns JSON 404 for unknown routes when no bundle is configured', async () => {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' });
    const db = openDatabase(config.DATABASE_PATH);
    const app = buildApp({ config, db, webDist: null });

    const response = await app.inject({ method: 'GET', url: '/tasks' });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('not_found');

    await app.close();
    db.close();
  });
});
