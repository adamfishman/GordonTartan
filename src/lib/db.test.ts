import { describe, it, expect, beforeEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import {
  getTartanBySlug,
  getTartansByLetter,
  getTartanPage,
  getRandomOfficialSlug,
  createTartan,
  getLetterPageCount,
  clearLetterCountCache,
} from './db'

// Letter counts are cached per isolate; start every test cold.
beforeEach(() => clearLetterCountCache())

// ---------------------------------------------------------------------------
// Mock helper
// ---------------------------------------------------------------------------
// Builds a lightweight D1Database stand-in. `calls` is an ordered list of
// async factory functions; each one is consumed (in order) the next time
// first(), all(), or run() is invoked on any prepared statement.
//
// bind() returns the same statement object so that both
//   db.prepare(sql).first()          and
//   db.prepare(sql).bind(...).first()
// work correctly.
function makeDb(calls: Array<() => Promise<any>>): any {
  const queue = [...calls]

  const makeStatement = (): any => {
    const stmt: any = {
      bind: () => stmt,
      first: () => (queue.shift() ?? (() => Promise.resolve(null)))(),
      all: () => (queue.shift() ?? (() => Promise.resolve({ results: [] })))(),
      run: () => (queue.shift() ?? (() => Promise.resolve()))(),
    }
    return stmt
  }

  return {
    prepare: () => makeStatement(),
  }
}

// ---------------------------------------------------------------------------
// Shared fixture
// ---------------------------------------------------------------------------
const baseTartan = {
  id: 1,
  name: 'Gordon',
  description: '',
  palette: 'G#005020 K#101010 W#E0E0E0 Y#C8A000',
  threadcount: 'G/36 K2 W4 K2 G/36',
  slug: 'gordon',
  parent_slug: null,
  parent_id: null,
  is_official: true,
  ref_id: 1,
  created_at: '2024-01-01T00:00:00Z',
}

// ---------------------------------------------------------------------------
// getTartanBySlug
// ---------------------------------------------------------------------------
describe('getTartanBySlug', () => {
  it('returns a tartan when the slug exists', async () => {
    const db = makeDb([async () => baseTartan])
    const result = await getTartanBySlug(db, 'gordon')
    expect(result).toEqual(baseTartan)
  })

  it('returns null when the slug does not exist', async () => {
    const db = makeDb([async () => null])
    const result = await getTartanBySlug(db, 'no-such-tartan')
    expect(result).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// getTartansByLetter
// ---------------------------------------------------------------------------
describe('getTartansByLetter', () => {
  it('returns tartans and total for a given letter', async () => {
    const second = { ...baseTartan, id: 2, slug: 'gordon-modern' }
    const db = makeDb([
      async () => ({ total: 2 }),
      async () => ({ results: [baseTartan, second] }),
    ])
    const result = await getTartansByLetter(db, 'G')
    expect(result.total).toBe(2)
    expect(result.tartans).toHaveLength(2)
    expect(result.tartans[0].slug).toBe('gordon')
  })

  it('returns empty results when no tartans exist for the letter', async () => {
    const db = makeDb([
      async () => ({ total: 0 }),
      async () => ({ results: [] }),
    ])
    const result = await getTartansByLetter(db, 'X')
    expect(result.total).toBe(0)
    expect(result.tartans).toHaveLength(0)
  })

  it('defaults total to 0 when the count query returns null', async () => {
    const db = makeDb([
      async () => null,
      async () => ({ results: [] }),
    ])
    const result = await getTartansByLetter(db, 'Z')
    expect(result.total).toBe(0)
  })

  it('applies pagination via the page parameter', async () => {
    // page 2, pageSize 60 → offset 60; we just verify the db is called and
    // the results are passed through correctly
    const db = makeDb([
      async () => ({ total: 120 }),
      async () => ({ results: [baseTartan] }),
    ])
    const result = await getTartansByLetter(db, 'G', 2, 60)
    expect(result.total).toBe(120)
    expect(result.tartans).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// getTartanPage
// ---------------------------------------------------------------------------
// Runs the real SQL, against SQLite with the real migrations.
describe('getTartanPage', () => {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of readdirSync('migrations').sort()) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'))
  const add = (id: number, slug: string, parent: number | null = null) =>
    sqlite
      .prepare('INSERT INTO tartans (id, name, description, palette, threadcount, slug, parent_id, is_official) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
      .run(id, slug.toUpperCase(), '', 'K#000000', 'K/2 K2', slug, parent)
  add(1, 'bruce')
  add(2, 'gordon')
  add(3, 'gordon-red', 2)
  add(4, 'gordon-red-dark', 3)
  add(5, 'wallace')

  let trips = 0
  const db: any = {
    prepare: (sql: string) => ({ bind: (...args: any[]) => () => ({ results: sqlite.prepare(sql).all(...args) }) }),
    batch: async (statements: Array<() => any>) => {
      trips++
      return statements.map((run) => run())
    },
  }
  const slugs = (rows: Array<{ slug: string }>) => rows.map((r) => r.slug)

  it('returns the tartan, its neighbours and its family in one round trip', async () => {
    trips = 0
    const page = await getTartanPage(db, 'gordon-red')
    expect(page?.tartan.id).toBe(3)
    expect(page?.adjacent).toMatchObject({ previous: { slug: 'gordon' }, next: { slug: 'gordon-red-dark' } })
    expect(slugs(page!.family.ancestors)).toEqual(['gordon'])
    expect(slugs(page!.family.descendants)).toEqual(['gordon-red-dark'])
    expect(trips).toBe(1)
  })

  it('includes every generation below, with parents for building the tree', async () => {
    const page = await getTartanPage(db, 'gordon')
    expect(page?.family.ancestors).toEqual([])
    expect(page?.family.descendants.map((d) => [d.slug, d.parent_id])).toEqual([['gordon-red', 2], ['gordon-red-dark', 3]])
  })

  it('has no neighbour past either end, and no family for a tartan on its own', async () => {
    const first = await getTartanPage(db, 'bruce')
    const last = await getTartanPage(db, 'wallace')
    expect(first?.adjacent.previous).toBeNull()
    expect(last?.adjacent.next).toBeNull()
    expect(first?.family).toEqual({ ancestors: [], descendants: [] })
  })

  it('returns null for an unknown slug', async () => {
    expect(await getTartanPage(db, 'gordon-blue')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// getRandomOfficialSlug
// ---------------------------------------------------------------------------
describe('getRandomOfficialSlug', () => {
  it('returns a slug when an official tartan exists', async () => {
    const db = makeDb([async () => ({ slug: 'gordon' })])
    const result = await getRandomOfficialSlug(db)
    expect(result).toBe('gordon')
  })

  it('wraps around to the first official tartan when the random pick overshoots', async () => {
    const db = makeDb([async () => null, async () => ({ slug: 'abercrombie' })])
    const result = await getRandomOfficialSlug(db)
    expect(result).toBe('abercrombie')
  })

  it('returns null when there are no official tartans', async () => {
    const db = makeDb([async () => null, async () => null])
    const result = await getRandomOfficialSlug(db)
    expect(result).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// createTartan
// ---------------------------------------------------------------------------
describe('createTartan', () => {
  it('inserts a new tartan and returns the created record', async () => {
    const newTartan = { ...baseTartan, id: 99, name: 'My Custom', slug: 'my-custom', is_official: false }
    // One DB call: INSERT ... RETURNING * → first()
    const db = makeDb([async () => newTartan])
    const result = await createTartan(db, {
      name: 'My Custom',
      palette: baseTartan.palette,
      threadcount: baseTartan.threadcount,
      slug: 'my-custom',
    })
    expect(result).toEqual(newTartan)
    expect(result.slug).toBe('my-custom')
  })

  it('passes optional description and parent_slug to the database', async () => {
    const newTartan = { ...baseTartan, id: 100, slug: 'custom-child', parent_slug: 'gordon' }
    const db = makeDb([async () => newTartan])
    const result = await createTartan(db, {
      name: 'Custom Child',
      description: 'A variant',
      palette: baseTartan.palette,
      threadcount: baseTartan.threadcount,
      slug: 'custom-child',
      parent_slug: 'gordon',
    })
    expect(result.parent_slug).toBe('gordon')
  })
})

// ---------------------------------------------------------------------------
// getLetterPageCount
// ---------------------------------------------------------------------------
describe('getLetterPageCount', () => {
  it('returns the ceiling of total divided by the default pageSize (60)', async () => {
    const db = makeDb([async () => ({ total: 125 })])
    const pages = await getLetterPageCount(db, 'G')
    expect(pages).toBe(3) // ceil(125 / 60)
  })

  it('returns 0 when no tartans exist for the letter', async () => {
    const db = makeDb([async () => ({ total: 0 })])
    const pages = await getLetterPageCount(db, 'X')
    expect(pages).toBe(0)
  })

  it('returns 1 when total exactly equals pageSize', async () => {
    const db = makeDb([async () => ({ total: 60 })])
    const pages = await getLetterPageCount(db, 'G')
    expect(pages).toBe(1)
  })

  it('respects a custom pageSize', async () => {
    const db = makeDb([async () => ({ total: 10 })])
    const pages = await getLetterPageCount(db, 'G', 3)
    expect(pages).toBe(4) // ceil(10 / 3)
  })

  it('defaults total to 0 when the count query returns null', async () => {
    const db = makeDb([async () => null])
    const pages = await getLetterPageCount(db, 'Z')
    expect(pages).toBe(0)
  })

  it('caches the count so repeat calls for a letter skip the database', async () => {
    let queries = 0
    const db = makeDb([async () => { queries++; return { total: 125 } }])
    expect(await getLetterPageCount(db, 'G')).toBe(3)
    expect(await getLetterPageCount(db, 'g')).toBe(3)
    expect(queries).toBe(1)
  })

  it('drops cached counts after a tartan is created', async () => {
    const newTartan = { ...baseTartan, id: 101, slug: 'gordon-new' }
    const db = makeDb([
      async () => ({ total: 60 }),   // first count
      async () => newTartan,         // INSERT ... RETURNING
      async () => ({ total: 61 }),   // recount after cache cleared
    ])
    expect(await getLetterPageCount(db, 'G')).toBe(1)
    await createTartan(db, { name: 'Gordon New', palette: 'p', threadcount: 't', slug: 'gordon-new' })
    expect(await getLetterPageCount(db, 'G')).toBe(2)
  })
})
