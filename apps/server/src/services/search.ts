import type { SearchFailure, SearchHit, SearchResponse } from '@magflow/shared';
import type { Db } from '../db/index.js';
import { infoHashOf, searchSite, type FetchText, type Hit } from '../sites/adapters.js';
import { SiteRateLimiter } from '../sites/rate-limit.js';
import { SitesService } from './sites.js';

const MAX_RESULTS = 200;

export class SearchService {
  private readonly sites: SitesService;

  constructor(
    private readonly db: Db,
    private readonly fetchText: FetchText,
    private readonly limiter: SiteRateLimiter = new SiteRateLimiter(),
  ) {
    this.sites = new SitesService(db);
  }

  async search(query: string, siteIds?: string[]): Promise<SearchResponse> {
    const sites = this.sites.listEnabled(siteIds);
    const hits: SearchHit[] = [];
    const failures: SearchFailure[] = [];

    await Promise.all(
      sites.map(async (site) => {
        try {
          await this.limiter.acquire(site.id, site.minIntervalSec * 1000);
          this.db
            .prepare('UPDATE sites SET last_fetch_at = ? WHERE id = ?')
            .run(new Date().toISOString(), site.id);
          const siteHits: Hit[] = await searchSite(
            {
              id: site.id,
              name: site.name,
              kind: site.kind,
              url: site.url,
              apiKey: site.apiKey,
              options: site.options,
              minIntervalSec: site.minIntervalSec,
            },
            query,
            this.fetchText,
          );
          for (const hit of siteHits) {
            hits.push({
              ...hit,
              infoHash: infoHashOf(hit.magnet),
              siteId: site.id,
              siteName: site.name,
            });
          }
        } catch (error) {
          failures.push({
            siteId: site.id,
            siteName: site.name,
            message: error instanceof Error ? error.message : '站点请求失败',
          });
        }
      }),
    );

    return {
      query,
      results: dedupe(hits).slice(0, MAX_RESULTS),
      failures,
    };
  }
}

function dedupe(hits: SearchHit[]): SearchHit[] {
  const byHash = new Map<string, SearchHit>();
  for (const hit of hits) {
    const key = infoHashOf(hit.magnet) ?? hit.magnet;
    const existing = byHash.get(key);
    if (!existing || (hit.seeders ?? 0) > (existing.seeders ?? 0)) {
      byHash.set(key, hit);
    }
  }

  return [...byHash.values()].sort(
    (a, b) => (b.seeders ?? 0) - (a.seeders ?? 0) || a.title.localeCompare(b.title),
  );
}
