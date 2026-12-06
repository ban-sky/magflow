const STORAGE_KEY = 'magflow.auth';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  disabled: boolean;
  createdAt: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface Task {
  id: string;
  name: string;
  query: string;
  siteIds: string[];
  intervalSec: number;
  refreshLimit: number;
  refreshCount: number;
  lastRefreshAt: string | null;
  nextRefreshAt: string | null;
  status: 'active' | 'paused' | 'completed';
  autoDownload: boolean;
  downloadLimit: number;
  minSeeders: number | null;
  includeKeywords: string[];
  excludeKeywords: string[];
  maxSizeGb: number | null;
  storageId: string | null;
  postAction: 'keep' | 'delete_torrent' | 'delete_torrent_and_files';
  createdAt: string;
}

export interface Site {
  id: string;
  name: string;
  kind: 'torznab' | 'rss' | 'html';
  url: string;
  enabled: boolean;
  minIntervalSec: number;
  hasApiKey: boolean;
  createdAt: string;
}

export interface Storage {
  id: string;
  name: string;
  kind: 'local' | 'webdav';
  enabled: boolean;
  detail: string;
  createdAt: string;
}

export interface Channel {
  id: string;
  name: string;
  kind: 'ntfy' | 'bark' | 'telegram' | 'webhook';
  enabled: boolean;
  events: string[];
  detail: string;
  createdAt: string;
}

export interface Download {
  id: string;
  taskId: string;
  title: string;
  magnet: string;
  siteId: string | null;
  status: 'queued' | 'downloading' | 'uploaded' | 'failed' | 'skipped';
  progress: number;
  remotePath: string | null;
  error: string | null;
  createdAt: string;
}

export interface SearchHit {
  title: string;
  magnet: string;
  siteId: string | null;
  siteName: string | null;
  seeders: number | null;
  sizeBytes: number | null;
  category: string | null;
  publishedAt: string | null;
  infoHash: string | null;
}

export interface SearchFailure {
  siteId: string;
  siteName: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface StoredAuth extends TokenPair {
  user: User;
}

let current: StoredAuth | null = readStored();
let refreshInFlight: Promise<StoredAuth | null> | null = null;

function readStored(): StoredAuth | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredAuth) : null;
  } catch {
    return null;
  }
}

function persist(auth: StoredAuth | null): void {
  current = auth;
  if (auth) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
  } else {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('magflow:signed-out'));
  }
}

export function currentUser(): User | null {
  return current?.user ?? null;
}

export function isSignedIn(): boolean {
  return current !== null;
}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  if (current) {
    headers.set('authorization', `Bearer ${current.accessToken}`);
  }

  const response = await fetch(path, { ...init, headers });

  if (response.status === 401 && retry && current && !path.startsWith('/api/v1/auth/')) {
    const refreshed = await refreshTokens();
    if (refreshed) {
      return request<T>(path, init, false);
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };

  if (!response.ok) {
    throw new ApiError(
      response.status,
      body.error?.code ?? 'request_failed',
      body.error?.message ?? `请求失败（HTTP ${response.status}）`,
    );
  }

  return body as T;
}

async function refreshTokens(): Promise<StoredAuth | null> {
  if (!current) {
    return null;
  }
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: current?.refreshToken }),
      });
      if (!response.ok) {
        persist(null);
        return null;
      }
      const data = (await response.json()) as TokenPair & { user: User };
      const next: StoredAuth = {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user: data.user,
      };
      persist(next);
      return next;
    } catch {
      persist(null);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function authenticate(path: string, payload: unknown): Promise<User> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => ({}))) as {
    accessToken?: string;
    refreshToken?: string;
    user?: User;
    error?: { message?: string };
  };
  if (!response.ok || !body.accessToken || !body.refreshToken || !body.user) {
    throw new ApiError(response.status, 'auth_failed', body.error?.message ?? '登录失败');
  }
  persist({ accessToken: body.accessToken, refreshToken: body.refreshToken, user: body.user });
  return body.user;
}

