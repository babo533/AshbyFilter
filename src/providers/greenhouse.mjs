const allowedHosts = new Set(['boards.greenhouse.io', 'job-boards.greenhouse.io']);
const defaultHost = 'boards.greenhouse.io';
const boardSegment = '[a-z0-9][a-z0-9._-]{0,99}';
const jobSegment = '[1-9]\\d{0,15}';
const boardRoute = new RegExp('^/(' + boardSegment + ')/?$', 'i');
const jobRoute = new RegExp('^/(' + boardSegment + ')/jobs/(' + jobSegment + ')/?$', 'i');
const positiveNumericId = new RegExp('^' + jobSegment + '$');
const remoteLocationRe = /\b(?:remote|distributed|anywhere)\b/i;
const hybridLocationRe = /\bhybrid\b/i;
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

  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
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

export function routeFromUrl(value) {
  const url = parseAllowedUrl(value);
  if (!url) return null;
  const boardMatch = url.pathname.match(boardRoute);
  if (boardMatch) {
    return { kind: 'board', board: boardMatch[1], jobId: null };
  }
  const jobMatch = url.pathname.match(jobRoute);
  if (jobMatch) {
    return { kind: 'job', board: jobMatch[1], jobId: jobMatch[2] };
  }
  return null;
}

export function boardFromUrl(value) {
  const route = routeFromUrl(value);
  return route?.kind === 'board' ? route.board : null;
}

export function apiUrl(board) {
  validateBoardSlug(board);
  return 'https://boards-api.greenhouse.io/v1/boards/' + encodeURIComponent(board) + '/jobs?content=true';
}

function extractEmploymentType(metadata) {
  if (!Array.isArray(metadata)) return '';
  for (const item of metadata) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.name === 'string' && /employment\s*type/i.test(item.name)) {
      if (typeof item.value === 'string') return cleanMeta(item.value, 32);
    }
  }
  return '';
}

export function listedJobs(payload, board) {
  validateBoardSlug(board);
  if (!Array.isArray(payload?.jobs)) throw new Error('Unexpected Greenhouse response');

  const encodedBoard = encodeURIComponent(board);
  const jobs = new Map();

  for (const job of payload.jobs) {
    if (!job || typeof job !== 'object') continue;
    const rawId =
      typeof job.id === 'number' && Number.isSafeInteger(job.id) && job.id > 0
        ? String(job.id)
        : typeof job.id === 'string'
          ? job.id.trim()
          : '';
    if (!positiveNumericId.test(rawId)) continue;

    const primaryLoc = cleanMeta(job.location?.name, 90);
    const primaryLower = primaryLoc.toLowerCase();
    const seenLocs = new Set(primaryLower ? [primaryLower] : []);
    const secondaryLocations = [];
    if (Array.isArray(job.offices)) {
      for (const office of job.offices) {
        const name = cleanMeta(typeof office === 'string' ? office : office?.name, 60);
        if (!name) continue;
        const key = name.toLowerCase();
        if (seenLocs.has(key)) continue;
        seenLocs.add(key);
        secondaryLocations.push(name);
        if (secondaryLocations.length >= 6) break;
      }
    }

    const allLocations = [primaryLoc, ...secondaryLocations].filter(Boolean);
    const isRemote = allLocations.some(loc => remoteLocationRe.test(loc));
    let workplaceType = '';
    if (allLocations.some(loc => hybridLocationRe.test(loc))) {
      workplaceType = 'Hybrid';
    } else if (isRemote) {
      workplaceType = 'Remote';
    }

    const parsedAbsolute = parseAllowedUrl(job.absolute_url);
    const canonicalHost = parsedAbsolute ? parsedAbsolute.hostname.toLowerCase() : defaultHost;
    const jobUrl = `https://${canonicalHost}/${encodedBoard}/jobs/${rawId}`;

    const department = Array.isArray(job.departments)
      ? cleanMeta(job.departments[0]?.name, 64)
      : '';

    jobs.set(rawId, {
      id: rawId,
      title: cleanMeta(job.title, 140),
      location: primaryLoc,
      secondaryLocations,
      isRemote,
      workplaceType,
      department,
      employmentType: extractEmploymentType(job.metadata),
      jobUrl,
      description: htmlToPlainText(job.content),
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
  if (!response.ok || !response.body) throw new Error('Greenhouse feed unavailable');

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
      throw new Error('Greenhouse feed is too large');
    }
    chunks.push(decoder.decode(value, { stream: true }));
  }
  chunks.push(decoder.decode());
  return listedJobs(JSON.parse(chunks.join('')), board);
}

export const greenhouseProvider = Object.freeze({
  id: 'greenhouse',
  label: 'Greenhouse',
  hosts: Object.freeze(['boards.greenhouse.io', 'job-boards.greenhouse.io']),
  boardUrlPattern: /^https:\/\/(?:job-)?boards\.greenhouse\.io\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i,
  boardFromUrl,
  routeFromUrl,
  apiUrl,
  listedJobs,
  fetchListedJobs,
});
