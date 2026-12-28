export interface Tartan {
  id: number;
  name: string;
  description: string;
  palette: string;
  threadcount: string;
  slug: string;
  parent_slug: string | null;
  parent_id: number | null;
  is_official: boolean;
  ref_id: number | null;
  created_at: string;
}

export interface TartanListResult {
  tartans: Tartan[];
  total: number;
}

export interface AdjacentTartans {
  previous: { slug: string; name: string } | null;
  next: { slug: string; name: string } | null;
}

export interface TartanLink {
  id: number;
  slug: string;
  name: string;
}

export interface TartanFamilyTree {
  ancestors: TartanLink[];
  descendants: TartanTreeNode[];
}

export interface TartanTreeNode extends TartanLink {
  parent_id: number | null;
}

export async function getTartanBySlug(db: D1Database, slug: string): Promise<Tartan | null> {
  const result = await db.prepare('SELECT * FROM tartans WHERE slug = ?').bind(slug).first<Tartan>();
  return result || null;
}

// Letter totals only change when a tartan is created, but every letter page asks
// for two of them (its own letter and the previous one). Keep them in memory for
// the life of the Worker isolate, so a crawler sweeping the A-Z pages hits D1
// once per letter instead of twice per page. createTartan clears the cache; other
// isolates catch up within the TTL.
const LETTER_COUNT_TTL_MS = 60 * 60 * 1000;
const letterCountCache = new Map<string, { total: number; expires: number }>();

export function clearLetterCountCache(): void {
  letterCountCache.clear();
}

async function countTartansByLetter(db: D1Database, letterLower: string): Promise<number> {
  const cached = letterCountCache.get(letterLower);
  if (cached && cached.expires > Date.now()) return cached.total;

  const countResult = await db
    .prepare("SELECT COUNT(*) as total FROM tartans WHERE LOWER(SUBSTR(name, 1, 1)) = ?")
    .bind(letterLower)
    .first<{ total: number }>();
  const total = countResult?.total ?? 0;
  letterCountCache.set(letterLower, { total, expires: Date.now() + LETTER_COUNT_TTL_MS });
  return total;
}

export async function getTartansByLetter(
  db: D1Database,
  letter: string,
  page: number = 1,
  pageSize: number = 60
): Promise<TartanListResult> {
  const offset = (page - 1) * pageSize;
  const letterLower = letter.toLowerCase();
  // The WHERE expressions here and in countTartansByLetter must stay textually
  // identical to idx_name_letter (migration 0005) or SQLite falls back to a full scan.

  const total = await countTartansByLetter(db, letterLower);

  const tartans = await db
    .prepare("SELECT * FROM tartans WHERE LOWER(SUBSTR(name, 1, 1)) = ? ORDER BY slug ASC LIMIT ? OFFSET ?")
    .bind(letterLower, pageSize, offset)
    .all<Tartan>();

  return { tartans: tartans.results || [], total };
}

export interface TartanPage {
  tartan: Tartan;
  adjacent: AdjacentTartans;
  family: TartanFamilyTree;
}

/** Everything a tartan's page shows, in one round trip to D1 instead of five. */
export async function getTartanPage(db: D1Database, slug: string): Promise<TartanPage | null> {
  const [tartan, previous, next, ancestors, descendants] = await db.batch<any>([
    db.prepare('SELECT * FROM tartans WHERE slug = ?').bind(slug),
    db.prepare('SELECT slug, name FROM tartans WHERE slug < ? ORDER BY slug DESC LIMIT 1').bind(slug),
    db.prepare('SELECT slug, name FROM tartans WHERE slug > ? ORDER BY slug ASC LIMIT 1').bind(slug),
    db.prepare(`
      WITH RECURSIVE ancestors(id, slug, name, parent_id) AS (
        SELECT id, slug, name, parent_id FROM tartans WHERE slug = ?
        UNION ALL
        SELECT t.id, t.slug, t.name, t.parent_id
        FROM tartans t
        JOIN ancestors a ON a.parent_id = t.id
      )
      SELECT id, slug, name FROM ancestors WHERE slug != ?
    `).bind(slug, slug),
    db.prepare(`
      WITH RECURSIVE descendants(id, slug, name, parent_id) AS (
        SELECT id, slug, name, parent_id FROM tartans
        WHERE parent_id = (SELECT id FROM tartans WHERE slug = ?)
        UNION ALL
        SELECT t.id, t.slug, t.name, t.parent_id
        FROM tartans t
        JOIN descendants d ON d.id = t.parent_id
      )
      SELECT id, slug, name, parent_id FROM descendants
    `).bind(slug),
  ]);

  if (!tartan.results[0]) return null;
  return {
    tartan: tartan.results[0] as Tartan,
    adjacent: { previous: previous.results[0] ?? null, next: next.results[0] ?? null },
    family: {
      ancestors: ancestors.results as TartanLink[],
      descendants: descendants.results as TartanTreeNode[],
    },
  };
}

export async function getTartanById(db: D1Database, id: number): Promise<Tartan | null> {
  const result = await db.prepare('SELECT * FROM tartans WHERE id = ?').bind(id).first<Tartan>();
  return result || null;
}

export async function getTartanLinkById(db: D1Database, id: number): Promise<TartanLink | null> {
  const result = await db
    .prepare('SELECT id, slug, name FROM tartans WHERE id = ?')
    .bind(id)
    .first<TartanLink>();
  return result || null;
}

export async function getChildrenByParentId(db: D1Database, parentId: number): Promise<TartanLink[]> {
  const result = await db
    .prepare('SELECT id, slug, name FROM tartans WHERE parent_id = ? ORDER BY name ASC')
    .bind(parentId)
    .all<TartanLink>();
  return result.results || [];
}

// ORDER BY RANDOM() reads every row (~11k rows read on D1). Instead, pick a random
// id and walk forward by primary key to the next official tartan, which reads a
// handful of rows. The uncorrelated subquery keeps RANDOM() evaluated once. If the
// pick lands past the last official row, wrap around to the first one.
export async function getRandomOfficialSlug(db: D1Database): Promise<string | null> {
  const result = await db
    .prepare(
      "SELECT slug FROM tartans WHERE is_official = 1 AND id >= (SELECT ABS(RANDOM()) % MAX(id) + 1 FROM tartans) ORDER BY id LIMIT 1"
    )
    .first<{ slug: string }>();
  if (result?.slug) return result.slug;

  const fallback = await db
    .prepare("SELECT slug FROM tartans WHERE is_official = 1 ORDER BY id LIMIT 1")
    .first<{ slug: string }>();
  return fallback?.slug || null;
}

export async function createTartan(
  db: D1Database,
  data: { name: string; description?: string; palette: string; threadcount: string; slug: string; parent_slug?: string; parent_id?: number | null }
): Promise<Tartan> {
  const created = await db
    .prepare(
      "INSERT INTO tartans (name, description, palette, threadcount, slug, parent_slug, parent_id, is_official) VALUES (?, ?, ?, ?, ?, ?, ?, 0) RETURNING *"
    )
    .bind(
      data.name,
      data.description || '',
      data.palette,
      data.threadcount,
      data.slug,
      data.parent_slug || null,
      data.parent_id ?? null
    )
    .first<Tartan>();

  letterCountCache.clear();
  return created!;
}

export async function getLetterPageCount(db: D1Database, letter: string, pageSize: number = 60): Promise<number> {
  const total = await countTartansByLetter(db, letter.toLowerCase());
  return Math.ceil(total / pageSize);
}

type D1Database = import('@cloudflare/workers-types').D1Database;
