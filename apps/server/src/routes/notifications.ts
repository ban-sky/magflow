import type { FastifyInstance } from 'fastify';
import { createNotificationChannelSchema, updateNotificationChannelSchema } from '@magflow/shared';
import type { NotificationService } from '../services/notifications.js';

interface IdParams {
  id: string;
}

export function notificationRoutes(notifications: NotificationService) {
  return async function (app: FastifyInstance): Promise<void> {
    const adminOnly = { preHandler: [app.authenticate, app.requireAdmin] };

    app.get('/api/v1/notifications', adminOnly, async () => ({
      channels: notifications.list(),
    }));

    app.post('/api/v1/notifications', adminOnly, async (request, reply) => {
      const channel = notifications.create(createNotificationChannelSchema.parse(request.body));
      return reply.code(201).send({ channel });
    });

    app.patch('/api/v1/notifications/:id', adminOnly, async (request) => {
      const { id } = request.params as IdParams;
      return {
        channel: notifications.update(id, updateNotificationChannelSchema.parse(request.body)),
      };
    });

    app.delete('/api/v1/notifications/:id', adminOnly, async (request, reply) => {
      const { id } = request.params as IdParams;
      notifications.remove(id);
      return reply.code(204).send();
    });

    app.post('/api/v1/notifications/:id/test', adminOnly, async (request) => {
      const { id } = request.params as IdParams;
      await notifications.test(id);
      return { ok: true };
    });
  };
}
