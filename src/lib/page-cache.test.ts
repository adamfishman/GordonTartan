import { describe, it, expect, vi, beforeEach } from 'vitest'
import { withPageCache, PAGE_CACHE_SECONDS } from './page-cache'

const store = new Map<string, Response>()
const cache = {
  match: async (key: any) => store.get(key.url)?.clone(),
  put: async (key: any, res: Response) => void store.set(key.url, res),
}
const page = () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })

async function visit(path: string, render = vi.fn(async () => page()), build = 'b1', init?: RequestInit) {
  const pending: Promise<unknown>[] = []
  const res = await withPageCache(new Request(`https://example.com${path}`, init), build, cache, (p) => pending.push(p), render)
  await Promise.all(pending)
  return { res, rendered: render.mock.calls.length }
}

describe('withPageCache', () => {
  beforeEach(() => store.clear())

  it.each(['/tartan/gordon', '/tartan/gordon/edit', '/tartans/g/2'])('renders %s once, then serves the saved copy', async (path) => {
    const first = await visit(path)
    expect(first.rendered).toBe(1)
    expect(first.res.headers.get('Cache-Control')).toBe(`public, max-age=0, s-maxage=${PAGE_CACHE_SECONDS}`)
    const second = await visit(path)
    expect(second.rendered).toBe(0)
    expect(await second.res.text()).toBe('<html>')
  })

  it('shares one copy between links that differ only in the query string', async () => {
    await visit('/tartan/gordon?utm_source=x')
    expect((await visit('/tartan/gordon')).rendered).toBe(0)
  })

  it('renders again after a deploy', async () => {
    await visit('/tartan/gordon')
    expect((await visit('/tartan/gordon', undefined, 'b2')).rendered).toBe(1)
  })

  it.each(['/', '/random', '/api/random', '/tartan/create', '/search-index.json'])('leaves %s alone', async (path) => {
    const { res } = await visit(path)
    expect(res.headers.has('Cache-Control')).toBe(false)
    expect(store.size).toBe(0)
  })

  it('only saves plain successful GETs', async () => {
    await visit('/tartan/new', vi.fn(async () => new Response(null, { status: 302, headers: { Location: '/404' } })))
    await visit('/tartan/new', vi.fn(async () => new Response('x', { headers: { 'Set-Cookie': 'a=b' } })))
    await visit('/tartan/new', undefined, 'b1', { method: 'POST' })
    expect(store.size).toBe(0)
  })
})
