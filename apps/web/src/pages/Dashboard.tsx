import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, timeAgo, until, type Download, type Task } from '../lib/api.js';
import { Button, EmptyState, PageHeader, Pill, ProgressBar } from '../components/ui.js';

const STATUS_LABEL: Record<Download['status'], string> = {
  queued: '排队',
  downloading: '下载中',
  uploaded: '已上传',
  failed: '失败',
  skipped: '已跳过',
};

const STATUS_TONE: Record<Download['status'], 'neutral' | 'accent' | 'success' | 'danger'> = {
  queued: 'neutral',
  downloading: 'accent',
  uploaded: 'success',
  failed: 'danger',
  skipped: 'neutral',
};

export function DashboardPage() {
  const [health, setHealth] = useState<{
    status: string;
    version: string;
    uptimeSec: number;
  } | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextHealth, nextTasks, nextDownloads] = await Promise.all([
        api.health(),
        api.tasks.list(),
        api.downloads.list(),
      ]);
      setHealth(nextHealth);
      setTasks(nextTasks);
      setDownloads(nextDownloads);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '加载失败');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const uploading = downloads.filter((item) => item.status === 'downloading').length;
  const uploaded = downloads.filter((item) => item.status === 'uploaded').length;
  const failed = downloads.filter((item) => item.status === 'failed').length;
  const activeTasks = tasks.filter((task) => task.status === 'active').length;

  return (
    <>
      <PageHeader
        title="概览"
        subtitle="服务端状态、任务进度与最近的上传结果"
        actions={<Button onClick={() => void load()}>刷新</Button>}
      />

      {error ? <p className="banner banner-error">{error}</p> : null}

      <section className="stats">
        <article className="stat">
          <span className="stat-label">服务状态</span>
          <span className="stat-value">{health?.status === 'ok' ? '正常' : '未知'}</span>
          <span className="stat-foot">
            {health ? `v${health.version} · 运行 ${Math.floor(health.uptimeSec / 60)} 分钟` : '—'}
          </span>
        </article>
        <article className="stat">
          <span className="stat-label">运行中的任务</span>
          <span className="stat-value">{activeTasks}</span>
          <span className="stat-foot">共 {tasks.length} 个刷新任务</span>
        </article>
        <article className="stat">
          <span className="stat-label">下载中</span>
          <span className="stat-value">{uploading}</span>
          <span className="stat-foot">{failed > 0 ? `${failed} 个失败待重试` : '队列健康'}</span>
        </article>
        <article className="stat">
          <span className="stat-label">已上传</span>
          <span className="stat-value">{uploaded}</span>
          <span className="stat-foot">累计完成的云端归档</span>
        </article>
      </section>

      <section className="columns">
        <div className="card">
          <div className="card-head">
            <h3>任务</h3>
            <Link className="link" to="/tasks">
              全部
            </Link>
          </div>
          {tasks.length === 0 ? (
            <EmptyState title="暂无任务" body="到「刷新任务」创建一个关键词监控。" />
          ) : (
            <ul className="plain-list">
              {tasks.slice(0, 4).map((task) => (
                <li key={task.id} className="plain-row">
                  <div>
                    <p className="plain-title">{task.name}</p>
                    <p className="plain-sub">下次刷新 {until(task.nextRefreshAt)}</p>
                  </div>
                  <Pill tone={task.status === 'active' ? 'success' : 'neutral'}>
                    {task.status === 'active'
                      ? '运行中'
                      : task.status === 'paused'
                        ? '暂停'
                        : '完成'}
                  </Pill>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>最近下载</h3>
            <Link className="link" to="/downloads">
              全部
            </Link>
          </div>
          {downloads.length === 0 ? (
            <EmptyState title="暂无下载" body="搜索命中并加上过滤条件后会自动加入队列。" />
          ) : (
            <ul className="plain-list">
              {downloads.slice(0, 5).map((item) => (
                <li key={item.id} className="plain-row">
                  <div className="plain-grow">
                    <p className="plain-title truncate">{item.title}</p>
                    <p className="plain-sub">{timeAgo(item.createdAt)}</p>
                    {item.status === 'downloading' ? <ProgressBar value={item.progress} /> : null}
                  </div>
                  <Pill tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Pill>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
