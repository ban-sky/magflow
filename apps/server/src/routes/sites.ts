import type { FastifyInstance } from 'fastify';
import { createSiteSchema, updateSiteSchema } from '@magflow/shared';
import type { SitesService } from '../services/sites.js';

export function siteRoutes(sites: SitesService) {
  return async (app: FastifyInstance) => {
    const adminOnly = { preHandler: [app.authenticate, app.requireAdmin] };

    app.get('/api/v1/sites', { preHandler: app.authenticate }, async (request) => ({
      sites: sites.list(request.user?.role === 'admin'),
    }));

    app.post('/api/v1/sites', adminOnly, async (request, reply) => {
      const site = sites.create(createSiteSchema.parse(request.body));
      reply.status(201).send(site);
    });

    app.patch('/api/v1/sites/:id', adminOnly, async (request) => {
      const { id } = request.params as { id: string };
      return sites.update(id, updateSiteSchema.parse(request.body));
    });

    app.delete('/api/v1/sites/:id', adminOnly, async (request, reply) => {
      const { id } = request.params as { id: string };
      sites.remove(id);
      reply.status(204).send();
    });
  };
}
