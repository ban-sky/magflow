import { load } from 'cheerio';
import { XMLParser } from 'fast-xml-parser';
import type { SearchHit, SiteKind } from '@magflow/shared';

export interface SiteSearchConfig {
  id: string;
  name: string;
  kind: SiteKind;
  url: string;
  apiKey: string | null;
  options: Record<string, unknown>;
  minIntervalSec: number;
}

export type Hit = Omit<SearchHit, 'siteId' | 'siteName' | 'infoHash'>;
export type FetchText = (url: string) => Promise<string>;

type XmlNode = Record<string, unknown>;

const MAGNET_PATTERN = /magnet:\?xt=urn:btih:[a-zA-Z0-9]+(?:&[^\s"'<>]*)?/i;
const XML = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
});

const SIZE_UNITS: Record<string, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
  KIB: 1024,
  MIB: 1024 ** 2,
  GIB: 1024 ** 3,
  TIB: 1024 ** 4,
};

export function extractMagnet(input: string | null | undefined): string | null {
  if (!input) {
    return null;
  }
  const match = MAGNET_PATTERN.exec(input);
  return match ? match[0] : null;
}

export function infoHashOf(magnet: string): string | null {
  const match = /urn:btih:([a-zA-Z0-9]+)/i.exec(magnet);
  return match?.[1] ? match[1].toLowerCase() : null;
}

export function parseSize(input: string | null | undefined): number | null {
  if (!input) {
    return null;
  }
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  const match = /([\d.]+)\s*(B|KB|MB|GB|TB|KiB|MiB|GiB|TiB)\b/i.exec(trimmed);
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  const unit = (match[2] ?? 'B').toUpperCase();
  if (!Number.isFinite(value)) {
    return null;
  }
  return Math.round(value * (SIZE_UNITS[unit] ?? 1));
}

