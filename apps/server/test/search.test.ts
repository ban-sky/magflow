import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';
import type { FetchText } from '../src/sites/adapters.js';
import { SiteRateLimiter } from '../src/sites/rate-limit.js';

const PASSWORD = 'correct-horse-9';

const cleanups: Array<() => Promise<void> | void> = [];

const TORZNAB = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <item>
      <title>Matrix Reloaded</title>
      <guid isPermaLink="false">magnet:?xt=urn:btih:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&amp;dn=reloaded</guid>
      <size>800</size>
      <torznab:attr name="seeders" value="5"/>
    </item>
    <item>
      <title>Matrix Resurrections</title>
      <guid isPermaLink="false">magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB&amp;dn=resurrections</guid>
      <size>1600</size>
      <torznab:attr name="seeders" value="20"/>
    </item>
  </channel>
</rss>`;

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Matrix Resurrections (feed)</title>
      <enclosure url="magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB&amp;dn=resurrections" length="1600"/>
    </item>
    <item>
      <title>Matrix Animation</title>
      <enclosure url="magnet:?xt=urn:btih:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC&amp;dn=animation" length="900"/>
    </item>
  </channel>
</rss>`;

function setup(fetchText: FetchText) {
  const db = openDatabase(':memory:');
  const app = buildApp({
    config: loadConfig({ NODE_ENV: 'test' }),
    db,
    fetchText,
    searchLimiter: new SiteRateLimiter({ clock: () => 0, sleep: async () => undefined }),
  });

  cleanups.push(async () => {
    await app.close();
    db.close();
  });

  return { app, db };
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    await cleanup?.();
  }
});

const fakeFetch: FetchText = async (url) => {
  if (url.startsWith('https://tracker.test')) {
    return TORZNAB;
  }
  if (url.startsWith('https://feed.test')) {
    return RSS;
  }
  if (url.startsWith('https://down.test')) {
    throw new Error('站点暂时不可用');
  }
  throw new Error(`unexpected URL ${url}`);
};

async function registerAdmin(app: FastifyInstance): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'admin', password: PASSWORD },
  });
  return response.json().accessToken as string;
}

async function createSite(app: FastifyInstance, token: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/sites',
    headers: { authorization: `Bearer ${token}` },
    payload,
  });
}

async function search(app: FastifyInstance, token: string, query = 'q=matrix') {
  return app.inject({
    method: 'GET',
    url: `/api/v1/search?${query}`,
    headers: { authorization: `Bearer ${token}` },
  });
}

describe('search aggregation', () => {
  it('merges sites, dedupes infohashes and sorts by seeders', async () => {
    const { app } = setup(fakeFetch);
    const token = await registerAdmin(app);

    await createSite(app, token, {
      name: 'Tracker',
      kind: 'torznab',
      url: 'https://tracker.test/api/v2.0/indexers/all/results/torznab',
      apiKey: 'secret-key',
    });
    await createSite(app, token, {
      name: 'Feed',
      kind: 'rss',
      url: 'https://feed.test/rss',
    });

    const response = await search(app, token);
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.failures).toEqual([]);
    expect(body.results).toHaveLength(3);
    expect(body.results.map((hit: { seeders: number | null }) => hit.seeders)).toEqual([
      20,
      5,
      null,
    ]);
    expect(body.results[0].siteName).toBe('Tracker');
  });

  it('reports a failing site without dropping results from healthy ones', async () => {
    const { app } = setup(fakeFetch);
    const token = await registerAdmin(app);

    await createSite(app, token, {
      name: 'Tracker',
      kind: 'torznab',
      url: 'https://tracker.test/api',
    });
    await createSite(app, token, { name: 'Broken', kind: 'rss', url: 'https://down.test/rss' });

    const response = await search(app, token);
    const body = response.json();

    expect(body.results).toHaveLength(2);
    expect(body.failures).toHaveLength(1);
    expect(body.failures[0]).toMatchObject({ siteName: 'Broken', message: '站点暂时不可用' });
  });

  it('skips disabled sites', async () => {
    const { app } = setup(fakeFetch);
    const token = await registerAdmin(app);

    await createSite(app, token, {
      name: 'Tracker',
      kind: 'torznab',
      url: 'https://tracker.test/api',
    });
    await createSite(app, token, {
      name: 'Off',
      kind: 'rss',
      url: 'https://feed.test/rss',
      enabled: false,
    });

    const response = await search(app, token);
    expect(response.json().results).toHaveLength(2);
  });

  it('rejects an empty query', async () => {
    const { app } = setup(fakeFetch);
    const token = await registerAdmin(app);

    const response = await search(app, token, 'q=');
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('invalid_query');
  });
});

describe('site permissions', () => {
  it('lets members search but not manage sites', async () => {
    const { app } = setup(fakeFetch);
    const adminToken = await registerAdmin(app);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username: 'viewer', password: PASSWORD, role: 'member' },
    });
    expect(created.statusCode).toBe(201);

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'viewer', password: PASSWORD },
    });
    const memberToken = login.json().accessToken as string;

    await createSite(app, adminToken, {
      name: 'Tracker',
      kind: 'torznab',
      url: 'https://tracker.test/api',
    });
    await createSite(app, adminToken, {
      name: 'Off',
      kind: 'rss',
      url: 'https://feed.test/rss',
      enabled: false,
    });

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/sites',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().sites).toHaveLength(1);
    expect(listed.json().sites[0].name).toBe('Tracker');

    const forbiddenCreate = await createSite(app, memberToken, {
      name: 'Nope',
      kind: 'rss',
      url: 'https://feed.test/rss',
    });
    expect(forbiddenCreate.statusCode).toBe(403);

    const allowedSearch = await search(app, memberToken);
    expect(allowedSearch.statusCode).toBe(200);
  });

  it('validates site URLs', async () => {
    const { app } = setup(fakeFetch);
    const token = await registerAdmin(app);

    const response = await createSite(app, token, {
      name: 'Bad',
      kind: 'rss',
      url: 'ftp://example.com/feed',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('invalid_site_url');
  });
});
