import { useCallback, useEffect, useState } from 'react';
import { api, type Storage } from '../lib/api.js';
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

export function StoragesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [storages, setStorages] = useState<Storage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<'local' | 'webdav'>('local');
  const [directory, setDirectory] = useState('/downloads');
  const [baseUrl, setBaseUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rootPath, setRootPath] = useState('');

  const load = useCallback(async () => {
    try {
      setStorages(await api.storages.list());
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
      const config =
        kind === 'local'
          ? { directory: directory.trim() }
          : {
              baseUrl: baseUrl.trim(),
              username: username.trim(),
              password,
              rootPath: rootPath.trim(),
            };
      await api.storages.create({ name: name.trim(), kind, config });
      setAdding(false);
      setName('');
      setBaseUrl('');
      setUsername('');
      setPassword('');
      setRootPath('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建失败');
    }
  }

  async function test(storage: Storage) {
    setBusyId(storage.id);
    setMessage(null);
    try {
      await api.storages.test(storage.id);
      setMessage(`「${storage.name}」连接正常`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '测试失败');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(storage: Storage) {
    if (!window.confirm(`删除存储「${storage.name}」？`)) {
      return;
    }
    try {
      await api.storages.remove(storage.id);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '删除失败');
    }
  }

  return (
    <>
      <PageHeader
        title="存储"
        subtitle="下载完成后上传到这里：本机目录或任意 WebDAV（AList / OpenList / 群晖 / Nextcloud）"
        actions={
          isAdmin ? (
            <Button variant="primary" onClick={() => setAdding((value) => !value)}>
              {adding ? '收起' : '添加存储'}
            </Button>
          ) : null
        }
      />

      <ErrorBanner message={error} />
      {message ? <p className="banner banner-success">{message}</p> : null}

      {adding && isAdmin ? (
        <form className="card form-grid" onSubmit={submit}>
          <Field label="名称">
            <Input
              value={name}
              required
              placeholder="例如：AList"
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="类型">
            <Select
              value={kind}
              onChange={(event) => setKind(event.target.value as 'local' | 'webdav')}
            >
              <option value="local">本机目录</option>
              <option value="webdav">WebDAV</option>
            </Select>
          </Field>

          {kind === 'local' ? (
            <div className="form-wide">
              <Field label="目录绝对路径" hint="容器部署时请挂载卷，例如 /downloads">
                <Input
                  value={directory}
                  required
                  onChange={(event) => setDirectory(event.target.value)}
                />
              </Field>
            </div>
          ) : (
            <>
              <Field label="WebDAV 地址">
                <Input
                  value={baseUrl}
                  required
                  type="url"
                  placeholder="https://alist.example.com/dav"
                  onChange={(event) => setBaseUrl(event.target.value)}
                />
              </Field>
              <Field label="根路径" hint="可选，例如 /115">
                <Input value={rootPath} onChange={(event) => setRootPath(event.target.value)} />
              </Field>
              <Field label="用户名">
                <Input
                  value={username}
                  autoComplete="off"
                  onChange={(event) => setUsername(event.target.value)}
                />
              </Field>
              <Field label="密码">
                <Input
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
            </>
          )}

          <div className="form-actions form-wide">
            <Button variant="primary" type="submit">
              保存并验证
            </Button>
            <Button onClick={() => setAdding(false)}>取消</Button>
          </div>
        </form>
      ) : null}

      <div className="list">
        {storages.length === 0 ? (
          <EmptyState
            title="还没有存储"
            body="推荐先用 AList/OpenList 把阿里云盘、天翼云盘挂成 WebDAV，再填到这里。"
          />
        ) : null}

        {storages.map((storage) => (
          <article key={storage.id} className="row">
            <div className="row-main">
              <div className="row-title">
                <span>{storage.name}</span>
                <Pill tone="neutral">{storage.kind === 'local' ? '本机' : 'WebDAV'}</Pill>
                <Pill tone={storage.enabled ? 'success' : 'neutral'}>
                  {storage.enabled ? '启用' : '停用'}
                </Pill>
              </div>
              <p className="row-meta mono">{storage.detail}</p>
            </div>
            {isAdmin ? (
              <div className="row-actions">
                <Button disabled={busyId === storage.id} onClick={() => void test(storage)}>
                  连接测试
                </Button>
                <Button variant="ghost" onClick={() => void remove(storage)}>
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
