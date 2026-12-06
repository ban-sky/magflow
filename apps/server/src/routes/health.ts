import type { FastifyPluginAsync } from 'fastify';
import type { Health } from '@magflow/shared';
import type { Db } from '../db/index.js';

export function healthRoutes(db: Db, version: string): FastifyPluginAsync {
  return async (app) => {
    app.get('/healthz', async () => ({ status: 'ok' as const }));

    app.get('/api/v1/health', async () => {
      db.prepare('SELECT 1').get();

      const health: Health = {
        status: 'ok',
        version,
        uptimeSec: Math.round(process.uptime()),
        db: 'ok',
      };

      return health;
    });
  };
}
