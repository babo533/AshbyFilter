const allowedHosts = new Set(['jobs.lever.co', 'jobs.eu.lever.co']);
const defaultHost = 'jobs.lever.co';
const boardSegment = '[a-z0-9][a-z0-9._-]{0,99}';
const jobSegment = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const boardRoute = new RegExp('^/(' + boardSegment + ')/?$', 'i');
const jobRoute = new RegExp('^/(' + boardSegment + ')/(' + jobSegment + ')(?:/apply)?/?$', 'i');
const uuidPattern = new RegExp('^' + jobSegment + '$', 'i');
const remoteLocationRe = /\b(?:remote|distributed|anywhere)\b/i;
const maximumResponseBytes = 32 * 1024 * 1024;

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  bull: '•',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

function decodeEntitiesOnce(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, token) => {
    const lower = token.toLowerCase();
    if (Object.hasOwn(NAMED_ENTITIES, lower)) {
      return NAMED_ENTITIES[lower];
    }
    if (lower.startsWith('#x')) {
      const cp = Number.parseInt(lower.slice(2), 16);
      if (Number.isInteger(cp) && cp >= 0x09 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)) {
        return String.fromCodePoint(cp);
      }
      return match;
    }
    if (lower.startsWith('#')) {
      const cp = Number.parseInt(lower.slice(1), 10);
      if (Number.isInteger(cp) && cp >= 0x09 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)) {
        return String.fromCodePoint(cp);
      }
      return match;
    }
    return match;
  });
}

function normalizePlainText(value) {
  if (typeof value !== 'string' || !value) return '';
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function htmlToPlainText(value) {
  if (typeof value !== 'string' || !value) return '';
  let text = decodeEntitiesOnce(value);
  if (/&(?:#x?[0-9a-f]+|[a-z]+);/i.test(text)) {
    text = decodeEntitiesOnce(text);
  }
  text = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|ul|ol|h[1-6]|tr|section|article|blockquote|header|footer|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z!][^>]*>/gi, ' ');

  return normalizePlainText(text);
}

function parseAllowedUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password || url.port !== '') return null;
    return allowedHosts.has(url.hostname.toLowerCase()) ? url : null;
  } catch {
    return null;
  }
}

function cleanMeta(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function validateBoardSlug(board) {
  if (typeof board !== 'string' || !boardRoute.test('/' + board) || board.includes('/')) {
    throw new Error('Invalid board');
  }
  return board;
}

function normalizeWorkplaceType(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (lower === 'remote') return 'Remote';
  if (lower === 'hybrid') return 'Hybrid';
  if (lower === 'onsite' || lower === 'on-site' || lower === 'on site') return 'OnSite';
  if (lower === 'unspecified') return '';
  return cleaned.slice(0, 24);
}

function buildDescription(job) {
  const sections = [];

  const intro =
    typeof job.descriptionPlain === 'string' && job.descriptionPlain.trim()
      ? normalizePlainText(job.descriptionPlain)
      : htmlToPlainText(job.description);
  if (intro) sections.push(intro);

  if (Array.isArray(job.lists)) {
    for (const item of job.lists) {
      if (!item || typeof item !== 'object') continue;
      const heading = cleanMeta(item.text, 120);
      const body = htmlToPlainText(item.content);
      const block = [heading, body].filter(Boolean).join('\n');
      if (block) sections.push(block);
    }
  }

  const additional =
    typeof job.additionalPlain === 'string' && job.additionalPlain.trim()
      ? normalizePlainText(job.additionalPlain)
      : htmlToPlainText(job.additional);
  if (additional) sections.push(additional);

  return sections.join('\n\n');
}

export function routeFromUrl(value) {
  const url = parseAllowedUrl(value);
  if (!url) return null;
  const boardMatch = url.pathname.match(boardRoute);
  if (boardMatch) {
    return { kind: 'board', board: boardMatch[1], jobId: null };
  }
  const jobMatch = url.pathname.match(jobRoute);
  if (jobMatch) {
    return { kind: 'job', board: jobMatch[1], jobId: jobMatch[2].toLowerCase() };
  }
  return null;
}

export function boardFromUrl(value) {
  const route = routeFromUrl(value);
  return route?.kind === 'board' ? route.board : null;
}

export function apiUrl(board) {
  validateBoardSlug(board);
  return 'https://api.lever.co/v0/postings/' + encodeURIComponent(board) + '?mode=json';
}

export function listedJobs(payload, board) {
  validateBoardSlug(board);
  if (!Array.isArray(payload)) throw new Error('Unexpected Lever response');

  const encodedBoard = encodeURIComponent(board);
  const jobs = new Map();

  for (const job of payload) {
    if (!job || typeof job !== 'object') continue;
    const rawId = typeof job.id === 'string' ? job.id.trim() : '';
    if (!uuidPattern.test(rawId)) continue;
    const id = rawId.toLowerCase();

    const categories = job.categories && typeof job.categories === 'object' ? job.categories : {};
    const primaryLoc = cleanMeta(categories.location, 90);
    const primaryLower = primaryLoc.toLowerCase();
    const seenLocs = new Set(primaryLower ? [primaryLower] : []);
    const secondaryLocations = [];
    if (Array.isArray(categories.allLocations)) {
      for (const loc of categories.allLocations) {
        const cleaned = cleanMeta(loc, 60);
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (seenLocs.has(key)) continue;
        seenLocs.add(key);
        secondaryLocations.push(cleaned);
        if (secondaryLocations.length >= 6) break;
      }
    }

    const workplaceType = normalizeWorkplaceType(job.workplaceType);
    const isRemote = Boolean(
      workplaceType === 'Remote' ||
        remoteLocationRe.test(primaryLoc) ||
        secondaryLocations.some(loc => remoteLocationRe.test(loc)),
    );

    const parsedHosted = parseAllowedUrl(job.hostedUrl);
    const canonicalHost = parsedHosted ? parsedHosted.hostname.toLowerCase() : defaultHost;
    const jobUrl = `https://${canonicalHost}/${encodedBoard}/${encodeURIComponent(id)}`;

    jobs.set(id, {
      id,
      title: cleanMeta(job.text, 140),
      location: primaryLoc,
      secondaryLocations,
      isRemote,
      workplaceType,
      department: cleanMeta(categories.department || categories.team, 64),
      employmentType: cleanMeta(categories.commitment, 32),
      jobUrl,
      description: buildDescription(job),
    });
  }

  return [...jobs.values()];
}

export async function fetchListedJobs(board) {
  const endpoint = apiUrl(board);
  const response = await fetch(endpoint, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok || !response.body) throw new Error('Lever feed unavailable');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximumResponseBytes) {
      await reader.cancel();
      throw new Error('Lever feed is too large');
    }
    chunks.push(decoder.decode(value, { stream: true }));
  }
  chunks.push(decoder.decode());
  return listedJobs(JSON.parse(chunks.join('')), board);
}

export const leverProvider = Object.freeze({
  id: 'lever',
  label: 'Lever',
  hosts: Object.freeze(['jobs.lever.co', 'jobs.eu.lever.co']),
  boardUrlPattern: /^https:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i,
  boardFromUrl,
  routeFromUrl,
  apiUrl,
  listedJobs,
  fetchListedJobs,
});
