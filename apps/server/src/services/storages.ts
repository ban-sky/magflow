import { randomUUID } from 'node:crypto';
import type { CreateStorageInput, Storage, UpdateStorageInput } from '@magflow/shared';
import type { Db } from '../db/index.js';
import { notFound } from '../lib/errors.js';
import { createStorageAdapter, type StorageAdapter } from '../storage/adapters.js';

interface StorageRow {
  id: string;
  name: string;
  kind: string;
  config: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export class StoragesService {
  constructor(private readonly db: Db) {}

  list(): Storage[] {
    const rows = this.db
      .prepare('SELECT * FROM storages ORDER BY created_at ASC')
      .all() as StorageRow[];
    return rows.map(toStorage);
  }

  get(id: string): Storage {
    return toStorage(this.row(id));
  }

  getConfig(id: string): Record<string, unknown> {
    return JSON.parse(this.row(id).config) as Record<string, unknown>;
  }

  adapter(id: string): StorageAdapter {
    return createStorageAdapter(this.row(id).kind, this.getConfig(id));
  }

  async test(id: string): Promise<void> {
    await this.adapter(id).test();
  }

  /** First enabled storage, used when a task does not pin one. */
  firstEnabled(): string | null {
    const row = this.db
      .prepare('SELECT id FROM storages WHERE enabled = 1 ORDER BY created_at ASC LIMIT 1')
      .get() as { id: string } | undefined;
    return row?.id ?? null;
  }

  create(input: CreateStorageInput): Storage {
    const id = randomUUID();
    const now = new Date().toISOString();
    const config = JSON.stringify(input.config);
    createStorageAdapter(input.kind, input.config);

    this.db
      .prepare(
        `INSERT INTO storages (id, name, kind, config, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.name, input.kind, config, input.enabled ? 1 : 0, now, now);

    return this.get(id);
  }

  update(id: string, input: UpdateStorageInput): Storage {
    const current = this.row(id);
    const config = input.config ? JSON.stringify(input.config) : current.config;
    if (input.config) {
      createStorageAdapter(current.kind, input.config);
    }

    this.db
      .prepare('UPDATE storages SET name = ?, enabled = ?, config = ?, updated_at = ? WHERE id = ?')
      .run(
        input.name ?? current.name,
        input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0,
        config,
        new Date().toISOString(),
        id,
      );

    return this.get(id);
  }

  remove(id: string): void {
    const result = this.db.prepare('DELETE FROM storages WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw notFound('storage_not_found', '存储不存在');
    }
  }

  private row(id: string): StorageRow {
    const row = this.db.prepare('SELECT * FROM storages WHERE id = ?').get(id) as
      StorageRow | undefined;
    if (!row) {
      throw notFound('storage_not_found', '存储不存在');
    }
    return row;
  }
}

function toStorage(row: StorageRow): Storage {
  const config = JSON.parse(row.config) as Record<string, unknown>;
  const detail =
    row.kind === 'local'
      ? String(config.directory ?? '')
      : `${String(config.baseUrl ?? '')}${String(config.rootPath ?? '/')}`;

  return {
    id: row.id,
    name: row.name,
    kind: row.kind as Storage['kind'],
    enabled: row.enabled === 1,
    detail,
    createdAt: row.created_at,
  };
}
