import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.js';
import { Button, ErrorBanner, Field, Input } from '../components/ui.js';

export function LoginPage() {
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        await signIn(username.trim(), password);
      } else {
        await signUp(username.trim(), password);
      }
      navigate('/', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-hero">
        <span className="brand-mark brand-mark-large">M</span>
        <h1>MagFlow</h1>
        <p>磁力搜索、自动下载、云端归档，一条流水线完成追剧与收藏。</p>
        <ul>
          <li>多站点聚合搜索，按间隔自动刷新</li>
          <li>qBittorrent 自动加种，完成后上传网盘</li>
          <li>手机接收 ntfy、Bark、Telegram 通知</li>
        </ul>
      </section>

      <section className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <h2>{mode === 'login' ? '登录' : '创建管理员账号'}</h2>
          <p className="auth-hint">
            {mode === 'login'
              ? '使用已有的 MagFlow 账号继续。'
              : '首个注册账号会自动成为管理员；之后注册默认关闭。'}
          </p>

          <ErrorBanner message={error} />

          <Field label="用户名">
            <Input
              value={username}
              autoComplete="username"
              autoCapitalize="none"
              required
              minLength={3}
              maxLength={32}
              onChange={(event) => setUsername(event.target.value)}
            />
          </Field>

          <Field label="密码" hint="至少 8 位">
            <Input
              type="password"
              value={password}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>

          <Button variant="primary" disabled={busy} type="submit">
            {busy ? '请稍候…' : mode === 'login' ? '登录' : '创建并登录'}
          </Button>

          <button
            type="button"
            className="link-button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
          >
            {mode === 'login' ? '首次使用？创建管理员账号' : '已有账号，返回登录'}
          </button>
        </form>
      </section>
    </div>
  );
}
