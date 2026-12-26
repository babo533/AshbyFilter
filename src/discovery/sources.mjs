import { CURATED_SEED_ENTRIES } from './seeds.mjs';
import {
  extractAshbySlugsFromText,
  generateSlugCandidates,
  normalizeBoardSlug,
  parseUserCandidateList,
} from './slugs.mjs';

const HN_ALGOLIA_BASE = 'https://hn.algolia.com/api/v1';
const YC_HIRING_URL = 'https://yc-oss.github.io/api/companies/hiring.json';
const DEFAULT_TIMEOUT_MS = 10_000;

async function fetchJsonWithTimeout(url, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
  const controller = new AbortController();
  let onExternalAbort = null;
  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason);
    } else {
      onExternalAbort = () => controller.abort(signal.reason);
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    if (controller.signal.aborted) {
      throw controller.signal.reason ?? new Error('Request aborted');
    }
    const response = await fetchImpl(url, {
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!response?.ok) {
      await response?.body?.cancel?.().catch(() => {});
      throw new Error(`HTTP ${response?.status ?? 'error'} from ${url}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
    if (signal && onExternalAbort) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function parseYcBatchRank(batch) {
  if (typeof batch !== 'string') return 0;
  const trimmed = batch.trim();
  const shortMatch = trimmed.match(/^([WSFX])(\d{2})$/i);
  if (shortMatch) {
    const seasonOrder = { w: 1, s: 2, f: 3, x: 4 };
    const year = Number(shortMatch[2]);
    const fullYear = year >= 80 ? 1900 + year : 2000 + year;
    return fullYear * 10 + (seasonOrder[shortMatch[1].toLowerCase()] ?? 0);
  }
  const longMatch = trimmed.match(/^(winter|spring|summer|fall)\s+(\d{4})$/i);
  if (longMatch) {
    const seasonOrder = { winter: 1, spring: 2, summer: 3, fall: 4 };
    const fullYear = Number(longMatch[2]);
    return fullYear * 10 + (seasonOrder[longMatch[1].toLowerCase()] ?? 0);
  }
  return 0;
}

export async function discoverFromHnAlgolia(options = {}) {
  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch;
  const maxPages = typeof options.maxPages === 'number' && options.maxPages > 0 ? Math.floor(options.maxPages) : 5;
  const hitsPerPage =
    typeof options.hitsPerPage === 'number' && options.hitsPerPage > 0
      ? Math.min(Math.floor(options.hitsPerPage), 100)
      : 100;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const includeRelevancePass = options.includeRelevancePass !== false;
  const onWarning = typeof options.onWarning === 'function' ? options.onWarning : null;

  const endpoints = includeRelevancePass ? ['search_by_date', 'search'] : ['search_by_date'];
  const bySlug = new Map();

  for (const endpoint of endpoints) {
    for (let page = 0; page < maxPages; page += 1) {
      const url = `${HN_ALGOLIA_BASE}/${endpoint}?query=jobs.ashbyhq.com&tags=comment&hitsPerPage=${hitsPerPage}&page=${page}`;
      let payload;
      try {
        payload = await fetchJsonWithTimeout(url, {
          fetchImpl,
          timeoutMs,
          signal: options.signal,
        });
      } catch (error) {
        onWarning?.(`HN Algolia (${endpoint} page ${page}) failed: ${error?.message ?? error}`);
        break;
      }

      const hits = Array.isArray(payload?.hits) ? payload.hits : [];
      if (hits.length === 0) break;

      for (const hit of hits) {
        const textSlugs = extractAshbySlugsFromText(hit?.comment_text ?? '');
        const urlSlugs = extractAshbySlugsFromText(hit?.story_url ?? hit?.url ?? '');
        for (const slug of [...textSlugs, ...urlSlugs]) {
          if (bySlug.has(slug)) continue;
          bySlug.set(slug, {
            slug,
            companyName: null,
            website: null,
            discoverySource: 'hn_algolia',
            sourceMeta: {
              hnObjectId: typeof hit?.objectID === 'string' ? hit.objectID : null,
              storyTitle: typeof hit?.story_title === 'string' ? hit.story_title : null,
              createdAt: typeof hit?.created_at === 'string' ? hit.created_at : null,
            },
          });
        }
      }

      const nbPages = typeof payload?.nbPages === 'number' ? payload.nbPages : maxPages;
      if (page + 1 >= nbPages) break;
    }
  }

  return [...bySlug.values()];
}

export async function discoverFromYcHiring(options = {}) {
  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch;
  const maxCompanies =
    typeof options.maxCompanies === 'number' && options.maxCompanies > 0 ? Math.floor(options.maxCompanies) : 250;
  const maxCandidatesPerCompany =
    typeof options.maxCandidatesPerCompany === 'number' && options.maxCandidatesPerCompany > 0
      ? Math.min(Math.floor(options.maxCandidatesPerCompany), 4)
      : 2;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0 ? options.timeoutMs : 12_000;
  const onWarning = typeof options.onWarning === 'function' ? options.onWarning : null;

  let payload;
  try {
    payload = await fetchJsonWithTimeout(YC_HIRING_URL, {
      fetchImpl,
      timeoutMs,
      signal: options.signal,
    });
  } catch (error) {
    onWarning?.(`YC OSS Hiring feed failed: ${error?.message ?? error}`);
    return [];
  }

  if (!Array.isArray(payload)) {
    onWarning?.('YC OSS Hiring feed returned non-array payload');
    return [];
  }

  // Prioritize active hiring early/growth-stage startups (smaller teams + recent batches)
  const activeHiring = payload.filter(
    company => company && company.isHiring === true && String(company.status ?? '').toLowerCase() === 'active',
  );

  activeHiring.sort((a, b) => {
    const aLean = typeof a.team_size === 'number' && a.team_size > 0 && a.team_size <= 250 ? 1 : 0;
    const bLean = typeof b.team_size === 'number' && b.team_size > 0 && b.team_size <= 250 ? 1 : 0;
    if (aLean !== bLean) return bLean - aLean;

    const batchDiff = parseYcBatchRank(b.batch) - parseYcBatchRank(a.batch);
    if (batchDiff !== 0) return batchDiff;

    const aSize = typeof a.team_size === 'number' && a.team_size > 0 ? a.team_size : 9999;
    const bSize = typeof b.team_size === 'number' && b.team_size > 0 ? b.team_size : 9999;
    if (aSize !== bSize) return aSize - bSize;

    return String(a.slug ?? a.name ?? '').localeCompare(String(b.slug ?? b.name ?? ''));
  });

  const selected = activeHiring.slice(0, maxCompanies);
  const bySlug = new Map();

  for (const company of selected) {
    const slugs = generateSlugCandidates(
      {
        slug: typeof company.slug === 'string' ? company.slug : undefined,
        website: typeof company.website === 'string' ? company.website : undefined,
        name: typeof company.name === 'string' ? company.name : undefined,
      },
      { maxCandidates: maxCandidatesPerCompany },
    );

    for (const slug of slugs) {
      if (bySlug.has(slug)) continue;
      bySlug.set(slug, {
        slug,
        companyName: typeof company.name === 'string' && company.name.trim() ? company.name.trim() : null,
        website: typeof company.website === 'string' && company.website.trim() ? company.website.trim() : null,
        discoverySource: 'yc_hiring',
        sourceMeta: {
          ycBatch: typeof company.batch === 'string' ? company.batch : null,
          stage: typeof company.stage === 'string' ? company.stage : null,
          teamSize: typeof company.team_size === 'number' ? company.team_size : null,
          oneLiner: typeof company.one_liner === 'string' ? company.one_liner.slice(0, 160) : null,
        },
      });
    }
  }

  return [...bySlug.values()];
}

export function discoverFromUserInputs(inputs) {
  const lines = Array.isArray(inputs)
    ? inputs.filter(item => typeof item === 'string').join('\n')
    : typeof inputs === 'string'
      ? inputs
      : '';
  const parsed = parseUserCandidateList(lines);
  return parsed.map(({ slug, sourceHint }) => ({
    slug,
    companyName: null,
    website: null,
    discoverySource: 'user_list',
    sourceMeta: { sourceHint },
  }));
}

export function discoverFromCuratedSeeds() {
  const candidates = [];
  const seen = new Set();
  for (const entry of CURATED_SEED_ENTRIES) {
    const slug = normalizeBoardSlug(entry.slug);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    candidates.push({
      slug,
      companyName: null,
      website: null,
      discoverySource: 'curated_seed',
      sourceMeta: { category: entry.category ?? null },
    });
  }
  return candidates;
}

export function mergeCandidates(lists) {
  const merged = new Map();
  const safeLists = Array.isArray(lists) ? lists : [];

  for (const list of safeLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const slug = normalizeBoardSlug(item?.slug);
      if (!slug) continue;

      const existing = merged.get(slug);
      if (!existing) {
        merged.set(slug, {
          slug,
          companyName: typeof item.companyName === 'string' && item.companyName.trim() ? item.companyName.trim() : null,
          website: typeof item.website === 'string' && item.website.trim() ? item.website.trim() : null,
          discoverySources: item.discoverySource ? [item.discoverySource] : [],
          sourceMeta: item.sourceMeta && typeof item.sourceMeta === 'object' ? { ...item.sourceMeta } : {},
        });
      } else {
        if (!existing.companyName && typeof item.companyName === 'string' && item.companyName.trim()) {
          existing.companyName = item.companyName.trim();
        }
        if (!existing.website && typeof item.website === 'string' && item.website.trim()) {
          existing.website = item.website.trim();
        }
        if (item.discoverySource && !existing.discoverySources.includes(item.discoverySource)) {
          existing.discoverySources.push(item.discoverySource);
        }
        if (item.sourceMeta && typeof item.sourceMeta === 'object') {
          existing.sourceMeta = { ...item.sourceMeta, ...existing.sourceMeta };
        }
      }
    }
  }

  return [...merged.values()];
}
