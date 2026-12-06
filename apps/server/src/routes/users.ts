import type { FastifyInstance } from 'fastify';
import { createUserSchema, resetPasswordSchema, updateUserSchema } from '@magflow/shared';
import type { AuthService } from '../services/auth.js';

export function userRoutes(auth: AuthService) {
  return async (app: FastifyInstance) => {
    const adminOnly = { preHandler: [app.authenticate, app.requireAdmin] };

    app.get('/api/v1/users', adminOnly, async () => ({ users: auth.listUsers() }));

    app.post('/api/v1/users', adminOnly, async (request, reply) => {
      const user = await auth.createUser(createUserSchema.parse(request.body));
      reply.status(201).send(user);
    });

    app.patch('/api/v1/users/:id', adminOnly, async (request) => {
      const { id } = request.params as { id: string };
      return auth.updateUser(request.user?.id ?? '', id, updateUserSchema.parse(request.body));
    });

    app.post('/api/v1/users/:id/password', adminOnly, async (request, reply) => {
      const { id } = request.params as { id: string };
      const { password } = resetPasswordSchema.parse(request.body);
      await auth.resetPassword(id, password);
      reply.status(204).send();
    });
  };
}