function toArray(value: unknown): unknown[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function get(node: unknown, ...keys: string[]): unknown {
  let current: unknown = node;
  for (const key of keys) {
    if (!current || typeof current !== 'object') {
      return undefined;
    }
    current = (current as XmlNode)[key];
  }
  return current;
}

function text(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (value && typeof value === 'object') {
    const inner = (value as XmlNode)['#text'];
    return typeof inner === 'string' ? inner : undefined;
  }
  return undefined;
}

function attr(value: unknown, name: string): string | undefined {
  if (value && typeof value === 'object') {
    const raw = (value as XmlNode)[name];
    return typeof raw === 'string' ? raw : undefined;
  }
  return undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function parseDate(input: string | undefined): string | null {
  if (!input) {
    return null;
  }
  const timestamp = Date.parse(input);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function toSeeders(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeHit(hit: Hit | null): Hit | null {
  if (!hit || !hit.magnet || !hit.title) {
    return null;
  }
  return hit;
}

export function parseTorznab(xml: string): Hit[] {
  const document = XML.parse(xml) as XmlNode;
  const items = toArray(get(document, 'rss', 'channel', 'item'));

  return items
    .map((item): Hit | null => {
      const link = text(get(item, 'link'));
      const guid = text(get(item, 'guid'));
      const enclosure = attr(get(item, 'enclosure'), '@_url');
      const description = text(get(item, 'description'));
      const magnet =
        extractMagnet(link) ??
        extractMagnet(guid) ??
        extractMagnet(enclosure) ??
        extractMagnet(description);

      const attributes = toArray(get(item, 'torznab:attr'));
      const seedersAttribute = attributes.find((entry) => attr(entry, '@_name') === 'seeders');
      const seeders = toSeeders(
        attributes.length > 0 ? attr(seedersAttribute, '@_value') : undefined,
      );

      return normalizeHit({
        title: text(get(item, 'title')) ?? '',
        magnet: magnet ?? '',
        sizeBytes: parseSize(text(get(item, 'size'))),
        seeders,
        publishedAt: parseDate(text(get(item, 'pubDate'))),
      });
    })
    .filter((hit): hit is Hit => hit !== null);
}

export function parseRss(xml: string): Hit[] {
  const document = XML.parse(xml) as XmlNode;
  const rssItems = toArray(get(document, 'rss', 'channel', 'item'));
  const atomItems = toArray(get(document, 'feed', 'entry'));
  const items = rssItems.length > 0 ? rssItems : atomItems;

  return items
    .map((item): Hit | null => {
      const title = text(get(item, 'title'));
      const link = text(get(item, 'link')) ?? attr(get(item, 'link'), '@_href');
      const guid = text(get(item, 'guid')) ?? text(get(item, 'id'));
      const enclosure = attr(get(item, 'enclosure'), '@_url');
      const summary = text(get(item, 'summary')) ?? text(get(item, 'description'));
      const content = text(get(item, 'content')) ?? attr(get(item, 'content'), '#text');
      const magnet =
        extractMagnet(link) ??
        extractMagnet(enclosure) ??
        extractMagnet(guid) ??
        extractMagnet(summary) ??
        extractMagnet(content);

      return normalizeHit({
        title: title ?? '',
        magnet: magnet ?? '',
        sizeBytes: parseSize(attr(get(item, 'enclosure'), '@_length') ?? summary),
        seeders: null,
        publishedAt: parseDate(text(get(item, 'pubDate')) ?? text(get(item, 'updated'))),
      });
    })
    .filter((hit): hit is Hit => hit !== null);
}

export function parseHtml(html: string, options: Record<string, unknown>): Hit[] {
  const $ = load(html);
  const itemSelector = str(options['itemSelector']) ?? 'li';
  const titleSelector = str(options['titleSelector']);
  const linkSelector = str(options['linkSelector']);
  const seedersSelector = str(options['seedersSelector']);
  const sizeSelector = str(options['sizeSelector']);

  const hits: Hit[] = [];

  $(itemSelector).each((_, element) => {
    const node = $(element);
    const title = (titleSelector ? node.find(titleSelector).first().text() : node.text()).trim();
    const linkNode = linkSelector ? node.find(linkSelector).first() : node.find('a').first();
    const href = linkNode.attr('href') ?? '';
    const magnet =
      extractMagnet(href) ??
      extractMagnet(node.html() ?? '') ??
      extractMagnet(node.attr('data-magnet') ?? '');

    if (!magnet || title.length === 0) {
      return;
    }

    const seedersText = seedersSelector ? node.find(seedersSelector).first().text() : undefined;
    const sizeText = sizeSelector ? node.find(sizeSelector).first().text() : undefined;

    hits.push({
      title,
      magnet,
      sizeBytes: parseSize(sizeText),
      seeders: seedersText ? toSeeders(seedersText.replace(/\D/g, '')) : null,
      publishedAt: null,
    });
  });

  return hits;
}

export async function searchSite(
  site: SiteSearchConfig,
  query: string,
  fetchText: FetchText,
): Promise<Hit[]> {
  switch (site.kind) {
    case 'torznab': {
      const target = new URL(site.url);
      target.searchParams.set('t', 'search');
      target.searchParams.set('q', query);
      target.searchParams.set('limit', '50');
      if (site.apiKey) {
        target.searchParams.set('apikey', site.apiKey);
      }
      return parseTorznab(await fetchText(target.toString()));
    }
    case 'rss': {
      return parseRss(await fetchText(withQuery(site.url, query)));
    }
    case 'html': {
      return parseHtml(await fetchText(withQuery(site.url, query)), site.options);
    }
  }
}

function withQuery(template: string, query: string): string {
  if (template.includes('{query}')) {
    return template.replaceAll('{query}', encodeURIComponent(query));
  }
  const url = new URL(template);
  if (!url.searchParams.has('q')) {
    url.searchParams.set('q', query);
  }
  return url.toString();
}
