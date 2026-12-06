import type { TaskService } from './services/tasks.js';
import type { TransferService } from './services/transfers.js';

export interface SchedulerOptions {
  intervalMs?: number;
  onError?: (error: unknown) => void;
  transfer?: TransferService;
}

/**
 * Polls the task table for due refreshes. The scheduler is intentionally dumb:
 * all timing rules live in TaskService so they can be unit tested without timers.
 */
export function startTaskScheduler(tasks: TaskService, options: SchedulerOptions = {}): () => void {
  const intervalMs = options.intervalMs ?? 15_000;
  let busy = false;

  const timer = setInterval(() => {
    if (busy) {
      return;
    }
    busy = true;
    void tasks
      .tick()
      .then(async () => {
        if (options.transfer) {
          await options.transfer.sync();
        }
      })
      .catch((error: unknown) => options.onError?.(error))
      .finally(() => {
        busy = false;
      });
  }, intervalMs);

  timer.unref?.();

  return () => clearInterval(timer);
}
