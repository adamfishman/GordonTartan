import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

function slugify(str) {
  const a = 'àáäâãåăæąçćčđďèéěėëêęğǵḧìíïîįłḿǹńňñòóöôœøṕŕřßşśšșťțùúüûǘůűūųẃẍÿýźžż·/_,:;';
  const b = 'aaaaaaaaacccddeeeeeeegghiiiiilmnnnnooooooprrsssssttuuuuuuuuuwxyyzzz------';
  const p = new RegExp(a.split('').join('|'), 'g');
  return str
    .toString()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(p, (c) => b.charAt(a.indexOf(c)))
    .replace(/&/g, '-and-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
}

function parseCSV(content) {
  const lines = content.split('\n');
  const records = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const fields = [];
    let current = '';
    let inQuotes = false;

    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '"') {
        if (inQuotes && j + 1 < line.length && line[j + 1] === '"') {
          current += '"';
          j++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        fields.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    fields.push(current);

    if (fields.length >= 4) {
      records.push({
        Name: fields[0],
        Palette: fields[1],
        Threadcount: fields[2],
        Origin_URL: fields[3],
      });
    }
  }
  return records;
}

function parseRefId(originUrl) {
  if (!originUrl) return null;
  try {
    const url = new URL(originUrl);
    const ref = url.searchParams.get('ref');
    const refId = ref ? Number.parseInt(ref, 10) : NaN;
    return Number.isFinite(refId) ? refId : null;
  } catch {
    return null;
  }
}

const csvPath = resolve(__dirname, '../src/data/tartans.csv');
const csvContent = readFileSync(csvPath, 'utf-8');
const records = parseCSV(csvContent);

console.log(`Parsed ${records.length} tartans from CSV`);

const isLocal = process.argv.includes('--local');
// gordon-tartan-db: the DB binding's id in cloudflare.config.ts
const databaseId = 'e0e62aa5-5586-4370-b7d9-e960a8a31437';
const root = resolve(__dirname, '..');
const tmpDir = resolve(root, '.seed-tmp');

const usedSlugs = new Set();
const slugCounts = {};
const allStatements = [];

for (const record of records) {
  let baseSlug = slugify(record.Name);
  let slug = baseSlug;
  let uniqueName = record.Name;

  if (usedSlugs.has(slug)) {
    // Find next available suffix
    let suffix = slugCounts[baseSlug] || 2;
    while (usedSlugs.has(`${baseSlug}-${suffix}`)) {
      suffix++;
    }
    slugCounts[baseSlug] = suffix + 1;
    slug = `${baseSlug}-${suffix}`;
    uniqueName = `${record.Name} ${suffix}`;
  }

  usedSlugs.add(slug);

  const name = uniqueName.replace(/'/g, "''");
  const palette = record.Palette.replace(/'/g, "''");
  const threadcount = record.Threadcount.replace(/'/g, "''");
  const refId = parseRefId(record.Origin_URL);
  const refValue = refId === null ? 'NULL' : Number(refId);

  allStatements.push(
    `INSERT INTO tartans (name, palette, threadcount, slug, is_official, ref_id) VALUES ('${name}', '${palette}', '${threadcount}', '${slug}', 1, ${refValue});`
  );
}

console.log(`Generated ${allStatements.length} INSERT statements, applying to the ${isLocal ? 'local' : 'production'} database...`);

// cf can't run a SQL file against the local database, but it can apply one as a migration.
// Its own tracking table (d1_seed) keeps it apart from the schema migrations, and means a
// second run does nothing instead of failing on duplicate slugs.
rmSync(tmpDir, { recursive: true, force: true });
mkdirSync(tmpDir, { recursive: true });
writeFileSync(resolve(tmpDir, 'seed.sql'), allStatements.join('\n'));

try {
  execFileSync(
    'npx',
    ['cf', 'd1', 'migrations', 'apply', databaseId, ...(isLocal ? ['--local'] : []), '--dir', '.seed-tmp', '--table', 'd1_seed'],
    { stdio: 'inherit', cwd: root },
  );
} catch {
  process.exitCode = 1;
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

if (!process.exitCode) console.log(`Done! Seeded ${allStatements.length} tartans.`);
