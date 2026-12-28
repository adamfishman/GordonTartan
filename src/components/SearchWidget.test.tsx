// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import lunr from 'lunr'

const docs = [
  { slug: 'gordon', title: 'Gordon' },
  { slug: 'gordon-red', title: 'Gordon Red' },
  { slug: 'fraser-red', title: 'Fraser Red' },
]
const index = lunr(function () {
  this.ref('slug')
  this.field('title')
  docs.forEach((d) => this.add(d))
})
const payload = JSON.parse(
  JSON.stringify({ index, store: Object.fromEntries(docs.map((d) => [d.slug, { title: d.title }])) }),
)
const ok = () => ({ ok: true, json: async () => payload }) as Response

async function renderWidget() {
  // The index is kept for the life of the module, so start each test with a new one
  vi.resetModules()
  const { default: SearchWidget } = await import('./SearchWidget')
  render(<SearchWidget />)
  return screen.getByRole('searchbox')
}
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
const titles = () => screen.queryAllByRole('link').map((a) => a.textContent)

describe('SearchWidget', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => ok())))
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('does not download the index until the box is used, then only once', async () => {
    const input = await renderWidget()
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.focus(input)
    type(input, 'gord')
    await waitFor(() => expect(titles()).toEqual(expect.arrayContaining(['Gordon', 'Gordon Red'])))
    type(input, 'gordon')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('shows results for text typed before the index arrives, without a false "no matches"', async () => {
    let arrive!: (r: Response) => void
    vi.mocked(fetch).mockReturnValue(new Promise((r) => { arrive = r }))
    const input = await renderWidget()
    type(input, 'gor')
    type(input, 'fraser')
    expect(screen.queryByText(/no matches/i)).toBeNull()
    arrive(ok())
    await waitFor(() => expect(titles()).toEqual(['Fraser Red']))
  })

  it('matches every word, and keeps results while the next word is one letter', async () => {
    const input = await renderWidget()
    type(input, 'gordon red')
    await waitFor(() => expect(titles()).toEqual(['Gordon Red']))
    type(input, 'gordon red x')
    await new Promise((r) => setTimeout(r))
    expect(titles()).toEqual(['Gordon Red'])
  })

  it('says when nothing matches, and clears on reset', async () => {
    const input = await renderWidget()
    type(input, 'zzzz')
    await screen.findByText(/no matches/i)
    fireEvent.click(screen.getByRole('button', { name: 'Reset search' }))
    expect(screen.queryByText(/no matches/i)).toBeNull()
  })

  it('tries again after a failed download', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 503 } as Response)
    const input = await renderWidget()
    type(input, 'gor')
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r))
    type(input, 'gordon')
    await waitFor(() => expect(titles()).toContain('Gordon'))
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
