import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { AuthService } from '../services/auth.js';

/**
 * Server-sent event stream for the web UI and the mobile app.
 * Browsers cannot set Authorization on WebSocket upgrades, so a short lived
 * access token is passed as a query parameter and validated before joining.
 */
export function eventRoutes(auth: AuthService) {
  return async function (app: FastifyInstance): Promise<void> {
    await app.register(websocket);

    const clients = new Set<{
      send(data: string): void;
      close(code?: number, reason?: string): void;
    }>();

    const unsubscribe = app.events.on((event) => {
      const payload = JSON.stringify(event);
      for (const client of clients) {
        try {
          client.send(payload);
        } catch {
          clients.delete(client);
        }
      }
    });

    app.addHook('onClose', async () => {
      unsubscribe();
    });

    app.get('/api/v1/events', { websocket: true }, (socket, request) => {
      const token = (request.query as { token?: string }).token;
      if (!token) {
        socket.close(1008, 'missing token');
        return;
      }

      void auth
        .authenticateToken(token)
        .then(() => {
          clients.add(socket);
          socket.on('close', () => clients.delete(socket));
          socket.send(JSON.stringify({ type: 'hello', title: 'MagFlow', body: '事件流已连接' }));
        })
        .catch(() => {
          socket.close(1008, 'unauthorized');
        });
    });
  };
}
