import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/index.js';

interface DownloadRow {
  id: string;
  task_id: string;
  task_name: string;
  title: string;
  magnet: string;
  site_id: string | null;
  status: string;
  progress: number;
  remote_path: string | null;
  error: string | null;
  created_at: string;
}

export function downloadRoutes(db: Db) {
  return async function (app: FastifyInstance): Promise<void> {
    app.get('/api/v1/downloads', { preHandler: [app.authenticate] }, async (request) => {
      const query = request.query as { status?: string; limit?: string };
      const limit = Math.min(Number(query.limit) || 100, 500);
      const status = query.status;

      const rows = (
        status
          ? db
              .prepare(
                `SELECT d.*, t.name AS task_name FROM downloads d
                   JOIN tasks t ON t.id = d.task_id
                   WHERE d.status = ? ORDER BY d.created_at DESC LIMIT ?`,
              )
              .all(status, limit)
          : db
              .prepare(
                `SELECT d.*, t.name AS task_name FROM downloads d
                   JOIN tasks t ON t.id = d.task_id
                   ORDER BY d.created_at DESC LIMIT ?`,
              )
              .all(limit)
      ) as DownloadRow[];

      return {
        downloads: rows.map((row) => ({
          id: row.id,
          taskId: row.task_id,
          taskName: row.task_name,
          title: row.title,
          magnet: row.magnet,
          siteId: row.site_id,
          status: row.status,
          progress: row.progress,
          remotePath: row.remote_path,
          error: row.error,
          createdAt: row.created_at,
        })),
      };
    });
  };
}
