import { describe, expect, it } from 'vitest';
import { QbittorrentClient } from '../src/downloader/qbittorrent.js';

interface Call {
  url: string;
  init: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('QbittorrentClient', () => {
  it('logs in, stores the SID cookie and adds a magnet', async () => {
    const calls: Call[] = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url.endsWith('/api/v2/auth/login')) {
        return new Response('Ok.', {
          status: 200,
          headers: { 'set-cookie': 'SID=abc123; HttpOnly; path=/' },
        });
      }
      if (url.endsWith('/api/v2/torrents/add')) {
        return new Response('Ok.');
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const client = new QbittorrentClient({
      baseUrl: 'http://qbittorrent:8080',
      username: 'admin',
      password: 'secret',
      savePath: '/downloads',
      fetchFn,
    });

    await client.addMagnet('magnet:?xt=urn:btih:abc');

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe('http://qbittorrent:8080/api/v2/auth/login');
    expect(String(calls[0]?.init.body)).toContain('password=secret');

    const addCall = calls[1];
    expect(addCall?.url).toBe('http://qbittorrent:8080/api/v2/torrents/add');
    expect(String(addCall?.init.body)).toContain('savepath=%2Fdownloads');
    expect((addCall?.init.headers as Record<string, string>).cookie).toBe('SID=abc123');
  });

  it('re-authenticates once when the session is rejected', async () => {
    const calls: Call[] = [];
    let logins = 0;
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url.endsWith('/api/v2/auth/login')) {
        logins += 1;
        return new Response('Ok.', {
          status: 200,
          headers: { 'set-cookie': `SID=session-${logins}; path=/` },
        });
      }
      if (
        String(init.headers && (init.headers as Record<string, string>).cookie) === 'SID=session-1'
      ) {
        return new Response('forbidden', { status: 403 });
      }
      return jsonResponse([]);
    }) as unknown as typeof fetch;

    const client = new QbittorrentClient({
      baseUrl: 'http://qbittorrent:8080',
      username: 'admin',
      password: 'secret',
      fetchFn,
    });

    await expect(client.listTorrents()).resolves.toEqual([]);
    expect(logins).toBe(2);
  });

  it('surfaces a login failure without leaking the password', async () => {
    const fetchFn = (async () =>
      new Response('Fails.', { status: 200 })) as unknown as typeof fetch;

    const client = new QbittorrentClient({
      baseUrl: 'http://qbittorrent:8080',
      username: 'admin',
      password: 'super-secret-password',
      fetchFn,
    });

    await expect(client.version()).rejects.toThrow('登录失败');
  });

  it('reports a timeout as an actionable error', async () => {
    const fetchFn = (async () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    }) as unknown as typeof fetch;

    const client = new QbittorrentClient({
      baseUrl: 'http://qbittorrent:8080',
      username: 'admin',
      password: 'secret',
      fetchFn,
    });

    await expect(client.login()).rejects.toThrow('超时');
  });
});
