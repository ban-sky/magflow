import { useCallback, useEffect, useState } from 'react';
import { api, type User } from '../lib/api.js';

type Role = User['role'];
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

export function UsersPage() {
  const { user: current } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('member');

  const load = useCallback(async () => {
    try {
      setUsers(await api.users.list());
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
      await api.users.create({
        username: username.trim(),
        displayName: displayName.trim(),
        password,
        role,
      });
      setAdding(false);
      setUsername('');
      setDisplayName('');
      setPassword('');
      setRole('member');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建失败');
    }
  }

  async function toggleDisabled(user: User) {
    try {
      await api.users.update(user.id, { disabled: !user.disabled });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '更新失败');
    }
  }

  async function resetPassword(user: User) {
    const next = window.prompt(`为「${user.username}」设置新密码（至少 8 位）`);
    if (!next) {
      return;
    }
    try {
      await api.users.resetPassword(user.id, next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '重置失败');
    }
  }

  return (
    <>
      <PageHeader
        title="用户"
        subtitle="MagFlow 默认关闭公开注册，新成员由管理员在此创建"
        actions={
          <Button variant="primary" onClick={() => setAdding((value) => !value)}>
            {adding ? '收起' : '添加用户'}
          </Button>
        }
      />

      <ErrorBanner message={error} />

      {adding ? (
        <form className="card form-grid" onSubmit={submit}>
          <Field label="用户名">
            <Input
              value={username}
              required
              autoComplete="off"
              onChange={(event) => setUsername(event.target.value)}
            />
          </Field>
          <Field label="显示名">
            <Input
              value={displayName}
              required
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </Field>
          <Field label="初始密码">
            <Input
              type="password"
              value={password}
              required
              autoComplete="new-password"
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <Field label="角色">
            <Select value={role} onChange={(event) => setRole(event.target.value as Role)}>
              <option value="member">成员</option>
              <option value="admin">管理员</option>
            </Select>
          </Field>
          <div className="form-actions form-wide">
            <Button variant="primary" type="submit">
              创建
            </Button>
            <Button onClick={() => setAdding(false)}>取消</Button>
          </div>
        </form>
      ) : null}

      <div className="list">
        {users.length === 0 ? <EmptyState title="暂无用户" body="创建第一个成员账号。" /> : null}

        {users.map((user) => (
          <article key={user.id} className="row">
            <div className="row-main">
              <div className="row-title">
                <span>{user.displayName}</span>
                <span className="muted mono">@{user.username}</span>
                <Pill tone={user.role === 'admin' ? 'accent' : 'neutral'}>
                  {user.role === 'admin' ? '管理员' : '成员'}
                </Pill>
                {user.disabled ? <Pill tone="danger">已停用</Pill> : null}
              </div>
            </div>
            <div className="row-actions">
              <Button variant="ghost" onClick={() => void resetPassword(user)}>
                重置密码
              </Button>
              <Button
                variant="ghost"
                disabled={current?.id === user.id}
                onClick={() => void toggleDisabled(user)}
              >
                {user.disabled ? '启用' : '停用'}
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
