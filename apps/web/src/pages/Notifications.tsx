import { useCallback, useEffect, useState } from 'react';
import { api, type Channel } from '../lib/api.js';

type ChannelKind = Channel['kind'];
type EventType = 'task.refreshed' | 'task.completed' | 'download.uploaded' | 'download.failed';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  PageHeader,
  Pill,
  Select,
} from '../components/ui.js';

const EVENTS: { value: EventType; label: string }[] = [
  { value: 'task.refreshed', label: '任务刷新到新资源' },
  { value: 'task.completed', label: '任务达到刷新上限' },
  { value: 'download.uploaded', label: '下载完成并上传' },
  { value: 'download.failed', label: '下载或上传失败' },
];

const KIND_LABEL: Record<ChannelKind, string> = {
  ntfy: 'ntfy',
  bark: 'Bark',
  telegram: 'Telegram',
  webhook: 'Webhook',
};

export function NotificationsPage() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<ChannelKind>('ntfy');
  const [events, setEvents] = useState<EventType[]>(['task.refreshed', 'download.uploaded']);
  const [serverUrl, setServerUrl] = useState('https://ntfy.sh');
  const [topic, setTopic] = useState('');
  const [deviceKey, setDeviceKey] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  const load = useCallback(async () => {
    try {
      setChannels(await api.notifications.list());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '加载失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const config =
      kind === 'ntfy'
        ? { serverUrl: serverUrl.trim(), topic: topic.trim() }
        : kind === 'bark'
          ? { serverUrl: serverUrl.trim(), deviceKey: deviceKey.trim() }
          : kind === 'telegram'
            ? { botToken: botToken.trim(), chatId: chatId.trim() }
            : { url: webhookUrl.trim() };
    try {
      await api.notifications.create({ name: name.trim(), kind, config, events });
      setAdding(false);
      setName('');
      setTopic('');
      setDeviceKey('');
      setBotToken('');
      setChatId('');
      setWebhookUrl('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建失败');
    }
  }

  async function test(channel: Channel) {
    setBusyId(channel.id);
    setMessage(null);
    try {
      await api.notifications.test(channel.id);
      setMessage(`已向「${channel.name}」发送测试通知`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '测试失败');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(channel: Channel) {
    if (!window.confirm(`删除通知通道「${channel.name}」？`)) {
      return;
    }
    try {
      await api.notifications.remove(channel.id);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '删除失败');
    }
  }

  function toggleEvent(value: EventType) {
    setEvents((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
  }

  return (
    <>
      <PageHeader
        title="通知"
        subtitle="刷新命中、上传完成或失败时推送到手机；不填事件表示接收全部"
        actions={
          <Button variant="primary" onClick={() => setAdding((value) => !value)}>
            {adding ? '收起' : '添加通道'}
          </Button>
        }
      />

      <ErrorBanner message={error} />
      {message ? <p className="banner banner-success">{message}</p> : null}

      {adding ? (
        <form className="card form-grid" onSubmit={submit}>
          <Field label="名称">
            <Input
              value={name}
              required
              placeholder="例如：我的 iPhone"
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="类型">
            <Select value={kind} onChange={(event) => setKind(event.target.value as ChannelKind)}>
              <option value="ntfy">ntfy</option>
              <option value="bark">Bark</option>
              <option value="telegram">Telegram</option>
              <option value="webhook">Webhook</option>
            </Select>
          </Field>

          {kind === 'ntfy' ? (
            <>
              <Field label="服务器">
                <Input value={serverUrl} onChange={(event) => setServerUrl(event.target.value)} />
              </Field>
              <Field label="Topic">
                <Input
                  value={topic}
                  required
                  placeholder="magflow-xxxx"
                  onChange={(event) => setTopic(event.target.value)}
                />
              </Field>
            </>
          ) : null}

          {kind === 'bark' ? (
            <>
              <Field label="服务器">
                <Input value={serverUrl} onChange={(event) => setServerUrl(event.target.value)} />
              </Field>
              <Field label="设备 Key">
                <Input
                  value={deviceKey}
                  required
                  onChange={(event) => setDeviceKey(event.target.value)}
                />
              </Field>
            </>
          ) : null}

          {kind === 'telegram' ? (
            <>
              <Field label="Bot Token">
                <Input
                  value={botToken}
                  required
                  type="password"
                  autoComplete="off"
                  onChange={(event) => setBotToken(event.target.value)}
                />
              </Field>
              <Field label="Chat ID">
                <Input
                  value={chatId}
                  required
                  onChange={(event) => setChatId(event.target.value)}
                />
              </Field>
            </>
          ) : null}

          {kind === 'webhook' ? (
            <div className="form-wide">
              <Field label="Webhook 地址" hint="POST JSON，带 x-magflow-event 头">
                <Input
                  value={webhookUrl}
                  required
                  type="url"
                  onChange={(event) => setWebhookUrl(event.target.value)}
                />
              </Field>
            </div>
          ) : null}

          <div className="form-wide">
            <span className="field-label">触发事件</span>
            <div className="checkbox-grid">
              {EVENTS.map((item) => (
                <label key={item.value} className="checkbox">
                  <input
                    type="checkbox"
                    checked={events.includes(item.value)}
                    onChange={() => toggleEvent(item.value)}
                  />
                  {item.label}
                </label>
              ))}
            </div>
          </div>

          <div className="form-actions form-wide">
            <Button variant="primary" type="submit">
              保存
            </Button>
            <Button onClick={() => setAdding(false)}>取消</Button>
          </div>
        </form>
      ) : null}

      <div className="list">
        {channels.length === 0 ? (
          <EmptyState
            title="还没有通知通道"
            body="推荐 ntfy：手机装 App 订阅一个 topic，填到这里即可。"
          />
        ) : null}

        {channels.map((channel) => (
          <article key={channel.id} className="row">
            <div className="row-main">
              <div className="row-title">
                <span>{channel.name}</span>
                <Pill tone="neutral">{KIND_LABEL[channel.kind]}</Pill>
                {channel.events.length === 0 ? (
                  <Pill tone="accent">全部事件</Pill>
                ) : (
                  <Pill tone="accent">{channel.events.length} 类事件</Pill>
                )}
              </div>
              <p className="row-meta mono">{channel.detail}</p>
            </div>
            <div className="row-actions">
              <Button disabled={busyId === channel.id} onClick={() => void test(channel)}>
                发送测试
              </Button>
              <Button variant="ghost" onClick={() => void remove(channel)}>
                删除
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
