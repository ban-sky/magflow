import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type Download, type Task } from '../lib/api.js';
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

interface FormState {
  name: string;
  query: string;
  siteIds: string[];
  intervalSec: string;
  refreshLimit: string;
  downloadLimit: string;
  minSeeders: string;
  autoDownload: boolean;
  storageId: string;
  postAction: Task['postAction'];
}

const EMPTY_FORM: FormState = {
  name: '',
  query: '',
  siteIds: [],
  intervalSec: '3600',
  refreshLimit: '0',
  downloadLimit: '5',
  minSeeders: '',
  autoDownload: true,
  storageId: '',
  postAction: 'keep',
};

const STATUS_LABEL: Record<Task['status'], string> = {
  active: '运行中',
  paused: '已暂停',
  completed: '已完成',
};

const STATUS_TONE: Record<Task['status'], 'success' | 'warning' | 'neutral'> = {
  active: 'success',
  paused: 'warning',
  completed: 'neutral',
};

export function TasksPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sites, setSites] = useState<{ id: string; name: string }[]>([]);
  const [storages, setStorages] = useState<{ id: string; name: string }[]>([]);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextTasks, nextSites, nextStorages, nextDownloads] = await Promise.all([
        api.tasks.list(),
        api.sites.list(),
        api.storages.list(),
        api.downloads.list(),
      ]);
      setTasks(nextTasks);
      setSites(nextSites.map((site) => ({ id: site.id, name: site.name })));
      setStorages(nextStorages.map((storage) => ({ id: storage.id, name: storage.name })));
      setDownloads(nextDownloads);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '加载失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const downloaded = downloads.filter((item) => item.status === 'uploaded').length;
    const pending = downloads.filter(
      (item) => item.status === 'queued' || item.status === 'downloading',
    ).length;
    return { downloaded, pending };
  }, [downloads]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      await api.tasks.create({
        name: form.name.trim(),
        query: form.query.trim(),
        siteIds: form.siteIds,
        intervalSec: Number(form.intervalSec),
        refreshLimit: Number(form.refreshLimit),
        downloadLimit: Number(form.downloadLimit),
        minSeeders: form.minSeeders === '' ? null : Number(form.minSeeders),
        autoDownload: form.autoDownload,
        storageId: form.storageId || null,
        postAction: form.postAction,
      });
      setForm(EMPTY_FORM);
      setCreating(false);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建失败');
    }
  }

  async function act(task: Task, action: 'refresh' | 'pause' | 'resume' | 'delete') {
    setBusyId(task.id);
    setError(null);
    try {
      if (action === 'refresh') {
        await api.tasks.refresh(task.id);
      } else if (action === 'pause') {
        await api.tasks.update(task.id, { status: 'paused' });
      } else if (action === 'resume') {
        await api.tasks.update(task.id, { status: 'active' });
      } else if (window.confirm(`删除任务「${task.name}」？已产生的下载记录会保留。`)) {
        await api.tasks.remove(task.id);
      }
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="刷新任务"
        subtitle={`${stats.pending} 个下载待完成 · ${stats.downloaded} 个已上传`}
        actions={
          isAdmin ? (
            <Button variant="primary" onClick={() => setCreating((value) => !value)}>
              {creating ? '收起' : '新建任务'}
            </Button>
          ) : null
        }
      />

      <ErrorBanner message={error} />

      {creating && isAdmin ? (
        <form className="card form-grid" onSubmit={submit}>
          <Field label="任务名称">
            <Input
              value={form.name}
              required
              placeholder="例如：每周新番"
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>
          <Field label="搜索关键词">
            <Input
              value={form.query}
              required
              placeholder="例如：进击的巨人"
              onChange={(event) => setForm({ ...form, query: event.target.value })}
            />
          </Field>
          <Field label="刷新间隔（秒）">
            <Input
              type="number"
              min={30}
              value={form.intervalSec}
              onChange={(event) => setForm({ ...form, intervalSec: event.target.value })}
            />
          </Field>
          <Field label="刷新次数上限" hint="0 表示不限次数">
            <Input
              type="number"
              min={0}
              value={form.refreshLimit}
              onChange={(event) => setForm({ ...form, refreshLimit: event.target.value })}
            />
          </Field>
          <Field label="每轮最多下载">
            <Input
              type="number"
              min={1}
              max={50}
              value={form.downloadLimit}
              onChange={(event) => setForm({ ...form, downloadLimit: event.target.value })}
            />
          </Field>
          <Field label="最低做种数" hint="留空表示不限制">
            <Input
              type="number"
              min={0}
              value={form.minSeeders}
              onChange={(event) => setForm({ ...form, minSeeders: event.target.value })}
            />
          </Field>
          <Field label="上传存储">
            <Select
              value={form.storageId}
              onChange={(event) => setForm({ ...form, storageId: event.target.value })}
            >
              <option value="">使用第一个可用存储</option>
              {storages.map((storage) => (
                <option key={storage.id} value={storage.id}>
                  {storage.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="完成后处理">
            <Select
              value={form.postAction}
              onChange={(event) =>
                setForm({ ...form, postAction: event.target.value as Task['postAction'] })
              }
            >
              <option value="keep">保留做种</option>
              <option value="delete_torrent">删除种子（保留文件）</option>
              <option value="delete_torrent_and_files">删除种子和文件</option>
            </Select>
          </Field>
          <div className="form-wide">
            <span className="field-label">参与搜索的站点</span>
            <div className="checkbox-row">
              {sites.length === 0 ? <span className="muted">尚未配置站点</span> : null}
              {sites.map((site) => (
                <label key={site.id} className="checkbox">
                  <input
                    type="checkbox"
                    checked={form.siteIds.includes(site.id)}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        siteIds: event.target.checked
                          ? [...form.siteIds, site.id]
                          : form.siteIds.filter((id) => id !== site.id),
                      })
                    }
                  />
                  {site.name}
                </label>
              ))}
            </div>
          </div>
          <label className="checkbox form-wide">
            <input
              type="checkbox"
              checked={form.autoDownload}
              onChange={(event) => setForm({ ...form, autoDownload: event.target.checked })}
            />
            命中过滤条件后自动添加到 qBittorrent
          </label>
          <div className="form-actions form-wide">
            <Button variant="primary" type="submit">
              创建任务
            </Button>
            <Button onClick={() => setCreating(false)}>取消</Button>
          </div>
        </form>
      ) : null}

      <div className="list">
        {tasks.length === 0 ? (
          <EmptyState
            title="还没有刷新任务"
            body="创建任务后，MagFlow 会按间隔自动搜索并下载新资源。"
          />
        ) : null}

        {tasks.map((task) => (
          <article key={task.id} className="row">
            <div className="row-main">
              <div className="row-title">
                <span>{task.name}</span>
                <Pill tone={STATUS_TONE[task.status]}>{STATUS_LABEL[task.status]}</Pill>
              </div>
              <p className="row-sub">
                关键词「{task.query}」· 每 {task.intervalSec / 60} 分钟刷新
                {task.refreshLimit > 0
                  ? ` · 已刷新 ${task.refreshCount}/${task.refreshLimit} 次`
                  : ''}
              </p>
              <p className="row-meta">
                上次刷新 {task.lastRefreshAt ? new Date(task.lastRefreshAt).toLocaleString() : '—'}{' '}
                ·{' '}
                {task.nextRefreshAt
                  ? `下次 ${new Date(task.nextRefreshAt).toLocaleTimeString()}`
                  : '不再自动刷新'}
              </p>
            </div>
            {isAdmin ? (
              <div className="row-actions">
                <Button
                  disabled={busyId === task.id || task.status !== 'active'}
                  onClick={() => void act(task, 'refresh')}
                >
                  立即刷新
                </Button>
                {task.status === 'paused' ? (
                  <Button onClick={() => void act(task, 'resume')}>继续</Button>
                ) : task.status === 'active' ? (
                  <Button onClick={() => void act(task, 'pause')}>暂停</Button>
                ) : null}
                <Button variant="ghost" onClick={() => void act(task, 'delete')}>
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
