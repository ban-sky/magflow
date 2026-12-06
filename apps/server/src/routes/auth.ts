import type { FastifyInstance, FastifyRequest } from 'fastify';
import { loginSchema, refreshSchema, registerSchema } from '@magflow/shared';
import type { AuthContext, AuthService } from '../services/auth.js';

function contextOf(request: FastifyRequest): AuthContext {
  const userAgent = request.headers['user-agent'];
  return { ip: request.ip, userAgent: typeof userAgent === 'string' ? userAgent : undefined };
}

export function authRoutes(auth: AuthService) {
  return async (app: FastifyInstance) => {
    app.post('/api/v1/auth/register', async (request, reply) => {
      const tokens = await auth.register(registerSchema.parse(request.body), contextOf(request));
      reply.status(201).send(tokens);
    });

    app.post('/api/v1/auth/login', async (request) =>
      auth.login(loginSchema.parse(request.body), contextOf(request)),
    );

    app.post('/api/v1/auth/refresh', async (request) => {
      const input = refreshSchema.parse(request.body);
      return auth.refresh(input.refreshToken, contextOf(request));
    });

    app.post('/api/v1/auth/logout', async (request, reply) => {
      const input = refreshSchema.safeParse(request.body);
      if (input.success) {
        await auth.logout(input.data.refreshToken);
      }
      reply.status(204).send();
    });

    app.get('/api/v1/auth/me', { preHandler: app.authenticate }, async (request) => request.user);
  };
}
