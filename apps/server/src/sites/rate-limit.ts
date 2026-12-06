export interface RateLimiterOptions {
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Serialises requests per site so a refresh burst cannot hammer one indexer.
 */
export class SiteRateLimiter {
  private readonly lastRequest = new Map<string, number>();
  private readonly clock: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: RateLimiterOptions = {}) {
    this.clock = options.clock ?? Date.now;
    this.sleep =
      options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  }

  async acquire(siteId: string, minIntervalMs: number): Promise<void> {
    const now = this.clock();
    const last = this.lastRequest.get(siteId);
    if (last !== undefined) {
      const wait = last + minIntervalMs - now;
      if (wait > 0) {
        await this.sleep(wait);
      }
    }
    this.lastRequest.set(siteId, this.clock());
  }

  lastRequestedAt(siteId: string): number | undefined {
    return this.lastRequest.get(siteId);
  }

  reset(siteId?: string): void {
    if (siteId === undefined) {
      this.lastRequest.clear();
      return;
    }
    this.lastRequest.delete(siteId);
  }
}
