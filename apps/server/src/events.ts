import type { AppEvent } from '@magflow/shared';

export type EventHandler = (event: AppEvent) => void;

/**
 * Small synchronous fan-out used to feed notifications and websocket clients.
 * A failing handler must never break the task pipeline, so errors are isolated.
 */
export class EventBus {
  private readonly handlers = new Set<EventHandler>();

  constructor(private readonly onError: (error: unknown) => void = console.error) {}

  on(handler: EventHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  emit(event: AppEvent): void {
    for (const handler of this.handlers) {
      try {
        handler(event);
      } catch (error) {
        this.onError(error);
      }
    }
  }
}
