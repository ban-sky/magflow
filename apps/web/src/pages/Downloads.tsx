import { useCallback, useEffect, useState } from 'react';
import { api, formatBytes, timeAgo, type Download } from '../lib/api.js';
import {
  Button,
  EmptyState,
  ErrorBanner,
  PageHeader,
  Pill,
  ProgressBar,
} from '../components/ui.js';

const FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'downloading', label: '下载中' },
  { value: 'uploaded', label: '已上传' },
  { value: 'failed', label: '失败' },
] as const;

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

export function DownloadsPage() {
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDownloads(await api.downloads.list());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '加载失败');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visible = filter === 'all' ? downloads : downloads.filter((item) => item.status === filter);

  return (
    <>
      <PageHeader
        title="下载与上传"
        subtitle="qBittorrent 完成后自动上传到配置的存储"
        actions={<Button onClick={() => void load()}>刷新</Button>}
      />

      <ErrorBanner message={error} />

      <div className="segmented" role="tablist">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={filter === item.value}
            className={filter === item.value ? 'segment segment-active' : 'segment'}
            onClick={() => setFilter(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="list">
        {visible.length === 0 ? (
          <EmptyState title="没有下载记录" body="任务命中资源后，会在这里展示下载与上传进度。" />
        ) : null}

        {visible.map((item) => (
          <article key={item.id} className="row">
            <div className="row-main">
              <div className="row-title">
                <span className="truncate">{item.title}</span>
                <Pill tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Pill>
              </div>
              <p className="row-meta">
                {timeAgo(item.createdAt)}
                {item.remotePath ? ` · 云端 ${item.remotePath}` : ''}
                {item.error ? ` · ${item.error}` : ''}
              </p>
              {item.status === 'downloading' ? (
                <div className="progress-row">
                  <ProgressBar value={item.progress} />
                  <span className="muted">{Math.round(item.progress * 100)}%</span>
                </div>
              ) : null}
            </div>
            <div className="row-actions">
              <Button
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(item.magnet);
                }}
              >
                复制磁力
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
