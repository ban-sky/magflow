import type { FetchText } from './adapters.js';

const REQUEST_TIMEOUT_MS = 20_000;
const USER_AGENT = 'MagFlow/0.1 (self-hosted magnet search)';

/**
 * Fetches a site response with a hard timeout. Errors never include the
 * request URL so API keys in query strings cannot leak into logs or the API.
 */
export const defaultFetchText: FetchText = async (url: string): Promise<string> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new Error(`站点返回 HTTP ${response.status}`);
    }
    return await response.text();
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('站点请求超时');
    }
    throw error instanceof Error ? error : new Error('站点请求失败');
  } finally {
    clearTimeout(timer);
  }
};