export const api = {
  async login(username: string, password: string): Promise<User> {
    return authenticate('/api/v1/auth/login', { username, password });
  },

  async register(username: string, password: string, displayName?: string): Promise<User> {
    return authenticate('/api/v1/auth/register', { username, password, displayName });
  },

  async restore(): Promise<User | null> {
    if (!current) {
      return null;
    }
    try {
      const data = await request<{ user: User }>('/api/v1/auth/me');
      const next = { ...current, user: data.user };
      persist(next);
      return data.user;
    } catch {
      persist(null);
      return null;
    }
  },

  async logout(): Promise<void> {
    const refreshToken = current?.refreshToken;
    persist(null);
    if (refreshToken) {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
  },

  health: () =>
    request<{ status: string; version: string; uptimeSec: number; db: string }>('/api/v1/health'),

  tasks: {
    list: () => request<{ tasks: Task[] }>('/api/v1/tasks').then((data) => data.tasks),
    create: (input: Record<string, unknown>) =>
      request<{ task: Task }>('/api/v1/tasks', {
        method: 'POST',
        body: JSON.stringify(input),
      }).then((data) => data.task),
    update: (id: string, input: Record<string, unknown>) =>
      request<{ task: Task }>(`/api/v1/tasks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }).then((data) => data.task),
    remove: (id: string) => request<void>(`/api/v1/tasks/${id}`, { method: 'DELETE' }),
    refresh: (id: string) =>
      request<{ task: Task }>(`/api/v1/tasks/${id}/refresh`, { method: 'POST' }).then(
        (data) => data.task,
      ),
  },

  sites: {
    list: () => request<{ sites: Site[] }>('/api/v1/sites').then((data) => data.sites),
    create: (input: Record<string, unknown>) =>
      request<{ site: Site }>('/api/v1/sites', {
        method: 'POST',
        body: JSON.stringify(input),
      }).then((data) => data.site),
    update: (id: string, input: Record<string, unknown>) =>
      request<{ site: Site }>(`/api/v1/sites/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }).then((data) => data.site),
    remove: (id: string) => request<void>(`/api/v1/sites/${id}`, { method: 'DELETE' }),
  },

  storages: {
    list: () => request<{ storages: Storage[] }>('/api/v1/storages').then((data) => data.storages),
    create: (input: Record<string, unknown>) =>
      request<{ storage: Storage }>('/api/v1/storages', {
        method: 'POST',
        body: JSON.stringify(input),
      }).then((data) => data.storage),
    remove: (id: string) => request<void>(`/api/v1/storages/${id}`, { method: 'DELETE' }),
    test: (id: string) =>
      request<{ ok: boolean }>(`/api/v1/storages/${id}/test`, { method: 'POST' }),
  },

  notifications: {
    list: () =>
      request<{ channels: Channel[] }>('/api/v1/notifications').then((data) => data.channels),
    create: (input: Record<string, unknown>) =>
      request<{ channel: Channel }>('/api/v1/notifications', {
        method: 'POST',
        body: JSON.stringify(input),
      }).then((data) => data.channel),
    remove: (id: string) => request<void>(`/api/v1/notifications/${id}`, { method: 'DELETE' }),
    test: (id: string) =>
      request<{ ok: boolean }>(`/api/v1/notifications/${id}/test`, { method: 'POST' }),
  },

  downloads: {
    list: () =>
      request<{ downloads: Download[] }>('/api/v1/downloads').then((data) => data.downloads),
  },

  search: (query: string) =>
    request<{ query: string; results: SearchHit[]; failures: SearchFailure[] }>(
      `/api/v1/search?q=${encodeURIComponent(query)}`,
    ),

  users: {
    list: () => request<{ users: User[] }>('/api/v1/users').then((data) => data.users),
    create: (input: Record<string, unknown>) =>
      request<{ user: User }>('/api/v1/users', {
        method: 'POST',
        body: JSON.stringify(input),
      }).then((data) => data.user),
    update: (id: string, input: Record<string, unknown>) =>
      request<{ user: User }>(`/api/v1/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }).then((data) => data.user),
    resetPassword: (id: string, password: string) =>
      request<{ ok: boolean }>(`/api/v1/users/${id}/password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
  },
};

export function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes <= 0) {
    return '—';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

export function timeAgo(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) {
    return '—';
  }
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) {
    return '刚刚';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} 分钟前`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} 小时前`;
  }
  return `${Math.floor(hours / 24)} 天前`;
}

export function until(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) {
    return '—';
  }
  if (diff <= 0) {
    return '即将';
  }
  const minutes = Math.round(diff / 60000);
  return minutes < 60 ? `${minutes} 分钟后` : `${Math.round(minutes / 60)} 小时后`;
}
