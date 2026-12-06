import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { startTaskScheduler } from './scheduler.js';

const config = loadConfig();
const db = openDatabase(config.DATABASE_PATH);
const app = buildApp({ config, db });

const stopScheduler = startTaskScheduler(app.tasks, {
  transfer: app.transfer ?? undefined,
  onError: (error) => app.log.error({ err: error }, 'task scheduler tick failed'),
});

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'shutting down');
  stopScheduler();
  await app.close();
  db.close();
  process.exit(0);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void shutdown(signal);
  });
}

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error({ err: error }, 'failed to start server');
  process.exit(1);
}
