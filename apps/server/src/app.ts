import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { apiError } from '@magflow/shared';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import {
  createDisabledAdder,
  createQbittorrentAdder,
  createQbittorrentDownloader,
  QbittorrentClient,
  type MagnetAdder,
} from './downloader/qbittorrent.js';
import { EventBus } from './events.js';
import { AppError } from './lib/errors.js';
import { resolveJwtSecret } from './lib/secret.js';
import { loggerOptions } from './logger.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { downloadRoutes } from './routes/downloads.js';
import { eventRoutes } from './routes/events.js';
import { notificationRoutes } from './routes/notifications.js';
import { searchRoutes } from './routes/search.js';
import { siteRoutes } from './routes/sites.js';
import { storageRoutes } from './routes/storages.js';
import { taskRoutes } from './routes/tasks.js';
import { userRoutes } from './routes/users.js';
import { AuthService } from './services/auth.js';
import { SearchService } from './services/search.js';
import { NotificationService } from './services/notifications.js';
import { SitesService } from './services/sites.js';
import { StoragesService } from './services/storages.js';
import { TaskService } from './services/tasks.js';
import { TransferService, type TorrentDownloader } from './services/transfers.js';
import type { FetchText } from './sites/adapters.js';
import { defaultFetchText } from './sites/fetch.js';
import { SiteRateLimiter } from './sites/rate-limit.js';

export interface BuildAppOptions {
  config: Config;
  db: Db;
  fetchText?: FetchText;
  searchLimiter?: SiteRateLimiter;
  magnetAdder?: MagnetAdder;
  taskService?: TaskService;
  torrentDownloader?: TorrentDownloader;
  notificationFetch?: typeof fetch;
  webDist?: string | null;
}

export function buildApp(options: BuildAppOptions) {
  const { config, db } = options;
  const app = Fastify({
    logger: loggerOptions(config),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  const auth = new AuthService({ db, secret: resolveJwtSecret(config, db) });
  const bus = new EventBus((error) => app.log.error({ err: error }, 'event handler failed'));

  app.decorateRequest('user', null);

  app.decorate('authenticate', async (request) => {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(401, 'missing_token', '缺少访问令牌');
    }
    request.user = await auth.authenticateToken(header.slice('Bearer '.length).trim());
  });

  app.decorate('requireAdmin', async (request) => {
    if (!request.user) {
      throw new AppError(401, 'missing_token', '缺少访问令牌');
    }
    if (request.user.role !== 'admin') {
      throw new AppError(403, 'admin_required', '需要管理员权限');
    }
  });

  app.register(cors, {
    origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',').map((s) => s.trim()),
  });

  app.register(healthRoutes(db, config.APP_VERSION));
  app.register(authRoutes(auth));
  app.register(userRoutes(auth));

  const sites = new SitesService(db);
  const search = new SearchService(
    db,
    options.fetchText ?? defaultFetchText,
    options.searchLimiter ?? new SiteRateLimiter(),
  );

  const tasks =
    options.taskService ??
    new TaskService(
      db,
      (query, siteIds) => search.search(query, siteIds),
      options.magnetAdder ?? buildMagnetAdder(config),
      undefined,
      (event) => bus.emit(event),
    );

  app.decorate('tasks', tasks);

  const storages = new StoragesService(db);
  const downloader = options.torrentDownloader ?? buildTorrentDownloader(config);
  const transfer = downloader
    ? new TransferService(db, downloader, storages, { onEvent: (event) => bus.emit(event) })
    : null;

  const notifications = new NotificationService(db, options.notificationFetch ?? fetch, (error) =>
    app.log.error({ err: error }, 'notification delivery failed'),
  );
  notifications.subscribe(bus);

  app.decorate('events', bus);
  app.decorate('notifications', notifications);
  app.decorate('storages', storages);
  app.decorate('transfer', transfer);

  app.register(siteRoutes(sites));
  app.register(searchRoutes(search));
  app.register(taskRoutes(tasks));
  app.register(storageRoutes(storages));
  app.register(downloadRoutes(db));
  app.register(notificationRoutes(notifications));
  app.register(eventRoutes(auth));

  const webDist = options.webDist !== undefined ? options.webDist : resolveWebDist(config);
  if (webDist) {
    app.register(fastifyStatic, { root: webDist, prefix: '/', index: ['index.html'] });
  }

  app.setNotFoundHandler((request, reply) => {
    const isApi = request.url.startsWith('/api');
    if (!isApi && request.method === 'GET' && webDist) {
      reply.type('text/html; charset=utf-8').sendFile('index.html');
      return;
    }
    reply
      .status(404)
      .send(apiError('not_found', `Route ${request.method} ${request.url} not found`));
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      request.log.warn(
        { code: error.code, statusCode: error.statusCode },
        `request rejected: ${error.message}`,
      );
      reply.status(error.statusCode).send(apiError(error.code, error.message));
      return;
    }

    if (error instanceof ZodError) {
      const message = error.issues
        .map((issue) => `${issue.path.join('.') || '(body)'}: ${issue.message}`)
        .join('; ');
      reply.status(400).send(apiError('validation_error', message));
      return;
    }

    request.log.error({ err: error }, 'request failed');
    const normalized = normalizeError(error);
    reply.status(normalized.statusCode).send(apiError(normalized.code, normalized.message));
  });

  return app;
}

function buildMagnetAdder(config: Config): MagnetAdder {
  if (!config.QBIT_URL || !config.QBIT_USERNAME || !config.QBIT_PASSWORD) {
    return createDisabledAdder();
  }

  const client = new QbittorrentClient({
    baseUrl: config.QBIT_URL.replace(/\/$/, ''),
    username: config.QBIT_USERNAME,
    password: config.QBIT_PASSWORD,
    savePath: config.QBIT_SAVE_PATH,
  });

  return createQbittorrentAdder(client);
}

function buildTorrentDownloader(config: Config): TorrentDownloader | null {
  if (!config.QBIT_URL || !config.QBIT_USERNAME || !config.QBIT_PASSWORD) {
    return null;
  }

  const client = new QbittorrentClient({
    baseUrl: config.QBIT_URL.replace(/\/$/, ''),
    username: config.QBIT_USERNAME,
    password: config.QBIT_PASSWORD,
    savePath: config.QBIT_SAVE_PATH,
  });

  return createQbittorrentDownloader(client);
}

interface NormalizedError {
  statusCode: number;
  code: string;
  message: string;
}

function normalizeError(error: unknown): NormalizedError {
  if (!(error instanceof Error)) {
    return { statusCode: 500, code: 'internal_error', message: 'Internal Server Error' };
  }

  const fastifyError = error as Error & { statusCode?: unknown; code?: unknown };
  const statusCode =
    typeof fastifyError.statusCode === 'number' && fastifyError.statusCode >= 400
      ? fastifyError.statusCode
      : 500;
  const code = typeof fastifyError.code === 'string' ? fastifyError.code : 'internal_error';

  return { statusCode, code, message: error.message };
}

function resolveWebDist(config: Config): string | null {
  const candidates = [
    config.WEB_DIST,
    resolve(import.meta.dirname ?? process.cwd(), '../../web/dist'),
    resolve(process.cwd(), 'apps/web/dist'),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return null;
}
