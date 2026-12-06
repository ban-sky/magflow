import { randomUUID } from 'node:crypto';
import type {
  AppEvent,
  CreateNotificationChannelInput,
  NotificationChannel,
  NotificationKind,
  UpdateNotificationChannelInput,
} from '@magflow/shared';
import type { Db } from '../db/index.js';
import type { EventBus } from '../events.js';
import {
  channelDetail,
  channelSenders,
  validateChannelConfig,
  type ChannelRecord,
} from '../notifications/channels.js';

interface ChannelRow {
  id: string;
  name: string;
  kind: string;
  config: string;
  events: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface DispatchResult {
  channelId: string;
  ok: boolean;
  error?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function parseRecord(value: string): Record<string, string | number | boolean> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Record<string, string | number | boolean>)
      : {};
  } catch {
    return {};
  }
}

function parseEvents(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly onError: (error: unknown) => void = console.error,
  ) {}

  list(): NotificationChannel[] {
    const rows = this.db
      .prepare('SELECT * FROM notification_channels ORDER BY created_at ASC')
      .all() as ChannelRow[];
    return rows.map((row) => this.toChannel(row));
  }

  get(id: string): NotificationChannel {
    return this.toChannel(this.row(id));
  }

  create(input: CreateNotificationChannelInput): NotificationChannel {
    validateChannelConfig(input.kind, input.config);
    const id = randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO notification_channels (id, name, kind, config, events, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.kind,
        JSON.stringify(input.config),
        JSON.stringify(input.events),
        input.enabled ? 1 : 0,
        now,
        now,
      );

    return this.get(id);
  }

  update(id: string, input: UpdateNotificationChannelInput): NotificationChannel {
    const current = this.row(id);
    const kind = current.kind as NotificationKind;
    const config = input.config ?? parseRecord(current.config);
    validateChannelConfig(kind, config);

    this.db
      .prepare(
        `UPDATE notification_channels
         SET name = ?, config = ?, events = ?, enabled = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name ?? current.name,
        JSON.stringify(config),
        JSON.stringify(input.events ?? parseEvents(current.events)),
        input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0,
        nowIso(),
        id,
      );

    return this.get(id);
  }

  remove(id: string): void {
    const result = this.db.prepare('DELETE FROM notification_channels WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw new Error('通知通道不存在');
    }
  }

  async test(id: string): Promise<void> {
    const channel = this.toRecord(this.row(id));
    await channelSenders[channel.kind](channel, this.sampleEvent(), this.fetchFn);
  }

  /** Fan out one event to every enabled channel that subscribed to its type. */
  async dispatch(event: AppEvent): Promise<DispatchResult[]> {
    const rows = this.db
      .prepare('SELECT * FROM notification_channels WHERE enabled = 1')
      .all() as ChannelRow[];

    const results = await Promise.all(
      rows.map(async (row): Promise<DispatchResult | null> => {
        const channel = this.toRecord(row);
        if (channel.events.length > 0 && !channel.events.includes(event.type)) {
          return null;
        }

        try {
          await channelSenders[channel.kind](channel, event, this.fetchFn);
          return { channelId: channel.id, ok: true };
        } catch (error) {
          this.onError(error);
          return {
            channelId: channel.id,
            ok: false,
            error: error instanceof Error ? error.message : '发送失败',
          };
        }
      }),
    );

    return results.filter((result): result is DispatchResult => result !== null);
  }

  subscribe(bus: EventBus): () => void {
    return bus.on((event) => {
      void this.dispatch(event).catch((error: unknown) => this.onError(error));
    });
  }

  private sampleEvent(): AppEvent {
    return {
      type: 'task.refreshed',
      title: 'MagFlow 测试通知',
      body: '通知通道配置成功，后续任务事件会推送到这里。',
      at: nowIso(),
    };
  }

  private row(id: string): ChannelRow {
    const row = this.db.prepare('SELECT * FROM notification_channels WHERE id = ?').get(id) as
      ChannelRow | undefined;
    if (!row) {
      throw new Error('通知通道不存在');
    }
    return row;
  }

  private toRecord(row: ChannelRow): ChannelRecord {
    return {
      id: row.id,
      name: row.name,
      kind: row.kind as NotificationKind,
      config: parseRecord(row.config),
      events: parseEvents(row.events),
      enabled: row.enabled === 1,
    };
  }

  private toChannel(row: ChannelRow): NotificationChannel {
    const record = this.toRecord(row);
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      enabled: record.enabled,
      events: record.events,
      detail: channelDetail(record.kind, record.config),
      createdAt: row.created_at,
    };
  }
}
