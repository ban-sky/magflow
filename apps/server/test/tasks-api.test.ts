import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';
import type { FetchText } from '../src/sites/adapters.js';
import { SiteRateLimiter } from '../src/sites/rate-limit.js';

const PASSWORD = 'correct-horse-9';

const TORZNAB = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <item>
      <title>Matrix 1999 1080p</title>
      <guid isPermaLink="false">magnet:?xt=urn:btih:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&amp;dn=matrix</guid>
      <size>1000000000</size>
      <torznab:attr name="seeders" value="50"/>
    </item>
    <item>
      <title>Matrix 2003 2160p</title>
      <guid isPermaLink="false">magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB&amp;dn=matrix2</guid>
      <size>2000000000</size>
      <torznab:attr name="seeders" value="20"/>
    </item>
  </channel>
</rss>`;

const fetchText: FetchText = async () => TORZNAB;

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

async function setup() {
  const db = openDatabase(':memory:');
  const added: string[] = [];
  const app = buildApp({
    config: loadConfig({ NODE_ENV: 'test' }),
    db,
    fetchText,
    searchLimiter: new SiteRateLimiter({ clock: () => 0, sleep: async () => undefined }),
    magnetAdder: async (magnet) => {
      added.push(magnet);
    },
  });

  cleanups.push(async () => {
    await app.close();
    db.close();
  });

  return { app, added };
}

async function adminToken(app: FastifyInstance): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'admin', password: PASSWORD },
  });
  return response.json().accessToken as string;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe('task API', () => {
  it('creates a task, refreshes it and lists the resulting downloads', async () => {
    const { app, added } = await setup();
    const token = await adminToken(app);

    const siteResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/sites',
      headers: auth(token),
      payload: { name: 'Tracker', kind: 'torznab', url: 'https://tracker.test/torznab' },
    });
    expect(siteResponse.statusCode).toBe(201);
    const siteId = siteResponse.json().id as string;

    const taskResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: auth(token),
      payload: {
        name: '追 Matrix',
        query: 'matrix',
        siteIds: [siteId],
        intervalSec: 60,
        refreshLimit: 1,
        downloadLimit: 1,
      },
    });
    expect(taskResponse.statusCode).toBe(201);
    const task = taskResponse.json().task;
    expect(task.status).toBe('active');
    expect(task.nextRefreshAt).not.toBeNull();

    const refresh = await app.inject({
      method: 'POST',
      url: `/api/v1/tasks/${task.id}/refresh`,
      headers: auth(token),
    });
    expect(refresh.statusCode).toBe(200);
    const refreshBody = refresh.json();
    expect(refreshBody.added).toBe(1);
    expect(refreshBody.task.status).toBe('completed');
    expect(added).toHaveLength(1);

    const downloads = await app.inject({
      method: 'GET',
      url: `/api/v1/tasks/${task.id}/downloads`,
      headers: auth(token),
    });
    expect(downloads.json().downloads).toHaveLength(1);
    expect(downloads.json().downloads[0].status).toBe('queued');
    expect(downloads.json().downloads[0].title).toBe('Matrix 1999 1080p');

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/tasks',
      headers: auth(token),
    });
    expect(listed.json().tasks).toHaveLength(1);
  });

  it('keeps task management admin-only', async () => {
    const { app } = await setup();
    const token = await adminToken(app);

    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: auth(token),
      payload: { username: 'viewer', password: PASSWORD, role: 'member' },
    });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'viewer', password: PASSWORD },
    });
    const memberToken = login.json().accessToken as string;

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: auth(memberToken),
      payload: { name: 'Nope', query: 'nope' },
    });
    expect(forbidden.statusCode).toBe(403);

    const allowedList = await app.inject({
      method: 'GET',
      url: '/api/v1/tasks',
      headers: auth(memberToken),
    });
    expect(allowedList.statusCode).toBe(200);
  });
});
