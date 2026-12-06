import type { FastifyInstance } from 'fastify';
import { createStorageSchema, updateStorageSchema } from '@magflow/shared';
import type { StoragesService } from '../services/storages.js';

interface IdParams {
  id: string;
}

export function storageRoutes(storages: StoragesService) {
  return async function (app: FastifyInstance): Promise<void> {
    const adminOnly = { preHandler: [app.authenticate, app.requireAdmin] };

    app.get('/api/v1/storages', { preHandler: app.authenticate }, async () => ({
      storages: storages.list(),
    }));

    app.post('/api/v1/storages', adminOnly, async (request, reply) => {
      const storage = storages.create(createStorageSchema.parse(request.body));
      return reply.code(201).send({ storage });
    });

    app.patch('/api/v1/storages/:id', adminOnly, async (request) => {
      const { id } = request.params as IdParams;
      return { storage: storages.update(id, updateStorageSchema.parse(request.body)) };
    });

    app.delete('/api/v1/storages/:id', adminOnly, async (request, reply) => {
      const { id } = request.params as IdParams;
      storages.remove(id);
      return reply.code(204).send();
    });

    app.post('/api/v1/storages/:id/test', adminOnly, async (request) => {
      const { id } = request.params as IdParams;
      await storages.test(id);
      return { ok: true };
    });
  };
}
