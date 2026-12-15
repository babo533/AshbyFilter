#!/usr/bin/env node
/**
 * Static Pre-Indexer for AshbyFilter Option 1 (and Option 2 data pipeline).
 *
 * Reads verified boards from `data/ashby-boards.json` (falling back to
 * `src/core/boards.mjs`), fetches each board's live postings from Ashby's
 * public API once centrally, runs the exact deterministic experience &
 * keyword parsers (`src/core/experience.mjs`, `src/core/skills.mjs`), and
 * writes compact sharded JSON + `.json.gz` files into `docs/catalog/` for
 * zero-cost GitHub Pages / CDN hosting.
 *
 * Zero external npm dependencies (Node 22 built-ins only).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { ASHBY_DIRECTORY_BOARDS } from '../src/core/boards.mjs';
import {
  CATALOG_SCHEMA_VERSION,
  CATALOG_SHARDS,
  normalizeCatalogRole,
} from '../src/core/catalog.mjs';
import { EXPERIENCE_RULE_VERSION, extractExperience } from '../src/core/experience.mjs';
import { SKILLS_CATALOG_VERSION, extractJobKeywords } from '../src/core/skills.mjs';
import { listedJobs } from '../src/providers/ashby.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_REGISTRY = path.join(ROOT, 'data', 'ashby-boards.json');
const DEFAULT_OUT_DIR = path.join(ROOT, 'docs', 'catalog');

async function fetchBoardJobs(slug, timeoutMs = 15000) {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429) {
        await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      if (!res.ok) return { ok: false, status: res.status, jobs: [] };
      const payload = await res.json();
      return { ok: true, status: 200, jobs: listedJobs(payload, slug) };
    } catch {
      if (attempt === 1) return { ok: false, status: 0, jobs: [] };
      await new Promise(r => setTimeout(r, 500));
    }
  }
  return { ok: false, status: 0, jobs: [] };
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const current = items[idx++];
      await worker(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
}

function buildStatusHtml(manifest) {
  const rows = manifest.shards
    .map(
      s =>
        `<tr><td><code>${s.id}</code></td><td>${s.label}</td><td>${s.roleCount.toLocaleString()}</td><td>${(s.gzipBytes / 1024).toFixed(1)} KB gz</td><td><a href="${s.url}">${s.url}</a></td></tr>`,
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AshbyFilter Public Job Catalog</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 780px; margin: 48px auto; padding: 0 20px; color: #111; line-height: 1.5; }
    h1 { font-size: 24px; margin: 0 0 8px; }
    p { color: #555; margin: 0 0 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e5e5e5; font-size: 14px; }
    th { font-weight: 600; color: #444; }
    code { background: #f4f4f5; padding: 2px 6px; border-radius: 5px; }
    a { color: #111; font-weight: 600; }
  </style>
</head>
<body>
  <h1>AshbyFilter Public Pre-Indexed Catalog</h1>
  <p>${manifest.totalRoles.toLocaleString()} live roles across ${manifest.totalBoards.toLocaleString()} verified Ashby companies · updated ${manifest.generatedAt} · parser v${manifest.ruleVersion}</p>
  <p>Manifest: <a href="manifest.json">manifest.json</a> · Zero PII — all resume matching runs 100% locally in your browser via IndexedDB.</p>
  <table>
    <thead><tr><th>Shard</th><th>Category</th><th>Roles</th><th>Size</th><th>JSON</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
</body>
</html>
`;
}

/**
 * Builds the sharded static catalog in `outDir` from an array of board objects.
 */
