/**
 * Tartan pages are the same for everyone and change only when a tartan is saved, so serve them
 * from Cloudflare's edge cache instead of querying D1 on every view. A tartan saved since then
 * can be missing from its parent's, neighbours' and letter pages for up to PAGE_CACHE_SECONDS.
 */
export const PAGE_CACHE_SECONDS = 60 * 60;

type PageCache = Pick<Cache, 'match' | 'put'>;

export async function withPageCache(
  request: Request,
  buildId: string,
  cache: PageCache,
  waitUntil: (promise: Promise<unknown>) => void,
  render: () => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  // Pages with a tartan or a letter; not the API, /random or /tartan/create
  if (request.method !== 'GET' || !/^\/tartans?\/./.test(url.pathname) || url.pathname === '/tartan/create') {
    return render();
  }

  // These pages ignore the query string, so leave it out of the key: links with tracking
  // parameters share one copy.
  const key = new Request(`${url.origin}${url.pathname}?build=${buildId}`);
  const hit = await cache.match(key);
  if (hit) return hit;

  const response = await render();
  // Unknown tartans redirect to /404: don't keep those, since the slug may be saved next
  if (response.status !== 200 || response.headers.has('Set-Cookie')) return response;

  const page = new Response(response.body, response);
  // The edge keeps it; browsers check back every time
  page.headers.set('Cache-Control', `public, max-age=0, s-maxage=${PAGE_CACHE_SECONDS}`);
  waitUntil(cache.put(key, page.clone()));
  return page;
}
