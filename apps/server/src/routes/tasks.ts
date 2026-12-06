import type { FastifyInstance } from 'fastify';
import { createTaskSchema, updateTaskSchema } from '@magflow/shared';
import type { TaskService } from '../services/tasks.js';

interface IdParams {
  id: string;
}

export function taskRoutes(tasks: TaskService) {
  return async function (app: FastifyInstance): Promise<void> {
    app.get('/api/v1/tasks', { preHandler: [app.authenticate] }, async () => {
      return { tasks: tasks.list() };
    });

    app.get('/api/v1/tasks/:id', { preHandler: [app.authenticate] }, async (request) => {
      const { id } = request.params as IdParams;
      return { task: tasks.get(id) };
    });

    app.get('/api/v1/tasks/:id/downloads', { preHandler: [app.authenticate] }, async (request) => {
      const { id } = request.params as IdParams;
      return { downloads: tasks.listDownloads(id) };
    });

    app.post(
      '/api/v1/tasks',
      { preHandler: [app.authenticate, app.requireAdmin] },
      async (request, reply) => {
        const input = createTaskSchema.parse(request.body);
        return reply.code(201).send({ task: tasks.create(input) });
      },
    );

    app.patch(
      '/api/v1/tasks/:id',
      { preHandler: [app.authenticate, app.requireAdmin] },
      async (request) => {
        const { id } = request.params as IdParams;
        const input = updateTaskSchema.parse(request.body);
        return { task: tasks.update(id, input) };
      },
    );

    app.delete(
      '/api/v1/tasks/:id',
      { preHandler: [app.authenticate, app.requireAdmin] },
      async (request, reply) => {
        const { id } = request.params as IdParams;
        tasks.remove(id);
        return reply.code(204).send();
      },
    );

    app.post(
      '/api/v1/tasks/:id/refresh',
      { preHandler: [app.authenticate, app.requireAdmin] },
      async (request) => {
        const { id } = request.params as IdParams;
        return tasks.refresh(id);
      },
    );
  };
}
