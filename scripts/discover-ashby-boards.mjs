#!/usr/bin/env node
/**
 * Multi-source Ashby company slug discovery & live verifier.
 *
 * Discovers candidate `jobs.ashbyhq.com/<slug>` boards from:
 *   1. Common Crawl CDX Index API (latest N web crawl indexes)
 *   2. Internet Archive Wayback CDX API
 *   3. Existing `data/ashby-boards.json` registry + curated `src/core/boards.mjs`
 *   4. Optional `--input <file>` newline-delimited slug/URL file
 *
 * Every discovered slug is verified directly against Ashby's official public
 * posting API (`https://api.ashbyhq.com/posting-api/job-board/<slug>`) so the
 * published registry contains only real, live Ashby job boards.
 *
 * Zero external npm dependencies (Node 22 built-ins only).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASHBY_DIRECTORY_BOARDS } from '../src/core/boards.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'data', 'ashby-boards.json');

const RESERVED_SEGMENTS = new Set([
  'api',
  'app',
  'assets',
  'auth',
  'cdn-cgi',
  'embed',
  'favicon.ico',
  'graphql',
  'health',
  'jobs',
  'login',
  'non-user-graphql',
  'posting-api',
  'robots.txt',
  'sitemap.xml',
  'static',
  'status',
  'widget',
  '_next',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,78}[a-z0-9]$|^[a-z0-9]{1,2}$/i;

/**
 * Extracts and validates a clean Ashby board slug from a URL or raw slug token.
 */
