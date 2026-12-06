import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppEvent } from '@magflow/shared';
import { openDatabase } from '../src/db/index.js';
import type { Db } from '../src/db/index.js';
import { StoragesService } from '../src/services/storages.js';
import {
  TransferService,
  type TorrentDownloader,
  type TorrentSnapshot,
} from '../src/services/transfers.js';

const cleanups: Array<() => Promise<void>> = [];
const NOW = Date.parse('2026-01-01T00:00:00.000Z');

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

interface Fixture {
  db: Db;
  storages: StoragesService;
  storageDir: string;
  sourceDir: string;
  removed: Array<{ hash: string; deleteFiles: boolean }>;
  events: AppEvent[];
  makeService: (torrents: TorrentSnapshot[], options?: { clock?: () => number }) => TransferService;
}

async function fixture(): Promise<Fixture> {
  const storageDir = await mkdtemp(path.join(tmpdir(), 'magflow-storage-'));
  const sourceDir = await mkdtemp(path.join(tmpdir(), 'magflow-source-'));
  cleanups.push(() => rm(storageDir, { recursive: true, force: true }));
  cleanups.push(() => rm(sourceDir, { recursive: true, force: true }));

  const db = openDatabase(':memory:');
  const storages = new StoragesService(db);
  const removed: Array<{ hash: string; deleteFiles: boolean }> = [];
  const events: AppEvent[] = [];

  const makeService = (torrents: TorrentSnapshot[], options: { clock?: () => number } = {}) => {
    const downloader: TorrentDownloader = {
      async list() {
        return torrents;
      },
      async remove(hash, deleteFiles) {
        removed.push({ hash, deleteFiles });
      },
    };
    return new TransferService(db, downloader, storages, {
      ...options,
      onEvent: (event) => events.push(event),
    });
  };

  return { db, storages, storageDir, sourceDir, removed, events, makeService };
}

function seedTask(
  db: Db,
  storageId: string | null,
  postAction: 'keep' | 'delete_torrent' | 'delete_torrent_and_files' = 'keep',
): string {
  const now = new Date(NOW).toISOString();
  db.prepare(
    `INSERT INTO tasks (id, name, query, site_ids, interval_sec, refresh_limit, refresh_count,
       next_refresh_at, status, auto_download, download_limit, include_keywords, exclude_keywords,
       storage_id, post_action, created_at, updated_at)
     VALUES ('task-1', '追剧', 'matrix', '[]', 3600, 0, 0, ?, 'active', 1, 5, '[]', '[]', ?, ?, ?, ?)`,
  ).run(now, storageId, postAction, now, now);

  db.prepare(
    `INSERT INTO downloads (id, task_id, info_hash, title, magnet, status, created_at)
     VALUES ('dl-1', 'task-1', 'aaaa', 'Matrix', 'magnet:?xt=urn:btih:aaaa', 'queued', ?)`,
  ).run(now);

  return 'dl-1';
}

function downloadRow(db: Db) {
  return db.prepare('SELECT * FROM downloads WHERE id = ?').get('dl-1') as {
    status: string;
    progress: number;
    remote_path: string | null;
    uploaded_at: string | null;
    error: string | null;
    torrent_deleted: number;
  };
}

describe('TransferService', () => {
  it('uploads a finished file to local storage and applies the post action', async () => {
    const ctx = await fixture();
    const storage = ctx.storages.create({
      name: 'NAS',
      kind: 'local',
      enabled: true,
      config: { directory: ctx.storageDir },
    });

    const movieDir = path.join(ctx.sourceDir, 'Matrix.1999');
    await mkdir(movieDir, { recursive: true });
    await writeFile(path.join(movieDir, 'matrix.mkv'), 'fake-video-bytes');

    seedTask(ctx.db, storage.id, 'delete_torrent');
    const transfer = ctx.makeService([
      {
        hash: 'AAAA',
        name: 'Matrix.1999',
        progress: 1,
        savePath: ctx.sourceDir,
        contentPath: movieDir,
        state: 'uploading',
      },
    ]);

    const result = await transfer.sync();
    expect(result).toEqual({ tracked: 1, uploaded: 1, failed: 0 });

    const row = downloadRow(ctx.db);
    expect(row.status).toBe('uploaded');
    expect(row.progress).toBe(1);
    expect(row.uploaded_at).not.toBeNull();
    expect(row.remote_path).toBe(path.join(ctx.storageDir, 'Matrix.1999'));

    const uploaded = await readFile(path.join(ctx.storageDir, 'Matrix.1999', 'matrix.mkv'), 'utf8');
    expect(uploaded).toBe('fake-video-bytes');

    expect(ctx.removed).toEqual([{ hash: 'AAAA', deleteFiles: false }]);
    expect(row.torrent_deleted).toBe(1);
    expect(ctx.events.map((event) => event.type)).toContain('download.uploaded');
  });

  it('tracks progress while downloading and uploads only once', async () => {
    const ctx = await fixture();
    const storage = ctx.storages.create({
      name: 'NAS',
      kind: 'local',
      enabled: true,
      config: { directory: ctx.storageDir },
    });
    seedTask(ctx.db, storage.id);

    const file = path.join(ctx.sourceDir, 'movie.mkv');
    await writeFile(file, 'bytes');

    const torrent: TorrentSnapshot = {
      hash: 'aaaa',
      name: 'movie.mkv',
      progress: 0.4,
      savePath: ctx.sourceDir,
      contentPath: file,
      state: 'downloading',
    };
    const transfer = ctx.makeService([torrent]);

    await transfer.sync();
    expect(downloadRow(ctx.db).status).toBe('downloading');
    expect(downloadRow(ctx.db).progress).toBe(0.4);

    torrent.progress = 1;
    const second = await transfer.sync();
    expect(second.uploaded).toBe(1);

    const third = await transfer.sync();
    expect(third.uploaded).toBe(0);
    expect(third.tracked).toBe(0);
  });

  it('fails with a clear error when no storage is configured', async () => {
    const ctx = await fixture();
    seedTask(ctx.db, null);

    const transfer = ctx.makeService([
      {
        hash: 'aaaa',
        name: 'Matrix',
        progress: 1,
        savePath: ctx.sourceDir,
        contentPath: path.join(ctx.sourceDir, 'Matrix'),
        state: 'uploading',
      },
    ]);

    const result = await transfer.sync();
    expect(result.failed).toBe(1);
    expect(downloadRow(ctx.db).status).toBe('failed');
    expect(downloadRow(ctx.db).error).toBe('未配置上传存储');
  });

  it('retries failed uploads only after the cooldown', async () => {
    const ctx = await fixture();
    const storage = ctx.storages.create({
      name: 'NAS',
      kind: 'local',
      enabled: true,
      config: { directory: ctx.storageDir },
    });
    seedTask(ctx.db, storage.id);

    let now = NOW;
    const transfer = ctx.makeService(
      [
        {
          hash: 'aaaa',
          name: 'Matrix',
          progress: 1,
          savePath: ctx.sourceDir,
          contentPath: path.join(ctx.sourceDir, 'missing-file'),
          state: 'uploading',
        },
      ],
      { clock: () => now },
    );

    const first = await transfer.sync();
    expect(first.failed).toBe(1);

    const second = await transfer.sync();
    expect(second.failed).toBe(0);

    now += 6 * 60 * 1000;
    const third = await transfer.sync();
    expect(third.failed).toBe(1);
  });
});
