import { useState } from 'react';
import { api, formatBytes, type SearchFailure, type SearchHit } from '../lib/api.js';
import { Button, EmptyState, ErrorBanner, Input, PageHeader, Pill } from '../components/ui.js';

export function SearchPage() {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [failures, setFailures] = useState<SearchFailure[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (term === '') {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await api.search(term);
      setHits(response.results);
      setFailures(response.failures);
      setSearched(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '搜索失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="搜索" subtitle="跨站点实时聚合并按做种数排序，结果不会自动下载" />

      <form className="search-bar" onSubmit={submit}>
        <Input
          value={query}
          placeholder="输入关键词，例如：奥本海默 2160p"
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button variant="primary" type="submit" disabled={busy || query.trim() === ''}>
          {busy ? '搜索中…' : '搜索'}
        </Button>
      </form>

      <ErrorBanner message={error} />

      {failures.length > 0 ? (
        <div className="banner banner-warning">
          {failures.map((failure) => (
            <p key={failure.siteId}>
              {failure.siteName}：{failure.message}
            </p>
          ))}
        </div>
      ) : null}

      <div className="list">
        {searched && hits.length === 0 ? (
          <EmptyState title="没有找到结果" body="换个关键词，或检查站点是否启用并可访问。" />
        ) : null}

        {hits.map((hit) => (
          <article key={`${hit.infoHash ?? hit.magnet}`} className="row">
            <div className="row-main">
              <div className="row-title">
                <span className="truncate">{hit.title}</span>
                {hit.seeders !== null ? <Pill tone="success">{hit.seeders} 做种</Pill> : null}
              </div>
              <p className="row-meta">
                {hit.siteName ?? '未知站点'} · {formatBytes(hit.sizeBytes)}
                {hit.category ? ` · ${hit.category}` : ''}
              </p>
            </div>
            <div className="row-actions">
              <Button
                onClick={() => {
                  void navigator.clipboard?.writeText(hit.magnet);
                }}
              >
                复制磁力
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