export function extractSlugFromAshbyUrl(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return null;

  let candidate = input;
  if (/^https?:\/\//i.test(input)) {
    try {
      const u = new URL(input);
      if (u.hostname.toLowerCase() !== 'jobs.ashbyhq.com') return null;
      const segments = u.pathname.split('/').filter(Boolean);
      if (!segments.length) return null;
      candidate = decodeURIComponent(segments[0]);
    } catch {
      return null;
    }
  } else if (input.includes('/')) {
    const stripped = input.replace(/^jobs\.ashbyhq\.com\//i, '');
    candidate = stripped.split('/')[0];
  }

  candidate = candidate.trim().replace(/[?#].*$/, '');
  if (!candidate || candidate.length > 80) return null;
  const low = candidate.toLowerCase();
  if (RESERVED_SEGMENTS.has(low) || UUID_RE.test(low)) return null;
  if (!VALID_SLUG_RE.test(candidate)) return null;
  return candidate;
}

/**
 * Parses JSON-lines from Common Crawl CDX responses or JSON-array Wayback CDX responses.
 */
export function parseCdxSlugs(text) {
  const slugs = new Map(); // lower -> original case
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return slugs;

  const add = rawUrl => {
    const str = String(rawUrl ?? '').trim();
    if (!/^https?:\/\/jobs\.ashbyhq\.com\//i.test(str)) return;
    const slug = extractSlugFromAshbyUrl(str);
    if (!slug) return;
    const key = slug.toLowerCase();
    if (!slugs.has(key)) slugs.set(key, slug);
  };

  if (trimmed.startsWith('[')) {
    try {
      const rows = JSON.parse(trimmed);
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (Array.isArray(row) && row.length > 0) add(row[0]);
          else if (typeof row === 'string') add(row);
        }
      }
      return slugs;
    } catch {
      // Fall through to line parser
    }
  }

  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    if (clean.startsWith('{')) {
      try {
        const obj = JSON.parse(clean);
        if (obj?.url) add(obj.url);
      } catch {
        // Ignore malformed JSON line
      }
    } else {
      add(clean);
    }
  }
  return slugs;
}

/**
 * Queries Common Crawl CDX API across the latest `maxIndexes` crawls.
 */
async function discoverFromCommonCrawl({ maxIndexes = 2, maxPagesPerIndex = 8, timeoutMs = 20000 } = {}) {
  const found = new Map();
  try {
    const collRes = await fetch('https://index.commoncrawl.org/collinfo.json', {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!collRes.ok) throw new Error(`collinfo HTTP ${collRes.status}`);
    const collections = await collRes.json();
    const targets = (Array.isArray(collections) ? collections : []).slice(0, maxIndexes);

    for (const coll of targets) {
      const cdxApi = coll?.['cdx-api'];
      if (!cdxApi) continue;

      for (let page = 0; page < maxPagesPerIndex; page++) {
        const url = `${cdxApi}?url=jobs.ashbyhq.com/*&output=json&fl=url&filter=status:200&collapse=urlkey&page=${page}`;
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
          if (res.status === 404 || res.status === 400) break;
          if (!res.ok) break;
          const body = await res.text();
          const pageSlugs = parseCdxSlugs(body);
          for (const [k, v] of pageSlugs) {
            if (!found.has(k)) found.set(k, v);
          }
          if (pageSlugs.size === 0) break;
        } catch {
          break;
        }
      }
    }
    console.log(`[discover] Common Crawl yielded ${found.size} unique candidate slugs`);
  } catch (err) {
    console.warn(`[discover] Common Crawl skipped (${err?.cause?.code || err.message})`);
  }
  return found;
}

/**
 * Queries Internet Archive Wayback CDX API for `jobs.ashbyhq.com/*`.
 */
async function discoverFromWayback({ limit = 25000, timeoutMs = 25000 } = {}) {
  const found = new Map();
  try {
    const url = `https://web.archive.org/cdx/search/cdx?url=jobs.ashbyhq.com/*&output=json&fl=original&filter=statuscode:200&collapse=urlkey&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`Wayback HTTP ${res.status}`);
    const body = await res.text();
    const parsed = parseCdxSlugs(body);
    for (const [k, v] of parsed) {
      if (!found.has(k)) found.set(k, v);
    }
    console.log(`[discover] Wayback CDX yielded ${found.size} unique candidate slugs`);
  } catch (err) {
    console.warn(`[discover] Wayback CDX skipped (${err?.cause?.code || err.message})`);
  }
  return found;
}

/**
 * Verifies a single slug against Ashby's public Job Posting API.
 */
async function verifyAshbySlug(slug, timeoutMs = 12000) {
  const endpoint = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 404) return { ok: false, status: 404 };
      if (res.status === 429) {
        await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      if (!res.ok) return { ok: false, status: res.status };
      const data = await res.json();
      if (!data || !Array.isArray(data.jobs)) return { ok: false, status: 422 };
      const listed = data.jobs.filter(j => j && j.isListed !== false);
      return {
        ok: true,
        status: 200,
        jobCount: listed.length,
        totalReturned: data.jobs.length,
      };
    } catch {
      if (attempt === 1) return { ok: false, status: 0 };
      await new Promise(r => setTimeout(r, 500));
    }
  }
  return { ok: false, status: 0 };
}

/**
 * Formats a fallback company display name from a slug when not in curated seeds.
 */
function formatDisplayName(slug) {
  return String(slug)
    .replace(/[-_.]+/g, ' ')
    .replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
}

/**
 * Merges verified board records with curated metadata cleanly.
 */
export function mergeDiscoveredBoards(existingBoards = [], verifiedMap = new Map(), nowIso = new Date().toISOString()) {
  const curatedByKey = new Map(ASHBY_DIRECTORY_BOARDS.map(b => [b.slug.toLowerCase(), b]));
  const prevByKey = new Map(
    (Array.isArray(existingBoards) ? existingBoards : [])
      .filter(b => b && b.slug)
      .map(b => [String(b.slug).toLowerCase(), b]),
  );

  const out = new Map();
  const STALE_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
  const nowMs = Date.parse(nowIso) || Date.now();

  for (const [key, res] of verifiedMap.entries()) {
    const curated = curatedByKey.get(key);
    const prev = prevByKey.get(key);
    if (res.ok) {
      out.set(key, {
        slug: curated?.slug || prev?.slug || res.slug,
        name: curated?.name || prev?.name || formatDisplayName(res.slug),
        sector: curated?.sector || prev?.sector || 'Other',
        ats: 'ashby',
        jobCount: res.jobCount,
        verifiedAt: nowIso,
      });
    } else if (prev && res.status !== 404) {
      // Transient network error: preserve previously verified entry within grace period
      const age = nowMs - (Date.parse(prev.verifiedAt || '') || 0);
      if (age < STALE_GRACE_MS) out.set(key, prev);
    }
  }

  return [...out.values()].sort(
    (a, b) => (b.jobCount || 0) - (a.jobCount || 0) || a.name.localeCompare(b.name),
  );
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

function parseArgs(argv) {
  const opts = {
    out: DEFAULT_OUT,
    input: null,
    concurrency: 10,
    maxIndexes: 2,
    maxPages: 8,
    maxVerify: 5000,
    skipWeb: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (a === '--input' && argv[i + 1]) opts.input = path.resolve(argv[++i]);
    else if (a === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]) || 10);
    else if (a === '--max-indexes' && argv[i + 1]) opts.maxIndexes = Math.max(1, Number(argv[++i]) || 2);
    else if (a === '--max-pages' && argv[i + 1]) opts.maxPages = Math.max(1, Number(argv[++i]) || 8);
    else if (a === '--max-verify' && argv[i + 1]) opts.maxVerify = Math.max(1, Number(argv[++i]) || 5000);
    else if (a === '--skip-web') opts.skipWeb = true;
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const candidates = new Map(); // lower -> slug
  const addCandidate = raw => {
    const slug = extractSlugFromAshbyUrl(raw);
    if (!slug) return;
    const key = slug.toLowerCase();
    if (!candidates.has(key)) candidates.set(key, slug);
  };

  // 1. Seed with curated verified directory
  for (const b of ASHBY_DIRECTORY_BOARDS) addCandidate(b.slug);

  // 2. Load existing registry if present
  let existingBoards = [];
  try {
    const rawExisting = JSON.parse(await readFile(opts.out, 'utf8'));
    existingBoards = Array.isArray(rawExisting?.boards) ? rawExisting.boards : [];
    for (const b of existingBoards) addCandidate(b.slug);
  } catch {
    // First run
  }

  // 3. Optional extra slug/URL file
  if (opts.input) {
    const text = await readFile(opts.input, 'utf8');
    for (const line of text.split(/\r?\n/)) addCandidate(line);
  }

  // 4. Web discovery (Common Crawl + Wayback CDX)
  if (!opts.skipWeb) {
    const [ccSlugs, wbSlugs] = await Promise.all([
      discoverFromCommonCrawl({ maxIndexes: opts.maxIndexes, maxPagesPerIndex: opts.maxPages }),
      discoverFromWayback(),
    ]);
    for (const [k, v] of ccSlugs) if (!candidates.has(k)) candidates.set(k, v);
    for (const [k, v] of wbSlugs) if (!candidates.has(k)) candidates.set(k, v);
  }

  const queue = [...candidates.entries()].slice(0, opts.maxVerify);
  console.log(`[discover] Verifying ${queue.length} candidate Ashby boards (concurrency=${opts.concurrency})...`);

  const verifiedMap = new Map();
  let checked = 0;
  let liveCount = 0;
  await runPool(queue, opts.concurrency, async ([key, slug]) => {
    const res = await verifyAshbySlug(slug);
    verifiedMap.set(key, { ...res, slug });
    checked++;
    if (res.ok) liveCount++;
    if (checked % 100 === 0 || checked === queue.length) {
      console.log(`[discover] Verified ${checked}/${queue.length} (${liveCount} live)`);
    }
  });

  const nowIso = new Date().toISOString();
  const merged = mergeDiscoveredBoards(existingBoards, verifiedMap, nowIso);
  const activeBoards = merged.filter(b => (b.jobCount || 0) > 0);
  const totalJobs = activeBoards.reduce((sum, b) => sum + (b.jobCount || 0), 0);

  await mkdir(path.dirname(opts.out), { recursive: true });
  await writeFile(
    opts.out,
    JSON.stringify(
      {
        schemaVersion: 1,
        updatedAt: nowIso,
        totalBoards: merged.length,
        activeBoards: activeBoards.length,
        totalLiveJobs: totalJobs,
        boards: merged,
      },
      null,
      2,
    ) + '\n',
  );

  console.log(
    `[discover] Saved ${merged.length} verified boards (${activeBoards.length} actively hiring, ${totalJobs.toLocaleString()} live jobs) -> ${opts.out}`,
  );
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
