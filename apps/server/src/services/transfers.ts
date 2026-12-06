import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { AppEvent } from '@magflow/shared';
import type { Db } from '../db/index.js';
import type { StoragesService } from './storages.js';

export interface TorrentSnapshot {
  hash: string;
  name: string;
  progress: number;
  savePath: string;
  contentPath: string | null;
  state: string;
}

export interface TorrentDownloader {
  list(): Promise<TorrentSnapshot[]>;
  remove(hash: string, deleteFiles: boolean): Promise<void>;
}

export interface TransferSyncResult {
  tracked: number;
  uploaded: number;
  failed: number;
}

export interface TransferOptions {
  clock?: () => number;
  retryMs?: number;
  onEvent?: (event: AppEvent) => void;
}

interface PendingRow {
  id: string;
  info_hash: string;
  title: string;
  status: string;
  task_storage_id: string | null;
  post_action: string;
  task_name: string;
  attempt_at: string | null;
}

const COMPLETE = 0.999;

/**
 * Watches the downloader, uploads finished torrents to the configured storage and
 * applies the task's post-upload policy. Safe to call every scheduler tick: uploaded
 * rows are never uploaded twice and failures are retried with a cooldown.
 */
export class TransferService {
  private readonly clock: () => number;
  private readonly retryMs: number;
  private readonly onEvent: (event: AppEvent) => void;

  constructor(
    private readonly db: Db,
    private readonly downloader: TorrentDownloader,
    private readonly storages: StoragesService,
    options: TransferOptions = {},
  ) {
    this.clock = options.clock ?? Date.now;
    this.retryMs = options.retryMs ?? 5 * 60 * 1000;
    this.onEvent = options.onEvent ?? (() => {});
  }

  async sync(): Promise<TransferSyncResult> {
    const torrents = await this.downloader.list();
    const byHash = new Map(torrents.map((torrent) => [torrent.hash.toLowerCase(), torrent]));

    const rows = this.db
      .prepare(
        `SELECT d.id, d.info_hash, d.title, d.status, d.attempt_at,
                t.storage_id AS task_storage_id, t.post_action, t.name AS task_name
         FROM downloads d
         JOIN tasks t ON t.id = d.task_id
         WHERE d.uploaded_at IS NULL`,
      )
      .all() as PendingRow[];

    const now = this.clock();
    let tracked = 0;
    let uploaded = 0;
    let failed = 0;

    for (const row of rows) {
      const torrent = byHash.get(row.info_hash.toLowerCase());
      if (!torrent) {
        continue;
      }
      tracked += 1;

      if (torrent.progress < COMPLETE) {
        this.db
          .prepare("UPDATE downloads SET progress = ?, status = 'downloading' WHERE id = ?")
          .run(torrent.progress, row.id);
        continue;
      }

      if (row.status === 'failed' && row.attempt_at) {
        const lastAttempt = Date.parse(row.attempt_at);
        if (Number.isFinite(lastAttempt) && now - lastAttempt < this.retryMs) {
          continue;
        }
      }

      const storageId = row.task_storage_id ?? this.storages.firstEnabled();
      if (!storageId) {
        this.markFailed(row.id, row.title, '未配置上传存储');
        failed += 1;
        continue;
      }

      const source = torrent.contentPath ?? path.join(torrent.savePath, torrent.name);

      try {
        const stat = await fs.stat(source);
        if (!stat.isDirectory() && !stat.isFile()) {
          throw new Error('下载内容不是文件或目录');
        }

        const adapter = this.storages.adapter(storageId);
        const remotePath = await adapter.upload(source, torrent.name);

        this.db
          .prepare(
            `UPDATE downloads SET status = 'uploaded', progress = 1, storage_id = ?,
               remote_path = ?, uploaded_at = ?, error = NULL WHERE id = ?`,
          )
          .run(storageId, remotePath, new Date(now).toISOString(), row.id);
        uploaded += 1;
        this.onEvent({
          type: 'download.uploaded',
          title: '上传完成',
          body: `「${row.title}」已上传至 ${remotePath}`,
          data: { downloadId: row.id, remotePath },
          at: new Date(now).toISOString(),
        });

        if (row.post_action !== 'keep') {
          await this.downloader.remove(
            torrent.hash,
            row.post_action === 'delete_torrent_and_files',
          );
          this.db.prepare('UPDATE downloads SET torrent_deleted = 1 WHERE id = ?').run(row.id);
        }
      } catch (error) {
        this.markFailed(row.id, row.title, error instanceof Error ? error.message : '上传失败');
        failed += 1;
      }
    }

    return { tracked, uploaded, failed };
  }

  private markFailed(id: string, title: string, message: string): void {
    this.onEvent({
      type: 'download.failed',
      title: '上传失败',
      body: `「${title}」上传失败：${message}`,
      data: { downloadId: id },
      at: new Date(this.clock()).toISOString(),
    });
    this.db
      .prepare("UPDATE downloads SET status = 'failed', error = ?, attempt_at = ? WHERE id = ?")
      .run(message, new Date(this.clock()).toISOString(), id);
  }
}
