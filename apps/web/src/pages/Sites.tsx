import { useCallback, useEffect, useState } from 'react';
import { api, type Site } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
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

const KIND_LABEL: Record<Site['kind'], string> = {
  torznab: 'Torznab（Jackett/Prowlarr）',
  rss: 'RSS / Atom',
  html: '网页抓取',
};

export function SitesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [sites, setSites] = useState<Site[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Site['kind']>('torznab');
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [options, setOptions] = useState('{}');
  const [interval, setInterval] = useState('10');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSites(await api.sites.list());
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
    try {
      let parsed: Record<string, unknown> = {};
      if (kind === 'html') {
        parsed = JSON.parse(options) as Record<string, unknown>;
      }
      await api.sites.create({
        name: name.trim(),
        kind,
        url: url.trim(),
        apiKey: apiKey.trim() === '' ? undefined : apiKey.trim(),
        minIntervalSec: Number(interval),
        options: parsed,
      });
      setAdding(false);
      setName('');
      setUrl('');
      setApiKey('');
      setOptions('{}');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建失败');
    }
  }

  async function toggle(site: Site) {
    setBusyId(site.id);
    try {
      await api.sites.update(site.id, { enabled: !site.enabled });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(site: Site) {
    if (!window.confirm(`删除站点「${site.name}」？`)) {
      return;
    }
    setBusyId(site.id);
    try {
      await api.sites.remove(site.id);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '删除失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="站点"
        subtitle="聚合搜索的数据来源，可限制每个站点的最小请求间隔"
        actions={
          isAdmin ? (
            <Button variant="primary" onClick={() => setAdding((value) => !value)}>
              {adding ? '收起' : '添加站点'}
            </Button>
          ) : null
        }
      />

      <ErrorBanner message={error} />

      {adding && isAdmin ? (
        <form className="card form-grid" onSubmit={submit}>
          <Field label="名称">
            <Input
              value={name}
              required
              placeholder="例如：Prowlarr"
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="类型">
            <Select value={kind} onChange={(event) => setKind(event.target.value as Site['kind'])}>
              {Object.entries(KIND_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="地址"
            hint={
              kind === 'torznab'
                ? 'Jackett/Prowlarr 的 Torznab 接口地址，搜索参数会自动追加'
                : 'RSS 可用 {query} 占位符，留空则追加 q 参数'
            }
          >
            <Input
              value={url}
              required
              type="url"
              placeholder="https://…"
              onChange={(event) => setUrl(event.target.value)}
            />
          </Field>
          <Field label="API Key" hint="Torznab 通常需要，留空表示不需要">
            <Input
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              autoComplete="off"
            />
          </Field>
          <Field label="最小请求间隔（秒）">
            <Input
              type="number"
              min={1}
              max={3600}
              value={interval}
              onChange={(event) => setInterval(event.target.value)}
            />
          </Field>
          {kind === 'html' ? (
            <div className="form-wide">
              <Field
                label="抓取规则 JSON"
                hint='例如 {"itemSelector":".result","linkSelector":"a[href^=magnet]" }'
              >
                <textarea
                  className="input textarea"
                  rows={4}
                  value={options}
                  onChange={(event) => setOptions(event.target.value)}
                />
              </Field>
            </div>
          ) : null}
          <div className="form-actions form-wide">
            <Button variant="primary" type="submit">
              保存站点
            </Button>
            <Button onClick={() => setAdding(false)}>取消</Button>
          </div>
        </form>
      ) : null}

      <div className="list">
        {sites.length === 0 ? (
          <EmptyState
            title="还没有站点"
            body="添加 Prowlarr/Jackett 的 Torznab 地址，或任何返回磁力链接的 RSS。"
          />
        ) : null}

        {sites.map((site) => (
          <article key={site.id} className="row">
            <div className="row-main">
              <div className="row-title">
                <span>{site.name}</span>
                <Pill tone={site.enabled ? 'success' : 'neutral'}>
                  {site.enabled ? '启用' : '停用'}
                </Pill>
              </div>
              <p className="row-sub">
                {KIND_LABEL[site.kind]} · 最小间隔 {site.minIntervalSec}s
                {site.hasApiKey ? ' · 已配置 API Key' : ''}
              </p>
              <p className="row-meta mono">{site.url}</p>
            </div>
            {isAdmin ? (
              <div className="row-actions">
                <Button disabled={busyId === site.id} onClick={() => void toggle(site)}>
                  {site.enabled ? '停用' : '启用'}
                </Button>
                <Button variant="ghost" onClick={() => void remove(site)}>
                  删除
                </Button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </>
  );
}
