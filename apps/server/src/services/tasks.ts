import { randomUUID } from 'node:crypto';
import type {
  AppEvent,
  CreateTaskInput,
  Download,
  SearchFailure,
  SearchHit,
  SearchResponse,
  PostAction,
  Task,
  TaskStatus,
  UpdateTaskInput,
} from '@magflow/shared';
import type { Db } from '../db/index.js';
import type { MagnetAdder } from '../downloader/qbittorrent.js';
import { AppError, notFound } from '../lib/errors.js';

export type SearchRunner = (query: string, siteIds?: string[]) => Promise<SearchResponse>;

export interface RefreshResult {
  task: Task;
  added: number;
  skipped: number;
  failed: number;
  failures: SearchFailure[];
}

interface TaskRow {
  id: string;
  name: string;
  query: string;
  site_ids: string;
  interval_sec: number;
  refresh_limit: number;
  refresh_count: number;
  last_refresh_at: string | null;
  next_refresh_at: string | null;
  status: string;
  auto_download: number;
  download_limit: number;
  min_seeders: number | null;
  include_keywords: string;
  exclude_keywords: string;
  max_size_gb: number | null;
  storage_id: string | null;
  post_action: string;
  created_at: string;
  updated_at: string;
}

const iso = (ms: number): string => new Date(ms).toISOString();

export class TaskService {
  private readonly running = new Set<string>();

  constructor(
    private readonly db: Db,
    private readonly search: SearchRunner,
    private readonly adder: MagnetAdder,
    private readonly clock: () => number = Date.now,
    private readonly onEvent: (event: AppEvent) => void = () => {},
  ) {}

  list(): Task[] {
    const rows = this.db.prepare('SELECT * FROM tasks ORDER BY created_at ASC').all() as TaskRow[];
    return rows.map(toTask);
  }

