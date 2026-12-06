import type { AppEvent, NotificationKind } from '@magflow/shared';

export interface ChannelRecord {
  id: string;
  name: string;
  kind: NotificationKind;
  config: Record<string, string | number | boolean>;
  events: string[];
  enabled: boolean;
}

export type ChannelSender = (
  channel: ChannelRecord,
  event: AppEvent,
  fetchFn: typeof fetch,
) => Promise<void>;

function required(config: ChannelRecord['config'], key: string, label: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`缺少 ${label}`);
  }
  return value.trim();
}

function optional(config: ChannelRecord['config'], key: string): string | undefined {
  const value = config[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

async function expectOk(response: Response, label: string): Promise<void> {
  if (response.ok) {
    return;
  }
  throw new Error(`${label} 返回 HTTP ${response.status}`);
}

const sendNtfy: ChannelSender = async (channel, event, fetchFn) => {
  const serverUrl = trimTrailingSlash(optional(channel.config, 'serverUrl') ?? 'https://ntfy.sh');
  const topic = required(channel.config, 'topic', 'ntfy topic');
  const headers: Record<string, string> = {
    Title: event.title,
    Priority: 'default',
    Tags: 'magflow',
  };
  const token = optional(channel.config, 'token');
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  const response = await fetchFn(`${serverUrl}/${encodeURIComponent(topic)}`, {
    method: 'POST',
    headers,
    body: event.body,
  });
  await expectOk(response, 'ntfy');
};

const sendBark: ChannelSender = async (channel, event, fetchFn) => {
  const serverUrl = trimTrailingSlash(
    optional(channel.config, 'serverUrl') ?? 'https://api.day.app',
  );
  const deviceKey = required(channel.config, 'deviceKey', 'Bark deviceKey');
  const url = `${serverUrl}/${encodeURIComponent(deviceKey)}/${encodeURIComponent(event.title)}/${encodeURIComponent(event.body)}?group=MagFlow`;
  const response = await fetchFn(url);
  await expectOk(response, 'Bark');
};

const sendTelegram: ChannelSender = async (channel, event, fetchFn) => {
  const botToken = required(channel.config, 'botToken', 'Telegram botToken');
  const chatId = required(channel.config, 'chatId', 'Telegram chatId');
  const response = await fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: `${event.title}\n${event.body}`,
      disable_web_page_preview: true,
    }),
  });
  await expectOk(response, 'Telegram');
};

const sendWebhook: ChannelSender = async (channel, event, fetchFn) => {
  const url = required(channel.config, 'url', 'Webhook URL');
  const response = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-magflow-event': event.type },
    body: JSON.stringify(event),
  });
  await expectOk(response, 'Webhook');
};

export const channelSenders: Record<NotificationKind, ChannelSender> = {
  ntfy: sendNtfy,
  bark: sendBark,
  telegram: sendTelegram,
  webhook: sendWebhook,
};

/** Human readable summary that never leaks secrets such as bot tokens. */
export function channelDetail(kind: NotificationKind, config: ChannelRecord['config']): string {
  const ntfyServer = optional(config, 'serverUrl') ?? 'https://ntfy.sh';
  switch (kind) {
    case 'ntfy':
      return `${ntfyServer}/${optional(config, 'topic') ?? ''}`;
    case 'bark':
      return optional(config, 'serverUrl') ?? 'https://api.day.app';
    case 'telegram':
      return `chat ${optional(config, 'chatId') ?? ''}`;
    case 'webhook':
      return optional(config, 'url') ?? '';
  }
}

/** Validates channel configuration before it is persisted. */
export function validateChannelConfig(
  kind: NotificationKind,
  config: ChannelRecord['config'],
): void {
  switch (kind) {
    case 'ntfy':
      required(config, 'topic', 'ntfy topic');
      break;
    case 'bark':
      required(config, 'deviceKey', 'Bark deviceKey');
      break;
    case 'telegram':
      required(config, 'botToken', 'Telegram botToken');
      required(config, 'chatId', 'Telegram chatId');
      break;
    case 'webhook': {
      const url = required(config, 'url', 'Webhook URL');
      if (!/^https?:\/\//i.test(url)) {
        throw new Error('Webhook URL 必须是 http(s) 地址');
      }
      break;
    }
  }
}
