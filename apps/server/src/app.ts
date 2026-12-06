import cors from '@fastify/cors';
import Fastify from 'fastify';
import { apiError } from '@magflow/shared';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { loggerOptions } from './logger.js';
import { healthRoutes } from './routes/health.js';

export interface BuildAppOptions {
  config: Config;
  db: Db;
}

export function buildApp({ config, db }: BuildAppOptions) {
  const app = Fastify({
    logger: loggerOptions(config),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  app.register(cors, {
    origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',').map((s) => s.trim()),
  });

  app.register(healthRoutes(db, config.APP_VERSION));

  app.setNotFoundHandler((request, reply) => {
    reply
      .status(404)
      .send(apiError('not_found', `Route ${request.method} ${request.url} not found`));
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'request failed');
    const normalized = normalizeError(error);
    reply.status(normalized.statusCode).send(apiError(normalized.code, normalized.message));
  });

  return app;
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
