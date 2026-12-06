import { randomUUID } from 'node:crypto';
import type { CreateSiteInput, SiteKind, SitePublic, UpdateSiteInput } from '@magflow/shared';
import type { Db } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';

interface SiteRow {
  id: string;
  name: string;
  kind: string;
  url: string;
  api_key: string | null;
  options: string;
  enabled: number;
  min_interval_sec: number;
  last_fetch_at: string | null;
  created_at: string;
}

const COLUMNS =
  'id, name, kind, url, api_key, options, enabled, min_interval_sec, last_fetch_at, created_at';

function assertHttpUrl(value: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw badRequest('站点地址必须是合法 URL', 'invalid_site_url');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badRequest('站点地址必须是 http(s) URL', 'invalid_site_url');
  }
}

function toPublic(row: SiteRow): SitePublic {
  let options: Record<string, unknown> = {};
  try {
    options = JSON.parse(row.options) as Record<string, unknown>;
  } catch {
    options = {};
  }
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as SiteKind,
    url: row.url,
    apiKey: row.api_key,
    options,
    enabled: row.enabled === 1,
    minIntervalSec: row.min_interval_sec,
    lastFetchAt: row.last_fetch_at,
    createdAt: row.created_at,
  };
}

export class SitesService {
  constructor(private readonly db: Db) {}

  list(includeDisabled = false): SitePublic[] {
    const sql = includeDisabled
      ? `SELECT ${COLUMNS} FROM sites ORDER BY created_at ASC`
      : `SELECT ${COLUMNS} FROM sites WHERE enabled = 1 ORDER BY created_at ASC`;
    return (this.db.prepare(sql).all() as SiteRow[]).map(toPublic);
  }

  listEnabled(ids?: string[]): SitePublic[] {
    if (ids === undefined) {
      return (
        this.db.prepare(`SELECT ${COLUMNS} FROM sites WHERE enabled = 1`).all() as SiteRow[]
      ).map(toPublic);
    }
    if (ids.length === 0) {
      return [];
    }
    const placeholders = ids.map(() => '?').join(', ');
    return (
      this.db
        .prepare(`SELECT ${COLUMNS} FROM sites WHERE enabled = 1 AND id IN (${placeholders})`)
        .all(...ids) as SiteRow[]
    ).map(toPublic);
  }

  get(id: string): SitePublic {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM sites WHERE id = ?`).get(id) as
      SiteRow | undefined;
    if (!row) {
      throw notFound('站点不存在', 'site_not_found');
    }
    return toPublic(row);
  }

  create(input: CreateSiteInput): SitePublic {
    assertHttpUrl(input.url);
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO sites (id, name, kind, url, api_key, options, enabled, min_interval_sec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        input.name,
        input.kind,
        input.url,
        input.apiKey ?? null,
        JSON.stringify(input.options),
        input.enabled ? 1 : 0,
        input.minIntervalSec,
        now,
        now,
      );
    return this.get(id);
  }

  update(id: string, patch: UpdateSiteInput): SitePublic {
    const current = this.get(id);
    if (patch.url !== undefined) {
      assertHttpUrl(patch.url);
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        'UPDATE sites SET name = ?, kind = ?, url = ?, api_key = ?, options = ?, enabled = ?, min_interval_sec = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        patch.name ?? current.name,
        patch.kind ?? current.kind,
        patch.url ?? current.url,
        patch.apiKey ?? current.apiKey,
        JSON.stringify(patch.options ?? current.options),
        (patch.enabled ?? current.enabled) ? 1 : 0,
        patch.minIntervalSec ?? current.minIntervalSec,
        now,
        id,
      );
    return this.get(id);
  }

  remove(id: string): void {
    const result = this.db.prepare('DELETE FROM sites WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw notFound('站点不存在', 'site_not_found');
    }
  }
}
