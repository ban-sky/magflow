import { constants, createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

export interface StorageAdapter {
  test(): Promise<void>;
  /** Copies a file or directory and returns the remote location for display. */
  upload(sourcePath: string, remotePath: string): Promise<string>;
}

export interface WebdavConfig {
  baseUrl: string;
  username?: string;
  password?: string;
  rootPath?: string;
}

export function createStorageAdapter(
  kind: string,
  config: Record<string, unknown>,
): StorageAdapter {
  if (kind === 'local') {
    const directory = String(config.directory ?? '');
    if (!path.isAbsolute(directory)) {
      throw new Error('本地存储需要绝对路径 directory');
    }
    return new LocalStorageAdapter(directory);
  }

  if (kind === 'webdav') {
    const baseUrl = String(config.baseUrl ?? '');
    if (!/^https?:\/\//.test(baseUrl)) {
      throw new Error('WebDAV 地址必须以 http:// 或 https:// 开头');
    }
    return new WebdavStorageAdapter({
      baseUrl,
      username: config.username ? String(config.username) : undefined,
      password: config.password ? String(config.password) : undefined,
      rootPath: config.rootPath ? String(config.rootPath) : '/',
    });
  }

  throw new Error(`不支持的存储类型：${kind}`);
}

export class LocalStorageAdapter implements StorageAdapter {
  constructor(private readonly directory: string) {}

  async test(): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true });
    await fs.access(this.directory, constants.W_OK);
  }

  async upload(sourcePath: string, remotePath: string): Promise<string> {
    const destination = safeJoin(this.directory, remotePath);
    await fs.mkdir(path.dirname(destination), { recursive: true });

    const stat = await fs.stat(sourcePath);
    if (stat.isDirectory()) {
      await fs.cp(sourcePath, destination, { recursive: true });
    } else {
      await fs.copyFile(sourcePath, destination);
    }

    return destination;
  }
}

export class WebdavStorageAdapter implements StorageAdapter {
  constructor(
    private readonly config: WebdavConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async test(): Promise<void> {
    const response = await this.request('', { method: 'MKCOL' });
    if (response.status === 401 || response.status === 403) {
      throw new Error('WebDAV 认证失败，请检查用户名与密码');
    }
    if (![200, 201, 204, 405].includes(response.status)) {
      throw new Error(`WebDAV 不可用（HTTP ${response.status}）`);
    }
  }

  async upload(sourcePath: string, remotePath: string): Promise<string> {
    const stat = await fs.stat(sourcePath);
    const target = joinRemote(this.rootPath, remotePath);

    if (stat.isDirectory()) {
      await this.uploadDirectory(sourcePath, target);
    } else {
      await this.putFile(sourcePath, target);
    }

    return target;
  }

  private async uploadDirectory(sourceDir: string, targetDir: string): Promise<void> {
    await this.ensureDirectory(targetDir);
    for (const entry of await fs.readdir(sourceDir, { withFileTypes: true })) {
      const sourceChild = path.join(sourceDir, entry.name);
      const targetChild = `${targetDir}/${entry.name}`;
      if (entry.isDirectory()) {
        await this.uploadDirectory(sourceChild, targetChild);
      } else if (entry.isFile()) {
        await this.putFile(sourceChild, targetChild);
      }
    }
  }

  private async putFile(sourceFile: string, targetFile: string): Promise<void> {
    await this.ensureDirectory(parentOf(targetFile));
    const body = Readable.toWeb(createReadStream(sourceFile)) as unknown as RequestInit['body'];
    const response = await this.request(targetFile, {
      method: 'PUT',
      body,
      duplex: 'half',
    } as RequestInit);
    if (!response.ok) {
      throw new Error(`上传失败（HTTP ${response.status}）：${targetFile}`);
    }
  }

  private async ensureDirectory(remoteDir: string): Promise<void> {
    const segments = remoteDir.split('/').filter(Boolean);
    let current = '';
    for (const segment of segments) {
      current += `/${segment}`;
      const response = await this.request(current, { method: 'MKCOL' });
      if (![201, 204, 405, 301].includes(response.status)) {
        throw new Error(`无法创建 WebDAV 目录 ${current}（HTTP ${response.status}）`);
      }
    }
  }

  private get rootPath(): string {
    return this.config.rootPath?.replace(/\/+$/, '') || '';
  }

  private async request(remotePath: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Basic ${basicAuth(this.config.username, this.config.password)}`);

    return this.fetchFn(`${this.config.baseUrl.replace(/\/+$/, '')}${encodeRemote(remotePath)}`, {
      ...init,
      headers,
    });
  }
}

function basicAuth(username = '', password = ''): string {
  return Buffer.from(`${username}:${password}`).toString('base64');
}

function encodeRemote(remotePath: string): string {
  return remotePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function joinRemote(root: string, remotePath: string): string {
  const base = root.replace(/\/+$/, '');
  const child = remotePath.replace(/^\/+/, '');
  return `${base}/${child}`;
}

function parentOf(remotePath: string): string {
  const index = remotePath.lastIndexOf('/');
  return index <= 0 ? '/' : remotePath.slice(0, index);
}

function safeJoin(root: string, remotePath: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, remotePath);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('目标路径越界');
  }
  return resolved;
}
