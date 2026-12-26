export const JOB_RECORD_SCHEMA_VERSION = 1;

const boardOrigin = 'https://jobs.ashbyhq.com';
const boardSegment = '[a-z0-9][a-z0-9._-]{0,99}';
const jobSegment = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const boardSlugPattern = new RegExp('^' + boardSegment + '$', 'i');
const boardRoute = new RegExp('^/(' + boardSegment + ')/?$', 'i');
const jobRoute = new RegExp('^/(' + boardSegment + ')/(' + jobSegment + ')/?$', 'i');
const applyRoute = new RegExp('^/(' + boardSegment + ')/(' + jobSegment + ')(?:/application)?/?$', 'i');
const isoDatePattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;
const maximumResponseBytes = 32 * 1024 * 1024;
const defaultTimeoutMs = 12_000;

function urlAtBoardOrigin(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.origin === boardOrigin && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeSecondaryLocations(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const locations = [];
  for (const item of raw) {
    const label = cleanText(typeof item === 'string' ? item : item?.location);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    locations.push(label);
  }
  return locations;
}

function normalizeWorkplaceType(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (key === 'remote') return 'Remote';
  if (key === 'hybrid') return 'Hybrid';
  if (key === 'onsite' || key === 'inperson') return 'OnSite';
  return null;
}

function normalizeEmploymentType(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (key === 'fulltime') return 'FullTime';
  if (key === 'parttime') return 'PartTime';
  if (key === 'intern' || key === 'internship') return 'Intern';
  if (key === 'contract' || key === 'contractor') return 'Contract';
  if (key === 'temporary' || key === 'temp') return 'Temporary';
  return null;
}

function normalizePublishedAt(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || !isoDatePattern.test(trimmed)) return null;
  return Number.isFinite(Date.parse(trimmed)) ? trimmed : null;
}

function normalizeApplyUrl(value, boardSeg, jobIdSeg, canonicalJobUrl) {
  const url = urlAtBoardOrigin(value);
  if (url) {
    const match = url.pathname.match(applyRoute);
    if (
      match &&
      match[1].toLowerCase() === boardSeg.toLowerCase() &&
      match[2].toLowerCase() === jobIdSeg.toLowerCase()
    ) {
      return url.origin + url.pathname.replace(/\/$/, '');
    }
  }
  return `${canonicalJobUrl}/application`;
}

export function normalizeBoardSlug(value) {
  if (typeof value !== 'string' || !boardSlugPattern.test(value)) return null;
  return value.toLowerCase();
}

export function boardFromUrl(value) {
  const url = urlAtBoardOrigin(value);
  return url?.pathname.match(boardRoute)?.[1] ?? null;
}

export function listedJobs(payload, board) {
  if (!Array.isArray(payload?.jobs)) throw new Error('Unexpected Ashby response');
  const canonicalBoard = normalizeBoardSlug(board);
  if (!canonicalBoard) throw new Error('Invalid board');

  const jobs = new Map();
  for (const job of payload.jobs) {
    if (job?.isListed !== true) continue;
    const url = urlAtBoardOrigin(job.jobUrl);
    const path = url?.pathname.match(jobRoute);
    if (!path || path[1].toLowerCase() !== canonicalBoard) continue;
    const id = path[2].toLowerCase();
    const canonicalJobUrl = url.origin + url.pathname.replace(/\/$/, '');
    jobs.set(id, {
      schemaVersion: JOB_RECORD_SCHEMA_VERSION,
      id,
      provider: 'ashby',
      board: canonicalBoard,
      title: cleanText(job.title),
      location: cleanText(job.location),
      secondaryLocations: normalizeSecondaryLocations(job.secondaryLocations),
      isRemote: typeof job.isRemote === 'boolean' ? job.isRemote : null,
      workplaceType: normalizeWorkplaceType(job.workplaceType),
      department: cleanText(job.department),
      team: cleanText(job.team),
      employmentType: normalizeEmploymentType(job.employmentType),
      publishedAt: normalizePublishedAt(job.publishedAt),
      jobUrl: canonicalJobUrl,
      applyUrl: normalizeApplyUrl(job.applyUrl, path[1], path[2], canonicalJobUrl),
      description: typeof job.descriptionPlain === 'string' ? job.descriptionPlain : '',
    });
  }
  return [...jobs.values()];
}

export async function fetchListedJobs(board, options = {}) {
  const canonicalBoard = normalizeBoardSlug(board);
  if (!canonicalBoard) throw new Error('Invalid board');

  const fetchImpl = typeof options?.fetchImpl === 'function' ? options.fetchImpl : fetch;
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : defaultTimeoutMs;
  const byteCap =
    typeof options?.maxResponseBytes === 'number' &&
    Number.isFinite(options.maxResponseBytes) &&
    options.maxResponseBytes > 0
      ? options.maxResponseBytes
      : maximumResponseBytes;

  const controller = new AbortController();
  const externalSignal = options?.signal;
  let onExternalAbort = null;
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      onExternalAbort = () => controller.abort(externalSignal.reason);
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new Error('Ashby feed request timed out'));
  }, timeoutMs);

  try {
    if (controller.signal.aborted) {
      throw controller.signal.reason ?? new Error('Ashby feed request aborted');
    }

    const response = await fetchImpl(
      'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(board),
      { credentials: 'omit', redirect: 'error', signal: controller.signal },
    );
    if (!response?.ok || !response.body) {
      await response?.body?.cancel?.().catch(() => {});
      throw new Error('Ashby feed unavailable');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks = [];
    let size = 0;

    const onReaderAbort = () => {
      reader.cancel(controller.signal.reason).catch(() => {});
    };
    controller.signal.addEventListener('abort', onReaderAbort, { once: true });

    try {
      while (true) {
        if (controller.signal.aborted) {
          throw controller.signal.reason ?? new Error('Ashby feed request aborted');
        }
        const { done, value } = await reader.read();
        if (controller.signal.aborted) {
          throw controller.signal.reason ?? new Error('Ashby feed request aborted');
        }
        if (done) break;
        size += value.byteLength;
        if (size > byteCap) {
          await reader.cancel();
          throw new Error('Ashby feed is too large');
        }
        chunks.push(decoder.decode(value, { stream: true }));
      }
    } finally {
      controller.signal.removeEventListener('abort', onReaderAbort);
    }
    chunks.push(decoder.decode());

    let payload;
    try {
      payload = JSON.parse(chunks.join(''));
    } catch {
      throw new Error('Unexpected Ashby response');
    }
    return listedJobs(payload, board);
  } finally {
    clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
