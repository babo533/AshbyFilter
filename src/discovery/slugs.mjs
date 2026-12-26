export const BOARD_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{0,99}$/i;

const RESERVED_SLUGS = new Set([
  'api',
  'assets',
  'careers',
  'embed',
  'favicon.ico',
  'jobs',
  'posting-api',
  'robots.txt',
  'sitemap.xml',
  'static',
]);

const LEGAL_SUFFIXES = new Set([
  'co',
  'company',
  'corp',
  'corporation',
  'hq',
  'inc',
  'incorporated',
  'llc',
  'llp',
  'ltd',
  'limited',
  'plc',
  'technologies',
  'technology',
]);

const COMMON_TLDS = new Set([
  'ai',
  'app',
  'co',
  'com',
  'dev',
  'gg',
  'io',
  'net',
  'org',
  'so',
  'tech',
  'xyz',
]);

const ASHBY_URL_PATTERN = /(?:https?:\/\/)?jobs\.ashbyhq\.com\/([a-z0-9][a-z0-9._-]{0,99})(?=[/?#"'\s<),;]|$)/gi;
const CSV_HEADER_TOKENS = new Set(['slug', 'board', 'company', 'company_name', 'name', 'url', 'website', 'ashby_url']);

export function decodeHtmlEntities(text) {
  return String(text ?? '')
    .replace(/&#x2f;|&#47;/gi, '/')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

export function isValidBoardSlug(slug) {
  if (typeof slug !== 'string') return false;
  const trimmed = slug.trim();
  if (!BOARD_SLUG_REGEX.test(trimmed)) return false;
  return !RESERVED_SLUGS.has(trimmed.toLowerCase());
}

export function normalizeBoardSlug(slug) {
  if (typeof slug !== 'string') return null;
  const trimmed = slug.trim();
  if (!isValidBoardSlug(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function extractAshbySlugsFromText(text) {
  if (typeof text !== 'string' || !text) return [];
  const decoded = decodeHtmlEntities(text);
  const seen = new Set();
  const slugs = [];
  for (const match of decoded.matchAll(ASHBY_URL_PATTERN)) {
    const cleaned = match[1].replace(/\.+$/, '');
    const normalized = normalizeBoardSlug(cleaned);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    slugs.push(normalized);
  }
  return slugs;
}

function extractDomainCandidates(website) {
  if (typeof website !== 'string' || !website.trim()) return [];
  const raw = website.trim();
  let hostname = '';
  try {
    const url = /^https?:\/\//i.test(raw) ? new URL(raw) : new URL(`https://${raw}`);
    hostname = url.hostname.toLowerCase();
  } catch {
    return [];
  }
  hostname = hostname.replace(/^www\./, '');
  if (!hostname || hostname.includes('ashbyhq.com')) return [];

  const parts = hostname.split('.').filter(Boolean);
  if (parts.length < 2) return [];
  const tld = parts[parts.length - 1];
  const sld = parts.length >= 3 && parts[parts.length - 2] === 'co'
    ? parts[parts.length - 3]
    : parts[parts.length - 2];
  if (!sld) return [];

  const results = [sld];
  if ((tld === 'ai' || tld === 'io') && !sld.endsWith(tld)) {
    results.push(`${sld}${tld}`, `${sld}-${tld}`);
  } else if (!COMMON_TLDS.has(tld) && parts.length === 2) {
    results.push(`${sld}${tld}`);
  }
  return results;
}

function tokenizeCompanyName(name) {
  if (typeof name !== 'string' || !name.trim()) return [];
  const cleaned = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter(Boolean);
}

export function generateSlugCandidates(input = {}, options = {}) {
  const maxCandidates =
    typeof options?.maxCandidates === 'number' && options.maxCandidates > 0
      ? Math.min(Math.floor(options.maxCandidates), 8)
      : 4;

  const seen = new Set();
  const candidates = [];
  const pushCandidate = raw => {
    if (candidates.length >= maxCandidates) return;
    const normalized = normalizeBoardSlug(raw);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    candidates.push(normalized);
  };

  // 1. Direct Ashby URL has highest priority
  if (typeof input?.url === 'string' && input.url.trim()) {
    for (const slug of extractAshbySlugsFromText(input.url)) {
      pushCandidate(slug);
    }
  }

  // 2. Explicit slug (e.g. YC slug) and compact variant
  if (typeof input?.slug === 'string' && input.slug.trim()) {
    pushCandidate(input.slug);
    const compact = input.slug.trim().toLowerCase().replace(/[-_.]+/g, '');
    if (compact !== input.slug.trim().toLowerCase()) {
      pushCandidate(compact);
    }
  }

  // 3. Website hostname SLD
  if (typeof input?.website === 'string' && input.website.trim()) {
    for (const domainCandidate of extractDomainCandidates(input.website)) {
      pushCandidate(domainCandidate);
    }
  }

  // 4. Company name variants (kebab, compact, dot-separated, with legal suffixes stripped)
  const rawTokens = tokenizeCompanyName(input?.name);
  if (rawTokens.length > 0) {
    const stripped = rawTokens.slice();
    while (stripped.length > 1 && LEGAL_SUFFIXES.has(stripped[stripped.length - 1])) {
      stripped.pop();
    }
    pushCandidate(stripped.join('-'));
    if (stripped.length > 1) {
      pushCandidate(stripped.join(''));
      pushCandidate(stripped.join('.'));
    }
    if (stripped.length > 1 && stripped[stripped.length - 1] === 'labs') {
      const withoutLabs = stripped.slice(0, -1);
      pushCandidate(withoutLabs.join('-'));
      pushCandidate(withoutLabs.join(''));
    }
  }

  return candidates;
}

export function parseUserCandidateList(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return [];
  const seen = new Set();
  const results = [];

  const addSlug = (slug, sourceHint) => {
    const normalized = normalizeBoardSlug(slug);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    results.push({ slug: normalized, sourceHint });
  };

  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // Extract any direct Ashby URLs on the line first
    const directSlugs = extractAshbySlugsFromText(line);
    if (directSlugs.length > 0) {
      for (const slug of directSlugs) {
        addSlug(slug, line);
      }
      continue;
    }

    // Handle CSV/TSV/semicolon-separated entries
    const cells = line
      .split(/[,;\t]+/)
      .map(cell => cell.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);

    if (cells.length === 0) continue;
    if (cells.every(cell => CSV_HEADER_TOKENS.has(cell.toLowerCase()))) continue;

    for (const cell of cells) {
      const cellKey = cell.toLowerCase().replace(/\.+$/, '');
      if (CSV_HEADER_TOKENS.has(cellKey) || LEGAL_SUFFIXES.has(cellKey)) continue;
      if (/^https?:\/\//i.test(cell) || /\.[a-z]{2,6}(?:\/|$)/i.test(cell)) {
        for (const candidate of generateSlugCandidates({ website: cell, url: cell }, { maxCandidates: 2 })) {
          addSlug(candidate, cell);
        }
      } else if (BOARD_SLUG_REGEX.test(cell) && !/\s/.test(cell)) {
        addSlug(cell, cell);
      } else {
        for (const candidate of generateSlugCandidates({ name: cell }, { maxCandidates: 2 })) {
          addSlug(candidate, cell);
        }
      }
    }
  }

  return results;
}
