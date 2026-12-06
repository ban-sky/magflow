import { describe, expect, it } from 'vitest';
import type { SearchHit, SearchResponse } from '@magflow/shared';
import { openDatabase } from '../src/db/index.js';
import type { Db } from '../src/db/index.js';
import { TaskService } from '../src/services/tasks.js';

const START = Date.parse('2026-01-01T00:00:00.000Z');

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    siteId: 'site-1',
    siteName: 'Tracker',
    title: 'Matrix 1999 1080p',
    magnet: 'magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=matrix',
    infoHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    sizeBytes: 1_000_000_000,
    seeders: 50,
    publishedAt: null,
    ...overrides,
  };
}

function setup(
  options: {
    hits?: SearchHit[];
    now?: () => number;
    downloaderFails?: boolean;
  } = {},
) {
  const db: Db = openDatabase(':memory:');
  let now = START;
  const added: Array<{ magnet: string; title: string }> = [];
  const calls: Array<{ query: string; siteIds?: string[] }> = [];

  const search = async (query: string, siteIds?: string[]): Promise<SearchResponse> => {
    calls.push({ query, siteIds });
    return { query, results: options.hits ?? [hit()], failures: [] };
  };

  const adder = async (magnet: string, title: string) => {
    if (options.downloaderFails) {
      throw new Error('qBittorrent 未配置');
    }
    added.push({ magnet, title });
  };

  const tasks = new TaskService(db, search, adder, options.now ?? (() => now));

  return {
    db,
    tasks,
    added,
    calls,
    advance(ms: number) {
      now += ms;
    },
  };
}

const createDefault = (tasks: TaskService, overrides: Record<string, unknown> = {}) =>
  tasks.create({
    name: '追 Matrix',
    query: 'matrix',
    siteIds: [],
    intervalSec: 60,
    refreshLimit: 0,
    autoDownload: true,
    downloadLimit: 5,
    minSeeders: null,
    includeKeywords: [],
    excludeKeywords: [],
    maxSizeGb: null,
    storageId: null,
    postAction: 'keep',
    ...overrides,
  } as Parameters<TaskService['create']>[0]);

describe('TaskService refresh loop', () => {
  it('refreshes on the first tick and schedules the next run', async () => {
    const ctx = setup();
    const task = createDefault(ctx.tasks);

    expect(task.status).toBe('active');
    expect(task.nextRefreshAt).toBe(new Date(START).toISOString());

    const refreshed = await ctx.tasks.tick();
    expect(refreshed).toEqual([task.id]);
    expect(ctx.added).toHaveLength(1);
    expect(ctx.calls[0]).toEqual({ query: 'matrix', siteIds: undefined });

    const after = ctx.tasks.get(task.id);
    expect(after.refreshCount).toBe(1);
    expect(after.lastRefreshAt).toBe(new Date(START).toISOString());
    expect(after.nextRefreshAt).toBe(new Date(START + 60_000).toISOString());
    expect(ctx.tasks.listDownloads(task.id)).toHaveLength(1);
  });

  it('does not refresh before the interval elapses', async () => {
    const ctx = setup();
    createDefault(ctx.tasks);

    await ctx.tasks.tick();
    ctx.advance(30_000);
    expect(await ctx.tasks.tick()).toEqual([]);
  });

  it('dedupes already queued magnets and stops at the refresh limit', async () => {
    const hits = [
      hit(),
      hit({
        title: 'Matrix 2',
        infoHash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        magnet: 'magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=matrix2',
        seeders: 5,
      }),
    ];
    const ctx = setup({ hits });
    const task = createDefault(ctx.tasks, { refreshLimit: 2, downloadLimit: 5 });

    await ctx.tasks.tick();
    expect(ctx.tasks.listDownloads(task.id)).toHaveLength(2);

    ctx.advance(61_000);
    const second = await ctx.tasks.refresh(task.id);
    expect(second.added).toBe(0);
    expect(second.skipped).toBe(2);

    const after = ctx.tasks.get(task.id);
    expect(after.refreshCount).toBe(2);
    expect(after.status).toBe('completed');
    expect(after.nextRefreshAt).toBeNull();

    ctx.advance(120_000);
    expect(await ctx.tasks.tick()).toEqual([]);
  });

  it('skips paused tasks', async () => {
    const ctx = setup();
    const task = createDefault(ctx.tasks);
    ctx.tasks.update(task.id, { status: 'paused' });

    expect(await ctx.tasks.tick()).toEqual([]);
  });

  it('applies seeder, keyword and size filters', async () => {
    const hits = [
      hit({ title: 'Matrix 1999 1080p', seeders: 50, sizeBytes: 1_000_000_000 }),
      hit({
        title: 'Other movie',
        infoHash: 'cccccccccccccccccccccccccccccccccccccccc',
        magnet: 'magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc&dn=other',
        seeders: 500,
        sizeBytes: 2_000_000_000,
      }),
      hit({
        title: 'Matrix 4K remux',
        infoHash: 'dddddddddddddddddddddddddddddddddddddddd',
        magnet: 'magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&dn=matrix4k',
        seeders: 400,
        sizeBytes: 90_000_000_000,
      }),
    ];
    const ctx = setup({ hits });
    const task = createDefault(ctx.tasks, {
      minSeeders: 10,
      includeKeywords: ['matrix'],
      excludeKeywords: ['remux'],
      maxSizeGb: 50,
    });

    const result = await ctx.tasks.refresh(task.id);
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(2);
    expect(ctx.added[0]?.title).toBe('Matrix 1999 1080p');
  });

  it('records failed additions without aborting the refresh', async () => {
    const ctx = setup({
      downloaderFails: true,
      hits: [
        hit(),
        hit({
          title: 'Matrix 2',
          infoHash: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
          magnet: 'magnet:?xt=urn:btih:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&dn=matrix2',
        }),
      ],
    });
    const task = createDefault(ctx.tasks);

    const result = await ctx.tasks.refresh(task.id);
    expect(result.failed).toBe(2);
    expect(result.added).toBe(0);
    expect(ctx.tasks.listDownloads(task.id).map((download) => download.status)).toEqual([
      'failed',
      'failed',
    ]);
  });

  it('refuses manual refresh of a paused task', async () => {
    const ctx = setup();
    const task = createDefault(ctx.tasks);
    ctx.tasks.update(task.id, { status: 'paused' });

    await expect(ctx.tasks.refresh(task.id)).rejects.toMatchObject({ code: 'task_not_active' });
  });

  it('resumes a paused task with an immediate next run', async () => {
    const ctx = setup();
    const task = createDefault(ctx.tasks);
    ctx.tasks.update(task.id, { status: 'paused' });
    ctx.advance(10_000);
    ctx.tasks.update(task.id, { status: 'active' });

    expect(ctx.tasks.get(task.id).nextRefreshAt).toBe(new Date(START + 10_000).toISOString());
    expect(await ctx.tasks.tick()).toEqual([task.id]);
  });
});
