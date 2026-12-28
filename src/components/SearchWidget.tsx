import { useState, useRef } from 'react';
import type lunr from 'lunr';
import { loadSearchIndex, type SearchData } from '../lib/searchIndex';

interface SearchResult {
  slug: string;
  title: string;
}

function SearchResults({ results }: { results: SearchResult[] }) {
  return (
    <div className="search-results">
      {results.length ? (
        <>
          <h2>
            {results.length} tartan{results.length === 1 ? '' : 's'} matched your query
          </h2>
          <ul>
            {results.map((result) => (
              <li key={result.slug}>
                <a href={`/tartan/${result.slug}`}>{result.title}</a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Sorry, no matches found.</p>
      )}
    </div>
  );
}

// LEADING | TRAILING. A literal, so the widget itself doesn't need lunr loaded.
const WILDCARD_BOTH = 3 as lunr.Query.wildcard;

// null when the last word is still too short to search: keep showing what's there
function search({ index, store }: SearchData, query: string): SearchResult[] | null {
  const keywords = query.trim().replace(/\*/g, '').toLowerCase().split(/\s+/);
  if (keywords[keywords.length - 1].length < 2) return null;

  let matches: SearchResult[] | null = null;
  for (const el of keywords.filter((k) => k.length > 1)) {
    const found = index
      .query((q) => {
        q.term(el, { editDistance: el.length > 5 ? 1 : 0 });
        q.term(el, { wildcard: WILDCARD_BOTH });
      })
      .map(({ ref }) => ({ slug: ref, title: store[ref]?.title || ref }));
    matches = matches ? matches.filter((m) => found.some((f) => f.slug === m.slug)) : found;
  }
  return matches ?? [];
}

export default function SearchWidget() {
  const inputEl = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  // null until the index has loaded and a search has run
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const latest = useRef('');

  // Start loading when the box gets focus, so the index is usually ready by the first letters.
  const preload = () => {
    loadSearchIndex().catch(() => {});
  };

  const handleSearch = async (query: string) => {
    setValue(query);
    latest.current = query;

    if (!query.trim().length) {
      setResults(null);
      return;
    }

    try {
      const data = await loadSearchIndex();
      // Only the newest text counts: letters typed while loading each wait here.
      if (latest.current !== query) return;
      const found = search(data, query);
      if (found) setResults(found);
    } catch {
      // Search index not available; the next letter tries again
    }
  };

  return (
    <div className="search-wrapper">
      <div role="search">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ position: 'absolute', top: '0.7rem', left: '0.25rem', pointerEvents: 'none' }}>
          <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 10l4.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <label htmlFor="search-input" className="visually-hidden">
          Search Tartans by Name
        </label>
        <input
          id="search-input"
          className={value.length ? 'search-input' : 'search-input mobile-minified'}
          ref={inputEl}
          type="search"
          value={value}
          onFocus={preload}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder="Search Tartans by Name"
        />
        {value && (
          <button
            type="button"
            aria-label="Reset search"
            onClick={() => {
              handleSearch('');
              inputEl.current?.focus();
            }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>
      {value.trim().length > 1 && results && <SearchResults results={results} />}
    </div>
  );
}
