import type { AuthUser } from '@magflow/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { TaskService } from './services/tasks.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }

  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    tasks: TaskService;
  }
}
