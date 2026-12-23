const boardOrigin = 'https://jobs.ashbyhq.com';
const boardSegment = '[a-z0-9][a-z0-9._-]{0,99}';
const jobSegment = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const boardRoute = new RegExp('^/(' + boardSegment + ')/?$', 'i');
const jobRoute = new RegExp('^/(' + boardSegment + ')/(' + jobSegment + ')(?:/application)?/?$', 'i');
const exactJobLinkRoute = new RegExp('^/(' + boardSegment + ')/(' + jobSegment + ')/?$', 'i');
const maximumResponseBytes = 32 * 1024 * 1024;

function urlAtBoardOrigin(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.origin === boardOrigin && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function routeFromUrl(value) {
  const url = urlAtBoardOrigin(value);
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

function cleanMeta(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function listedJobs(payload, board) {
  if (!Array.isArray(payload?.jobs)) throw new Error('Unexpected Ashby response');
  const jobs = new Map();
  for (const job of payload.jobs) {
    if (job?.isListed !== true) continue;
    const url = urlAtBoardOrigin(job.jobUrl);
    const path = url?.pathname.match(exactJobLinkRoute);
    if (path?.[1].toLowerCase() !== board.toLowerCase()) continue;
    const id = path[2].toLowerCase();
    const canonicalUrl = boardOrigin + '/' + path[1] + '/' + id;
    const locationParts = [];
    const primaryLoc = cleanMeta(job.location, 80);
    if (primaryLoc) locationParts.push(primaryLoc);
    const secondaryLocations = Array.isArray(job.secondaryLocations)
      ? job.secondaryLocations
          .map(s => cleanMeta(typeof s === 'string' ? s : s?.location, 60))
          .filter(Boolean)
          .slice(0, 6)
      : [];
    const workplaceType = cleanMeta(job.workplaceType, 24);
    const isRemote = Boolean(
      job.isRemote === true ||
        /remote/i.test(primaryLoc) ||
        /^remote$/i.test(workplaceType) ||
        secondaryLocations.some(loc => /remote/i.test(loc)),
    );
    if (isRemote && !/remote/i.test(primaryLoc)) {
      locationParts.push('Remote');
    }
    const department = cleanMeta(job.department || job.team, 64);
    const employmentType = cleanMeta(job.employmentType, 32);
    jobs.set(id, {
      id,
      title: cleanMeta(job.title, 140),
      location: locationParts.join(' · ').slice(0, 90),
      secondaryLocations,
      isRemote,
      workplaceType,
      department,
      employmentType,
      jobUrl: canonicalUrl,
      description: typeof job.descriptionPlain === 'string' ? job.descriptionPlain : '',
    });
  }
  return [...jobs.values()];
}

export function apiUrl(board) {
  if (typeof board !== 'string' || !boardRoute.test('/' + board) || board.includes('/')) {
    throw new Error('Invalid board');
  }
  return 'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(board);
}

export async function fetchListedJobs(board) {
  const endpoint = apiUrl(board);
  const response = await fetch(endpoint, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok || !response.body) throw new Error('Ashby feed unavailable');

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
      throw new Error('Ashby feed is too large');
    }
    chunks.push(decoder.decode(value, { stream: true }));
  }
  chunks.push(decoder.decode());
  return listedJobs(JSON.parse(chunks.join('')), board);
}

export const ashbyProvider = Object.freeze({
  id: 'ashby',
  label: 'Ashby',
  hosts: Object.freeze(['jobs.ashbyhq.com']),
  boardUrlPattern: /^https:\/\/jobs\.ashbyhq\.com\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i,
  boardFromUrl,
  routeFromUrl,
  apiUrl,
  listedJobs,
  fetchListedJobs,
});
