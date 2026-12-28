import type lunr from 'lunr';

export interface SearchData {
  index: lunr.Index;
  store: Record<string, { title: string }>;
}

let pending: Promise<SearchData> | null = null;

/**
 * Load the search index the first time someone reaches for the search box. It's about 1 MB of
 * JSON (250 KB compressed), too much to fetch and parse on every page. The result lives as
 * long as the tab, page changes included, since the client router keeps modules loaded. A
 * failed load is forgotten, so the next use tries again.
 */
export function loadSearchIndex(): Promise<SearchData> {
  pending ??= load().catch((err) => {
    pending = null;
    throw err;
  });
  return pending;
}

async function load(): Promise<SearchData> {
  const [{ default: lunr }, res] = await Promise.all([import('lunr'), fetch('/search-index.json')]);
  if (!res.ok) throw new Error(`Search index: HTTP ${res.status}`);
  const data = await res.json();
  return { index: lunr.Index.load(data.index), store: data.store };
}
