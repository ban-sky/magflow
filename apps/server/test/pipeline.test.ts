import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type Db } from '../src/db/index.js';
import type { TorrentSnapshot } from '../src/services/transfers.js';
import { SitesService } from '../src/services/sites.js';

const HASH = 'AAAABBBBCCCCDDDDEEEEFFFF0000111122223333';

const TORZNAB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <item>
      <title>The.Matrix.1999.1080p.BluRay</title>
      <link>https://tracker.test/download/1.torrent</link>
      <guid isPermaLink="false">magnet:?xt=urn:btih:${HASH}&amp;dn=matrix</guid>
      <size>1234567890</size>
      <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
      <torznab:attr name="seeders" value="42"/>
    </item>
  </channel>
</rss>`;

const workDir = mkdtempSync(join(tmpdir(), 'magflow-pipeline-'));
const downloadDir = join(workDir, 'downloads');
const storageDir = join(workDir, 'cloud');

let db: Db;
let server: ReturnType<typeof createServer>;
let app: ReturnType<typeof buildApp>;
let added: string[] = [];
let removed: { hash: string; deleteFiles: boolean }[] = [];
let notified: string[] = [];
let torznabPort = 0;

beforeAll(async () => {
  mkdirSync(downloadDir, { recursive: true });
  mkdirSync(storageDir, { recursive: true });
  writeFileSync(join(downloadDir, 'matrix.mkv'), Buffer.alloc(64 * 1024, 7));

  server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/xml' });
    response.end(TORZNAB_XML);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  torznabPort = (server.address() as AddressInfo).port;

  db = openDatabase(':memory:');
  app = buildApp({
    config: loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' }),
    db,
    magnetAdder: async (magnet) => {
      added.push(magnet);
    },
    torrentDownloader: {
      list: async (): Promise<TorrentSnapshot[]> => [
        {
          hash: HASH,
          name: 'matrix.mkv',
          progress: 1,
          savePath: downloadDir,
          contentPath: join(downloadDir, 'matrix.mkv'),
          state: 'uploading',
        },
      ],
      remove: async (hash, deleteFiles) => {
        removed.push({ hash, deleteFiles });
      },
    },
    notificationFetch: (async (url: string) => {
      notified.push(url);
      return new Response('', { status: 200 });
    }) as typeof fetch,
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  db.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(workDir, { recursive: true, force: true });
});

describe('search → download → upload pipeline', () => {
  it('runs the whole loop with real HTTP search, local storage and notifications', async () => {
    const sites = new SitesService(db);
    const site = sites.create({
      name: 'Local Torznab',
      kind: 'torznab',
      url: `http://127.0.0.1:${torznabPort}/torznab`,
      enabled: true,
      minIntervalSec: 1,
      options: {},
    });
    const storage = app.storages.create({
      name: 'Local Cloud',
      kind: 'local',
      enabled: true,
      config: { directory: storageDir },
    });
    app.notifications.create({
      name: 'hook',
      kind: 'webhook',
      enabled: true,
      events: ['download.uploaded'],
      config: { url: 'https://hook.test/magflow' },
    });

    const task = app.tasks.create({
      name: 'The Matrix',
      query: 'matrix',
      siteIds: [site.id],
      intervalSec: 600,
      refreshLimit: 0,
      autoDownload: true,
      downloadLimit: 5,
      minSeeders: 1,
      includeKeywords: [],
      excludeKeywords: [],
      maxSizeGb: null,
      storageId: storage.id,
      postAction: 'delete_torrent_and_files',
    });

    const result = await app.tasks.refresh(task.id);
    expect(result).toMatchObject({ added: 1, failed: 0 });
    expect(added).toHaveLength(1);
    expect(added[0]).toContain(HASH);

    const downloads = app.tasks.listDownloads(task.id);
    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.status).toBe('queued');

    await app.transfer?.sync();

    const row = db
      .prepare('SELECT status, progress, remote_path FROM downloads WHERE task_id = ?')
      .get(task.id) as { status: string; progress: number; remote_path: string };
    expect(row.status).toBe('uploaded');
    expect(row.progress).toBe(1);
    expect(row.remote_path).toContain(storageDir);
    expect(existsSync(row.remote_path)).toBe(true);

    expect(removed).toEqual([{ hash: HASH, deleteFiles: true }]);
    expect(notified).toEqual(['https://hook.test/magflow']);
  });
});
