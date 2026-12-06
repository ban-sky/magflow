import type { FetchText } from '../sites/adapters.js';
import type { TorrentDownloader } from '../services/transfers.js';

export interface QbittorrentOptions {
  baseUrl: string;
  username: string;
  password: string;
  savePath?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface QbittorrentResponse {
  ok: boolean;
  status: number;
  text: string;
}

/**
 * Minimal qBittorrent WebUI API client covering what the pipeline needs:
 * login, add magnet, list torrents and delete a torrent.
 */
export class QbittorrentClient {
  private cookie: string | null = null;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: QbittorrentOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async login(): Promise<void> {
    const body = new URLSearchParams({
      username: this.options.username,
      password: this.options.password,
    });

    const response = await this.request('/api/v2/auth/login', { method: 'POST', body });
    if (!response.ok || !response.text.toLowerCase().includes('ok')) {
      throw new Error('qBittorrent 登录失败，请检查用户名与密码');
    }

    const cookies = (response as unknown as { setCookie?: string[] }).setCookie;
    const sid = (cookies ?? []).find((cookie) => cookie.startsWith('SID='));
    if (!sid) {
      throw new Error('qBittorrent 登录响应缺少 SID Cookie');
    }
    this.cookie = sid.split(';')[0] ?? sid;
  }

  async version(): Promise<string> {
    const response = await this.call('/api/v2/app/version');
    return response.text.trim();
  }

  async addMagnet(magnet: string, savePath?: string): Promise<void> {
    const body = new URLSearchParams({ urls: magnet });
    if (savePath ?? this.options.savePath) {
      body.set('savepath', (savePath ?? this.options.savePath) as string);
    }

    const response = await this.call('/api/v2/torrents/add', { method: 'POST', body });
    if (!response.text.trim().startsWith('Ok') && !response.text.trim().includes('Ok.')) {
      throw new Error(`qBittorrent 拒绝添加任务：${response.text.slice(0, 120)}`);
    }
  }

  async listTorrents(): Promise<
    Array<{
      hash: string;
      name: string;
      progress: number;
      state: string;
      save_path: string;
      content_path?: string;
      completion_on?: number;
    }>
  > {
    const response = await this.call('/api/v2/torrents/info');
    return JSON.parse(response.text) as Array<{
      hash: string;
      name: string;
      progress: number;
      state: string;
      save_path: string;
      content_path?: string;
      completion_on?: number;
    }>;
  }

  async deleteTorrent(hash: string, deleteFiles: boolean): Promise<void> {
    const body = new URLSearchParams({ hashes: hash, deleteFiles: String(deleteFiles) });
    await this.call('/api/v2/torrents/delete', { method: 'POST', body });
  }

  private async call(path: string, init: RequestInit = {}): Promise<QbittorrentResponse> {
    if (!this.cookie) {
      await this.login();
    }

    let response = await this.request(path, init, true);
    if (response.status === 403) {
      this.cookie = null;
      await this.login();
      response = await this.request(path, init, true);
    }
    if (!response.ok) {
      throw new Error(`qBittorrent 请求失败（HTTP ${response.status}）`);
    }
    return response;
  }

  private async request(
    path: string,
    init: RequestInit = {},
    withCookie = false,
  ): Promise<QbittorrentResponse & { setCookie?: string[] }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const headers: Record<string, string> = {
      ...(init.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      ...(withCookie && this.cookie ? { cookie: this.cookie } : {}),
    };

    try {
      const response = await this.fetchFn(`${this.options.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      return {
        ok: response.ok,
        status: response.status,
        text: await response.text(),
        setCookie: response.headers.getSetCookie?.() ?? [],
      };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('qBittorrent 请求超时');
      }
      throw new Error('无法连接 qBittorrent，请检查地址与容器网络');
    } finally {
      clearTimeout(timer);
    }
  }
}

export type MagnetAdder = (magnet: string, title: string) => Promise<void>;

export function createQbittorrentAdder(client: QbittorrentClient): MagnetAdder {
  return async (magnet) => {
    await client.addMagnet(magnet);
  };
}

export function createDisabledAdder(): MagnetAdder {
  return async () => {
    throw new Error('qBittorrent 未配置，请先填写连接信息');
  };
}

export type { FetchText };

export function createQbittorrentDownloader(client: QbittorrentClient): TorrentDownloader {
  return {
    async list() {
      const torrents = await client.listTorrents();
      return torrents.map((torrent) => ({
        hash: torrent.hash,
        name: torrent.name,
        progress: torrent.progress,
        savePath: torrent.save_path,
        contentPath: torrent.content_path ?? null,
        state: torrent.state,
      }));
    },
    async remove(hash, deleteFiles) {
      await client.deleteTorrent(hash, deleteFiles);
    },
  };
}
