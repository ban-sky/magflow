import type { FastifyInstance } from 'fastify';
import { badRequest } from '../lib/errors.js';
import type { SearchService } from '../services/search.js';

export function searchRoutes(search: SearchService) {
  return async (app: FastifyInstance) => {
    app.get('/api/v1/search', { preHandler: app.authenticate }, async (request) => {
      const query = request.query as { q?: string; sites?: string };
      const keyword = (query.q ?? '').trim();
      if (keyword.length === 0 || keyword.length > 100) {
        throw badRequest('搜索关键词长度需在 1-100 字符之间', 'invalid_query');
      }

      const siteIds = query.sites
        ? query.sites
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean)
        : undefined;

      return search.search(keyword, siteIds);
    });
  };
}
