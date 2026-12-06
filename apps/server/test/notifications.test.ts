import { describe, expect, it } from 'vitest';
import type { AppEvent } from '@magflow/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';
import { EventBus } from '../src/events.js';
import { NotificationService } from '../src/services/notifications.js';
import { TaskService } from '../src/services/tasks.js';

interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function fakeFetch(calls: FetchCall[], status = 200) {
  return (async (url: string, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    if (init.headers instanceof Headers) {
      init.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
    } else if (init.headers) {
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) {
        headers[key.toLowerCase()] = value;
      }
    }
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers,
      body: typeof init.body === 'string' ? init.body : '',
    });
    return new Response('', { status });
  }) as unknown as typeof fetch;
}

const EVENT: AppEvent = {
  type: 'task.refreshed',
  title: '「追剧」发现新资源',
  body: '新增 1 个下载任务',
  data: { taskId: 't1' },
  at: '2026-01-01T00:00:00.000Z',
};

describe('NotificationService', () => {
  it('posts an ntfy message with title and bearer token', async () => {
    const calls: FetchCall[] = [];
    const db = openDatabase(':memory:');
    const notifications = new NotificationService(db, fakeFetch(calls));

    notifications.create({
      name: 'Phone',
      kind: 'ntfy',
      enabled: true,
      events: [],
      config: { serverUrl: 'https://ntfy.example', topic: 'magflow', token: 'secret' },
    });

    const results = await notifications.dispatch(EVENT);
    expect(results).toEqual([{ channelId: expect.any(String), ok: true }]);
    expect(calls[0]?.url).toBe('https://ntfy.example/magflow');
    expect(calls[0]?.headers.title).toBe(EVENT.title);
    expect(calls[0]?.headers.authorization).toBe('Bearer secret');
    expect(calls[0]?.body).toBe(EVENT.body);
  });

  it('builds a Bark GET url and skips unsubscribed event types', async () => {
    const calls: FetchCall[] = [];
    const db = openDatabase(':memory:');
    const notifications = new NotificationService(db, fakeFetch(calls));

    notifications.create({
      name: 'Bark',
      kind: 'bark',
      enabled: true,
      events: ['download.uploaded'],
      config: { deviceKey: 'device-1' },
    });

    await notifications.dispatch(EVENT);
    expect(calls).toHaveLength(0);

    await notifications.dispatch({ ...EVENT, type: 'download.uploaded' });
    expect(calls[0]?.url).toContain('https://api.day.app/device-1/');
    expect(calls[0]?.method).toBe('GET');
  });

  it('sends telegram JSON and webhook payloads', async () => {
    const calls: FetchCall[] = [];
    const db = openDatabase(':memory:');
    const notifications = new NotificationService(db, fakeFetch(calls));

    notifications.create({
      name: 'TG',
      kind: 'telegram',
      enabled: true,
      events: [],
      config: { botToken: 'bot-token', chatId: '42' },
    });
    notifications.create({
      name: 'Hook',
      kind: 'webhook',
      enabled: true,
      events: [],
      config: { url: 'https://hooks.example/magflow' },
    });

    const results = await notifications.dispatch(EVENT);
    expect(results.every((result) => result.ok)).toBe(true);

    const telegram = calls.find((call) => call.url.includes('api.telegram.org'));
    expect(telegram?.url).toBe('https://api.telegram.org/botbot-token/sendMessage');
    expect(JSON.parse(telegram?.body ?? '{}')).toMatchObject({ chat_id: '42' });

    const webhook = calls.find((call) => call.url === 'https://hooks.example/magflow');
    expect(webhook?.headers['x-magflow-event']).toBe('task.refreshed');
    expect(JSON.parse(webhook?.body ?? '{}')).toMatchObject({
      type: 'task.refreshed',
      data: { taskId: 't1' },
    });
  });

  it('validates channel configuration and reports delivery failures', async () => {
    const db = openDatabase(':memory:');
    const errors: unknown[] = [];
    const notifications = new NotificationService(db, fakeFetch([], 500), (error) =>
      errors.push(error),
    );

    expect(() =>
      notifications.create({ name: 'x', kind: 'ntfy', enabled: true, events: [], config: {} }),
    ).toThrow('缺少 ntfy topic');
    expect(() =>
      notifications.create({
        name: 'x',
        kind: 'webhook',
        enabled: true,
        events: [],
        config: { url: 'ftp://nope' },
      }),
    ).toThrow('http');

    notifications.create({
      name: 'Hook',
      kind: 'webhook',
      enabled: true,
      events: [],
      config: { url: 'https://hooks.example/magflow' },
    });

    const results = await notifications.dispatch(EVENT);
    expect(results[0]?.ok).toBe(false);
    expect(results[0]?.error).toContain('500');
    expect(errors).toHaveLength(1);
  });
});

describe('event driven notifications', () => {
  it('emits task.refreshed when a refresh queues a new download', async () => {
    const db = openDatabase(':memory:');
    const bus = new EventBus();
    const events: AppEvent[] = [];
    bus.on((event) => events.push(event));

    const tasks = new TaskService(
      db,
      async () => ({
        query: 'matrix',
        results: [
          {
            title: 'Matrix 1999 1080p',
            magnet: 'magnet:?xt=urn:btih:abcdef',
            siteId: 'site-1',
            seeders: 50,
            sizeBytes: 2_000_000_000,
            category: 'movie',
            publishedAt: null,
            infoHash: 'abcdef',
          },
        ],
        failures: [],
      }),
      async () => {},
      undefined,
      (event) => bus.emit(event),
    );

    const task = tasks.create({
      name: '追剧',
      query: 'matrix',
      siteIds: [],
      intervalSec: 3600,
      refreshLimit: 0,
      downloadLimit: 5,
      autoDownload: true,
      minSeeders: null,
      includeKeywords: [],
      excludeKeywords: [],
      maxSizeGb: null,
      storageId: null,
      postAction: 'keep',
    });

    await tasks.refresh(task.id);
    expect(events.map((event) => event.type)).toContain('task.refreshed');
    expect(events[0]?.data).toMatchObject({ taskId: task.id, added: 1 });
  });
});

describe('notification API', () => {
  it('lets admins manage channels while members are rejected', async () => {
    const calls: FetchCall[] = [];
    const db = openDatabase(':memory:');
    const app = buildApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      db,
      notificationFetch: fakeFetch(calls),
    });

    try {
      const register = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { username: 'admin', password: 'correct-horse-9' },
      });
      const token = register.json().accessToken as string;

      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/notifications',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          name: 'Hook',
          kind: 'webhook',
          config: { url: 'https://hooks.example/magflow' },
        },
      });
      expect(created.statusCode).toBe(201);
      const id = created.json().channel.id as string;
      expect(created.json().channel.detail).toBe('https://hooks.example/magflow');

      const tested = await app.inject({
        method: 'POST',
        url: `/api/v1/notifications/${id}/test`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(tested.statusCode).toBe(200);
      expect(calls).toHaveLength(1);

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
        method: 'GET',
        url: '/api/v1/notifications',
        headers: { authorization: `Bearer ${memberToken}` },
      });
      expect(forbidden.statusCode).toBe(403);

      const deleted = await app.inject({
        method: 'DELETE',
        url: `/api/v1/notifications/${id}`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(deleted.statusCode).toBe(204);
    } finally {
      await app.close();
      db.close();
    }
  });
});