export async function buildCatalog({
  boards = ASHBY_DIRECTORY_BOARDS,
  outDir = DEFAULT_OUT_DIR,
  concurrency = 10,
  fetchBoard = fetchBoardJobs,
} = {}) {
  const generatedAt = new Date().toISOString();
  const shardBuckets = new Map(CATALOG_SHARDS.map(s => [s.id, []]));
  const boardSummaries = [];
  let succeededBoards = 0;
  let failedBoards = 0;

  await runPool(boards, concurrency, async board => {
    const slug = String(board.slug || '').trim();
    if (!slug) return;
    const res = await fetchBoard(slug);
    if (!res.ok) {
      failedBoards++;
      return;
    }
    succeededBoards++;
    const boardKey = slug.toLowerCase();
    const displayName = board.name || slug;
    let roleCount = 0;

    for (const job of res.jobs) {
      const experience = extractExperience(job.description, { title: job.title });
      const jdKeywords = extractJobKeywords(job.description).slice(0, 20).map(k => k.name);
      const normalized = normalizeCatalogRole(
        {
          ats: board.ats || 'ashby',
          boardKey,
          board: displayName,
          id: job.id,
          title: job.title,
          department: job.department,
          location: job.location,
          secondaryLocations: job.secondaryLocations || [],
          isRemote: Boolean(job.isRemote),
          workplaceType: job.workplaceType || '',
          employmentType: job.employmentType,
          url: job.jobUrl,
          experience,
          jdKeywords,
        },
        { ats: board.ats || 'ashby', boardKey, board: displayName },
      );
      if (!normalized) continue;
      const bucket = shardBuckets.get(normalized.shard) || shardBuckets.get('other');
      bucket.push(normalized);
      roleCount++;
    }

    if (roleCount > 0) {
      boardSummaries.push({
        slug,
        boardKey,
        name: displayName,
        sector: board.sector || 'Other',
        ats: board.ats || 'ashby',
        roleCount,
      });
    }
  });

  boardSummaries.sort((a, b) => b.roleCount - a.roleCount || a.name.localeCompare(b.name));

  const shardsDir = path.join(outDir, 'shards');
  await mkdir(shardsDir, { recursive: true });

  const shardManifestEntries = [];
  let totalRoles = 0;

  for (const shardDef of CATALOG_SHARDS) {
    const roles = shardBuckets.get(shardDef.id) || [];
    roles.sort((a, b) => a.boardKey.localeCompare(b.boardKey) || a.title.localeCompare(b.title));
    totalRoles += roles.length;

    const jsonText = JSON.stringify({
      schemaVersion: CATALOG_SCHEMA_VERSION,
      shard: shardDef.id,
      generatedAt,
      roleCount: roles.length,
      roles,
    });
    const rawBuf = Buffer.from(jsonText, 'utf8');
    const gzBuf = gzipSync(rawBuf, { level: 9 });

    await writeFile(path.join(shardsDir, `${shardDef.id}.json`), rawBuf);
    await writeFile(path.join(shardsDir, `${shardDef.id}.json.gz`), gzBuf);

    shardManifestEntries.push({
      id: shardDef.id,
      label: shardDef.label,
      roleCount: roles.length,
      bytes: rawBuf.length,
      gzipBytes: gzBuf.length,
      url: `shards/${shardDef.id}.json`,
      gzipUrl: `shards/${shardDef.id}.json.gz`,
    });
  }

  const manifest = {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    generatedAt,
    ruleVersion: EXPERIENCE_RULE_VERSION,
    skillsVersion: SKILLS_CATALOG_VERSION,
    totalBoards: boardSummaries.length,
    succeededBoards,
    failedBoards,
    totalRoles,
    shards: shardManifestEntries,
    boards: boardSummaries,
  };

  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(path.join(outDir, 'index.html'), buildStatusHtml(manifest));

  return manifest;
}

function parseArgs(argv) {
  const opts = {
    registry: DEFAULT_REGISTRY,
    outDir: DEFAULT_OUT_DIR,
    concurrency: 10,
    limit: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--registry' && argv[i + 1]) opts.registry = path.resolve(argv[++i]);
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (a === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]) || 10);
    else if (a === '--limit' && argv[i + 1]) opts.limit = Math.max(1, Number(argv[++i]) || 50);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let boards = ASHBY_DIRECTORY_BOARDS;
  try {
    const reg = JSON.parse(await readFile(opts.registry, 'utf8'));
    if (Array.isArray(reg?.boards) && reg.boards.length > 0) {
      boards = reg.boards;
      console.log(`[catalog] Loaded ${boards.length} boards from ${opts.registry}`);
    }
  } catch {
    console.log(`[catalog] Using built-in ${boards.length} verified directory boards`);
  }

  if (opts.limit && boards.length > opts.limit) {
    boards = boards.slice(0, opts.limit);
  }

  console.log(`[catalog] Pre-indexing ${boards.length} Ashby boards -> ${opts.outDir} ...`);
  const manifest = await buildCatalog({
    boards,
    outDir: opts.outDir,
    concurrency: opts.concurrency,
  });

  const totalGzKb = manifest.shards.reduce((s, sh) => s + sh.gzipBytes, 0) / 1024;
  console.log(
    `[catalog] Built ${manifest.totalRoles.toLocaleString()} roles across ${manifest.totalBoards} active companies (${totalGzKb.toFixed(1)} KB gzipped total)`,
  );
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
