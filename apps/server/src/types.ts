import type { AuthUser } from '@magflow/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { EventBus } from './events.js';
import type { NotificationService } from './services/notifications.js';
import type { StoragesService } from './services/storages.js';
import type { TaskService } from './services/tasks.js';
import type { TransferService } from './services/transfers.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }

  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    tasks: TaskService;
    storages: StoragesService;
    events: EventBus;
    notifications: NotificationService;
    transfer: TransferService | null;
  }
}