  get(id: string): Task {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!row) {
      throw notFound('task_not_found', '任务不存在');
    }
    return toTask(row);
  }

  create(input: CreateTaskInput): Task {
    const now = this.clock();
    const id = randomUUID();

    this.db
      .prepare(
        `INSERT INTO tasks (
           id, name, query, site_ids, interval_sec, refresh_limit, refresh_count,
           last_refresh_at, next_refresh_at, status, auto_download, download_limit,
           min_seeders, include_keywords, exclude_keywords, max_size_gb, storage_id, post_action,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.query,
        JSON.stringify(input.siteIds),
        input.intervalSec,
        input.refreshLimit,
        iso(now),
        input.autoDownload ? 1 : 0,
        input.downloadLimit,
        input.minSeeders,
        JSON.stringify(input.includeKeywords),
        JSON.stringify(input.excludeKeywords),
        input.maxSizeGb,
        input.storageId,
        input.postAction,
        iso(now),
        iso(now),
      );

    return this.get(id);
  }

  update(id: string, input: UpdateTaskInput): Task {
    const current = this.get(id);
    const now = this.clock();
    const merged = { ...current, ...input };

    let nextRefreshAt = current.nextRefreshAt;
    if (merged.status !== 'active') {
      nextRefreshAt = null;
    } else if (current.status !== 'active') {
      nextRefreshAt = iso(now);
    } else if (input.intervalSec !== undefined && input.intervalSec !== current.intervalSec) {
      nextRefreshAt = iso(
        (current.lastRefreshAt ? Date.parse(current.lastRefreshAt) : now) +
          input.intervalSec * 1000,
      );
    }

    this.db
      .prepare(
        `UPDATE tasks SET
           name = ?, query = ?, site_ids = ?, interval_sec = ?, refresh_limit = ?,
           status = ?, auto_download = ?, download_limit = ?, min_seeders = ?,
           include_keywords = ?, exclude_keywords = ?, max_size_gb = ?,
           storage_id = ?, post_action = ?, next_refresh_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        merged.name,
        merged.query,
        JSON.stringify(merged.siteIds),
        merged.intervalSec,
        merged.refreshLimit,
        merged.status,
        merged.autoDownload ? 1 : 0,
        merged.downloadLimit,
        merged.minSeeders,
        JSON.stringify(merged.includeKeywords),
        JSON.stringify(merged.excludeKeywords),
        merged.maxSizeGb,
        merged.storageId,
        merged.postAction,
        nextRefreshAt,
        iso(now),
        id,
      );

    return this.get(id);
  }

  remove(id: string): void {
    const result = this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw notFound('task_not_found', '任务不存在');
    }
  }

  listDownloads(taskId: string): Download[] {
    const rows = this.db
      .prepare('SELECT * FROM downloads WHERE task_id = ? ORDER BY created_at DESC')
      .all(taskId) as Array<{
      id: string;
      task_id: string;
      title: string;
      magnet: string;
      site_id: string | null;
      status: string;
      progress: number;
      remote_path: string | null;
      error: string | null;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      title: row.title,
      magnet: row.magnet,
      siteId: row.site_id,
      status: row.status as Download['status'],
      progress: row.progress,
      remotePath: row.remote_path,
      error: row.error,
      createdAt: row.created_at,
    }));
  }

  async refresh(id: string): Promise<RefreshResult> {
    if (this.running.has(id)) {
      throw new AppError(409, 'refresh_in_progress', '该任务正在刷新');
    }

    this.running.add(id);
    try {
      return await this.runRefresh(id);
    } finally {
      this.running.delete(id);
    }
  }

  /** Refreshes every task whose next_refresh_at is due. Returns refreshed task ids. */
  async tick(): Promise<string[]> {
    const now = iso(this.clock());
    const due = this.db
      .prepare(
        `SELECT id FROM tasks
         WHERE status = 'active' AND next_refresh_at IS NOT NULL AND next_refresh_at <= ?
         ORDER BY next_refresh_at ASC LIMIT 20`,
      )
      .all(now) as Array<{ id: string }>;

    const refreshed: string[] = [];
    for (const row of due) {
      try {
        await this.runRefresh(row.id);
        refreshed.push(row.id);
      } catch {
        // A failing task must not stop the others; failures are logged by the caller.
      }
    }
    return refreshed;
  }

  private async runRefresh(id: string): Promise<RefreshResult> {
    const task = this.get(id);
    if (task.status !== 'active') {
      throw new AppError(409, 'task_not_active', '任务未处于运行状态');
    }

    const now = this.clock();
    const response = await this.search(task.query, task.siteIds.length ? task.siteIds : undefined);

    const existing = new Set(
      (
        this.db.prepare('SELECT info_hash FROM downloads WHERE task_id = ?').all(id) as Array<{
          info_hash: string;
        }>
      ).map((row) => row.info_hash),
    );

    const candidates: SearchHit[] = [];
    let skipped = 0;
    for (const hit of response.results) {
      if (!shouldKeep(hit, task)) {
        skipped += 1;
        continue;
      }
      const key = hit.infoHash ?? hit.magnet;
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      existing.add(key);
      candidates.push(hit);
    }

    const selected = candidates.slice(0, task.downloadLimit);
    let added = 0;
    let failed = 0;

    for (const hit of selected) {
      const insert = this.db.prepare(
        `INSERT OR IGNORE INTO downloads (id, task_id, info_hash, title, magnet, site_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`,
      );

      if (task.autoDownload) {
        try {
          await this.adder(hit.magnet, hit.title);
          insert.run(
            randomUUID(),
            id,
            hit.infoHash ?? hit.magnet,
            hit.title,
            hit.magnet,
            hit.siteId ?? null,
            iso(now),
          );
          added += 1;
        } catch {
          insert.run(
            randomUUID(),
            id,
            hit.infoHash ?? hit.magnet,
            hit.title,
            hit.magnet,
            hit.siteId ?? null,
            iso(now),
          );
          this.db
            .prepare("UPDATE downloads SET status = 'failed' WHERE task_id = ? AND info_hash = ?")
            .run(id, hit.infoHash ?? hit.magnet);
          failed += 1;
        }
      } else {
        insert.run(
          randomUUID(),
          id,
          hit.infoHash ?? hit.magnet,
          hit.title,
          hit.magnet,
          hit.siteId ?? null,
          iso(now),
        );
        added += 1;
      }
    }

    const refreshCount = task.refreshCount + 1;
    const completed = task.refreshLimit > 0 && refreshCount >= task.refreshLimit;
    const nextRefreshAt = completed ? null : iso(now + task.intervalSec * 1000);
    const status: TaskStatus = completed ? 'completed' : task.status;

    this.db
      .prepare(
        `UPDATE tasks SET refresh_count = ?, last_refresh_at = ?, next_refresh_at = ?,
           status = ?, updated_at = ? WHERE id = ?`,
      )
      .run(refreshCount, iso(now), nextRefreshAt, status, iso(now), id);

    const updated = this.get(id);

    if (added > 0) {
      this.onEvent({
        type: 'task.refreshed',
        title: `「${task.name}」发现新资源`,
        body: `新增 ${added} 个下载任务，跳过 ${skipped} 个，失败 ${failed} 个。`,
        data: { taskId: id, added, skipped, failed },
        at: iso(now),
      });
    }

    if (completed) {
      this.onEvent({
        type: 'task.completed',
        title: `「${task.name}」已完成`,
        body: `已刷新 ${refreshCount} 次，任务自动停止。`,
        data: { taskId: id, refreshCount },
        at: iso(now),
      });
    }

    return { task: updated, added, skipped, failed, failures: response.failures };
  }
}

export function shouldKeep(hit: SearchHit, task: Task): boolean {
  if (task.minSeeders !== null && (hit.seeders ?? 0) < task.minSeeders) {
    return false;
  }

  const title = hit.title.toLowerCase();
  if (
    task.includeKeywords.length > 0 &&
    !task.includeKeywords.some((keyword) => title.includes(keyword.toLowerCase()))
  ) {
    return false;
  }
  if (task.excludeKeywords.some((keyword) => title.includes(keyword.toLowerCase()))) {
    return false;
  }

  if (task.maxSizeGb !== null && hit.sizeBytes !== null) {
    if (hit.sizeBytes > task.maxSizeGb * 1e9) {
      return false;
    }
  }

  return true;
}

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    name: row.name,
    query: row.query,
    siteIds: JSON.parse(row.site_ids) as string[],
    intervalSec: row.interval_sec,
    refreshLimit: row.refresh_limit,
    refreshCount: row.refresh_count,
    lastRefreshAt: row.last_refresh_at,
    nextRefreshAt: row.next_refresh_at,
    status: row.status as TaskStatus,
    autoDownload: row.auto_download === 1,
    downloadLimit: row.download_limit,
    minSeeders: row.min_seeders,
    includeKeywords: JSON.parse(row.include_keywords) as string[],
    excludeKeywords: JSON.parse(row.exclude_keywords) as string[],
    maxSizeGb: row.max_size_gb,
    storageId: row.storage_id,
    postAction: row.post_action as PostAction,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
