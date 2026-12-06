import { useCallback, useEffect, useState } from 'react';
import './App.css';

interface Health {
  status: 'ok';
  version: string;
  uptimeSec: number;
  db: 'ok';
}

type HealthState =
  { phase: 'loading' } | { phase: 'ready'; health: Health } | { phase: 'error'; message: string };

export function App() {
  const [state, setState] = useState<HealthState>({ phase: 'loading' });

  const load = useCallback(async (signal?: AbortSignal) => {
    setState({ phase: 'loading' });
    try {
      const response = await fetch('/api/v1/health', { signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const health = (await response.json()) as Health;
      setState({ phase: 'ready', health });
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      setState({
        phase: 'error',
        message: error instanceof Error ? error.message : '无法连接服务端',
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <div className="page">
      <header className="topbar">
        <span className="wordmark">MagFlow</span>
        <span className="topbar-caption">自托管磁力流水线</span>
      </header>

      <main className="content">
        <section className="intro">
          <h1 className="title">控制台</h1>
          <p className="subtitle">搜索、下载、上传网盘，一条流水线跑完。</p>
        </section>

        <section className="card" aria-live="polite">
          <div className="card-head">
            <h2 className="card-title">服务端连接</h2>
            <StatusDot phase={state.phase} />
          </div>

          {state.phase === 'loading' && (
            <div className="skeleton" role="status" aria-label="正在连接服务端">
              <span className="skeleton-line skeleton-line-wide" />
              <span className="skeleton-line" />
            </div>
          )}

          {state.phase === 'ready' && (
            <dl className="meta">
              <div className="meta-row">
                <dt>状态</dt>
                <dd>在线</dd>
              </div>
              <div className="meta-row">
                <dt>版本</dt>
                <dd className="mono">{state.health.version}</dd>
              </div>
              <div className="meta-row">
                <dt>运行时长</dt>
                <dd>{formatUptime(state.health.uptimeSec)}</dd>
              </div>
              <div className="meta-row">
                <dt>数据库</dt>
                <dd>已连接</dd>
              </div>
            </dl>
          )}

          {state.phase === 'error' && (
            <div className="error" role="alert">
              <p className="error-message">连接失败：{state.message}</p>
              <p className="error-hint">
                请确认服务端已启动（默认 8080 端口），或检查反向代理配置。
              </p>
              <button className="button" type="button" onClick={() => void load()}>
                重新连接
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="footer">
        <span>MagFlow · 部署在你自己服务器上的磁力 → 网盘流水线</span>
      </footer>
    </div>
  );
}

function StatusDot({ phase }: { phase: HealthState['phase'] }) {
  const label = phase === 'ready' ? '在线' : phase === 'error' ? '离线' : '连接中';
  return (
    <span className={`status status-${phase}`} title={label}>
      <span className="status-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

function formatUptime(totalSeconds: number): string {
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes === 0 ? `${hours} 小时` : `${hours} 小时 ${restMinutes} 分钟`;
}
