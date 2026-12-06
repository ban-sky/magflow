import { describe, expect, it } from 'vitest';
import {
  extractMagnet,
  infoHashOf,
  parseHtml,
  parseRss,
  parseSize,
  parseTorznab,
} from '../src/sites/adapters.js';
import { SiteRateLimiter } from '../src/sites/rate-limit.js';

const TORZNAB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <item>
      <title>The.Matrix.1999.1080p.BluRay</title>
      <link>https://tracker.test/download/1.torrent</link>
      <guid isPermaLink="false">magnet:?xt=urn:btih:AAAABBBBCCCCDDDDEEEEFFFF0000111122223333&amp;dn=matrix</guid>
      <size>1234567890</size>
      <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
      <torznab:attr name="seeders" value="42"/>
      <torznab:attr name="peers" value="7"/>
    </item>
    <item>
      <title>Item without a magnet</title>
      <link>https://tracker.test/about</link>
    </item>
  </channel>
</rss>`;

const RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Ubuntu 24.04 ISO</title>
      <link>https://feed.test/posts/ubuntu</link>
      <enclosure url="magnet:?xt=urn:btih:FFFFEEEEDDDDCCCCBBBBAAAA9999888877776666&amp;dn=ubuntu" length="1024" type="application/x-bittorrent"/>
      <pubDate>Tue, 02 Jan 2024 08:30:00 GMT</pubDate>
    </item>
  </channel>
</rss>`;

const HTML_FIXTURE = `<ul class="list">
  <li>
    <a class="title" href="magnet:?xt=urn:btih:1111222233334444555566667777888899990000">Movie A</a>
    <span class="seed">12</span>
    <span class="size">1.5 GB</span>
  </li>
  <li>
    <a class="title" href="/detail/2">Movie B</a>
    <span class="seed">3</span>
  </li>
</ul>`;

describe('magnet parsing', () => {
  it('extracts a magnet URI and its info hash', () => {
    const magnet = extractMagnet(
      'Download: magnet:?xt=urn:btih:ABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCD&dn=file',
    );
    expect(magnet).toContain('magnet:?xt=urn:btih:');
    expect(infoHashOf(magnet ?? '')).toBe('abcdefabcdefabcdefabcdefabcdefabcdefabcd');
  });

  it('returns null when no magnet is present', () => {
    expect(extractMagnet('https://example.com/page')).toBeNull();
    expect(extractMagnet(undefined)).toBeNull();
  });
});

describe('size parsing', () => {
  it('parses human readable sizes', () => {
    expect(parseSize('1.5 GB')).toBe(1610612736);
    expect(parseSize('700 MB')).toBe(734003200);
    expect(parseSize('2 TiB')).toBe(2199023255552);
  });

  it('accepts raw byte counts and rejects junk', () => {
    expect(parseSize('1024')).toBe(1024);
    expect(parseSize('not a size')).toBeNull();
  });
});

describe('torznab adapter', () => {
  it('parses items with magnet, size, seeders and date', () => {
    const hits = parseTorznab(TORZNAB_XML);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      title: 'The.Matrix.1999.1080p.BluRay',
      sizeBytes: 1234567890,
      seeders: 42,
      publishedAt: '2024-01-01T10:00:00.000Z',
    });
    expect(hits[0]?.magnet).toContain('urn:btih:AAAABBBB');
  });
});

describe('rss adapter', () => {
  it('reads the magnet from an enclosure', () => {
    const hits = parseRss(RSS_XML);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.title).toBe('Ubuntu 24.04 ISO');
    expect(hits[0]?.magnet).toContain('urn:btih:FFFFEEEE');
    expect(hits[0]?.publishedAt).toBe('2024-01-02T08:30:00.000Z');
  });
});

describe('html adapter', () => {
  it('uses configured selectors and drops items without magnets', () => {
    const hits = parseHtml(HTML_FIXTURE, {
      itemSelector: 'ul.list li',
      titleSelector: 'a.title',
      linkSelector: 'a.title',
      seedersSelector: '.seed',
      sizeSelector: '.size',
    });

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ title: 'Movie A', seeders: 12, sizeBytes: 1610612736 });
  });
});

describe('site rate limiter', () => {
  it('waits for the configured interval between two requests', async () => {
    let now = 0;
    const waits: number[] = [];
    const limiter = new SiteRateLimiter({
      clock: () => now,
      sleep: async (ms: number) => {
        waits.push(ms);
        now += ms;
      },
    });

    await limiter.acquire('site-1', 5000);
    now += 1000;
    await limiter.acquire('site-1', 5000);

    expect(waits).toEqual([4000]);

    now += 6000;
    await limiter.acquire('site-1', 5000);
    expect(waits).toEqual([4000]);
  });

  it('keeps independent budgets per site', async () => {
    let now = 0;
    const limiter = new SiteRateLimiter({
      clock: () => now,
      sleep: async (ms) => void (now += ms),
    });

    await limiter.acquire('a', 5000);
    await limiter.acquire('b', 5000);

    expect(limiter.lastRequestedAt('a')).toBe(0);
    expect(limiter.lastRequestedAt('b')).toBe(0);
  });
});
