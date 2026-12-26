import { listedJobs, normalizeBoardSlug } from '../providers/ashby.mjs';
import { evaluateJobFilters } from '../core/filters.mjs';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 8_000;
const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_CONCURRENCY = 10;

function sleep(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return Promise.resolve();
  return new Promise(resolve => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue, baseBackoffMs, maxBackoffMs) {
  if (typeof headerValue !== 'string' || !headerValue.trim()) return null;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(maxBackoffMs, Math.max(baseBackoffMs, Math.round(seconds * 1000)));
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp)) {
    const delta = Math.max(0, timestamp - Date.now());
    return Math.min(maxBackoffMs, Math.max(baseBackoffMs, delta));
  }
  return null;
}

function topCounts(map, limit = 5) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

async function readJsonWithCap(response, byteCap, signal) {
  if (!response?.body) throw new Error('Ashby feed unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let size = 0;

  const onAbort = () => {
    reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) {
        throw signal.reason ?? new Error('Ashby feed request aborted');
      }
      const { done, value } = await reader.read();
      if (signal?.aborted) {
        throw signal.reason ?? new Error('Ashby feed request aborted');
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
    signal?.removeEventListener('abort', onAbort);
  }
  chunks.push(decoder.decode());

  try {
    return JSON.parse(chunks.join(''));
  } catch {
    throw new Error('Unexpected Ashby response');
  }
}

function summarizeJobs(jobs) {
  let entryLevelJobCount = 0;
  let internJobCount = 0;
  let remoteCount = 0;
  const departments = new Map();
  const locations = new Map();
  const roleFamilyCounts = {};
  const sampleEntryLevelTitles = [];

  for (const job of jobs) {
    const evaluation = evaluateJobFilters(job);
    if (evaluation.seniority.isEntryLevelFriendly) {
      entryLevelJobCount += 1;
      if (sampleEntryLevelTitles.length < 5 && job.title) {
        sampleEntryLevelTitles.push(job.title);
      }
    }
    if (evaluation.seniority.isIntern) {
      internJobCount += 1;
    }
    if (evaluation.workMode.mode === 'remote') {
      remoteCount += 1;
    }
    if (job.department) {
      departments.set(job.department, (departments.get(job.department) ?? 0) + 1);
    }
    if (job.location) {
      locations.set(job.location, (locations.get(job.location) ?? 0) + 1);
    }
    const family = evaluation.roleFamily.family;
    roleFamilyCounts[family] = (roleFamilyCounts[family] ?? 0) + 1;
  }

  return {
    jobCount: jobs.length,
    entryLevelJobCount,
    internJobCount,
    remoteCount,
    topDepartments: topCounts(departments, 5),
    topLocations: topCounts(locations, 5),
    roleFamilyCounts,
    sampleEntryLevelTitles,
  };
}

function baseRecord(slug, meta = {}) {
  return {
    slug,
    companyName: meta.companyName ?? null,
    website: meta.website ?? null,
    discoverySources: Array.isArray(meta.discoverySources) ? [...meta.discoverySources] : [],
    sourceMeta: meta.sourceMeta && typeof meta.sourceMeta === 'object' ? { ...meta.sourceMeta } : {},
    status: 'error',
    httpStatus: null,
    jobCount: 0,
    entryLevelJobCount: 0,
    internJobCount: 0,
    remoteCount: 0,
    topDepartments: [],
    topLocations: [],
    roleFamilyCounts: {},
    sampleEntryLevelTitles: [],
    lastCheckedAt: new Date().toISOString(),
    errorMessage: null,
  };
}

export async function validateBoard(slugOrCandidate, options = {}) {
  const isCandidateObj = slugOrCandidate && typeof slugOrCandidate === 'object';
  const rawSlug = isCandidateObj ? slugOrCandidate.slug : slugOrCandidate;
  const slug = normalizeBoardSlug(rawSlug);
  if (!slug) {
    throw new Error('Invalid board');
  }

  const candidateMeta = isCandidateObj
    ? {
        companyName: slugOrCandidate.companyName ?? null,
        website: slugOrCandidate.website ?? null,
        discoverySources: slugOrCandidate.discoverySources ?? (slugOrCandidate.discoverySource ? [slugOrCandidate.discoverySource] : []),
        sourceMeta: slugOrCandidate.sourceMeta ?? {},
      }
    : {};

  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const maxRetries =
    typeof options.maxRetries === 'number' && Number.isFinite(options.maxRetries) && options.maxRetries >= 0
      ? Math.floor(options.maxRetries)
      : DEFAULT_MAX_RETRIES;
  const baseBackoffMs =
    typeof options.baseBackoffMs === 'number' && Number.isFinite(options.baseBackoffMs) && options.baseBackoffMs >= 0
      ? options.baseBackoffMs
      : DEFAULT_BASE_BACKOFF_MS;
  const maxBackoffMs =
    typeof options.maxBackoffMs === 'number' && Number.isFinite(options.maxBackoffMs) && options.maxBackoffMs >= baseBackoffMs
      ? options.maxBackoffMs
      : Math.max(baseBackoffMs, DEFAULT_MAX_BACKOFF_MS);
  const maxResponseBytes =
    typeof options.maxResponseBytes === 'number' && Number.isFinite(options.maxResponseBytes) && options.maxResponseBytes > 0
      ? options.maxResponseBytes
      : DEFAULT_MAX_RESPONSE_BYTES;
  const includeJobs = options.includeJobs === true;
  const sleepImpl = typeof options.sleepImpl === 'function' ? options.sleepImpl : sleep;

  const url = 'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(slug);
  let lastHttpStatus = null;
  let lastErrorMessage = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const externalSignal = options.signal;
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

      const response = await fetchImpl(url, {
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      });

      lastHttpStatus = typeof response?.status === 'number' ? response.status : null;

      if (lastHttpStatus === 404) {
        await response?.body?.cancel?.().catch(() => {});
        const record = {
          ...baseRecord(slug, candidateMeta),
          status: 'not_found',
          httpStatus: 404,
          lastCheckedAt: new Date().toISOString(),
        };
        return includeJobs ? { record, jobs: [] } : { record };
      }

      if (lastHttpStatus === 429 || (lastHttpStatus !== null && lastHttpStatus >= 500 && lastHttpStatus < 600)) {
        const retryHeader = response?.headers?.get?.('retry-after') ?? null;
        await response?.body?.cancel?.().catch(() => {});
        lastErrorMessage = `HTTP ${lastHttpStatus}`;

        if (attempt < maxRetries) {
          const retryAfterMs = parseRetryAfterMs(retryHeader, baseBackoffMs, maxBackoffMs);
          const expDelay = Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt);
          const delayMs = retryAfterMs ?? expDelay;
          clearTimeout(timer);
          if (externalSignal && onExternalAbort) {
            externalSignal.removeEventListener('abort', onExternalAbort);
          }
          await sleepImpl(delayMs);
          continue;
        }

        const record = {
          ...baseRecord(slug, candidateMeta),
          status: lastHttpStatus === 429 ? 'rate_limited' : 'error',
          httpStatus: lastHttpStatus,
          errorMessage: lastErrorMessage,
          lastCheckedAt: new Date().toISOString(),
        };
        return includeJobs ? { record, jobs: [] } : { record };
      }

      if (!response?.ok) {
        await response?.body?.cancel?.().catch(() => {});
        const record = {
          ...baseRecord(slug, candidateMeta),
          status: 'error',
          httpStatus: lastHttpStatus,
          errorMessage: `HTTP ${lastHttpStatus ?? 'error'}`,
          lastCheckedAt: new Date().toISOString(),
        };
        return includeJobs ? { record, jobs: [] } : { record };
      }

      const payload = await readJsonWithCap(response, maxResponseBytes, controller.signal);
      const jobs = listedJobs(payload, slug);
      const summary = summarizeJobs(jobs);
      const record = {
        ...baseRecord(slug, candidateMeta),
        ...summary,
        status: jobs.length > 0 ? 'active' : 'empty',
        httpStatus: lastHttpStatus ?? 200,
        errorMessage: null,
        lastCheckedAt: new Date().toISOString(),
      };
      return includeJobs ? { record, jobs } : { record };
    } catch (error) {
      lastErrorMessage = error instanceof Error ? error.message : String(error);
      if (options.signal?.aborted) {
        const record = {
          ...baseRecord(slug, candidateMeta),
          status: 'error',
          httpStatus: lastHttpStatus,
          errorMessage: lastErrorMessage,
          lastCheckedAt: new Date().toISOString(),
        };
        return includeJobs ? { record, jobs: [] } : { record };
      }
      if (attempt < maxRetries && !/Unexpected Ashby response|too large/i.test(lastErrorMessage)) {
        const expDelay = Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt);
        clearTimeout(timer);
        if (externalSignal && onExternalAbort) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        await sleepImpl(expDelay);
        continue;
      }
      const record = {
        ...baseRecord(slug, candidateMeta),
        status: 'error',
        httpStatus: lastHttpStatus,
        errorMessage: lastErrorMessage,
        lastCheckedAt: new Date().toISOString(),
      };
      return includeJobs ? { record, jobs: [] } : { record };
    } finally {
      clearTimeout(timer);
      if (externalSignal && onExternalAbort) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  const record = {
    ...baseRecord(slug, candidateMeta),
    status: lastHttpStatus === 429 ? 'rate_limited' : 'error',
    httpStatus: lastHttpStatus,
    errorMessage: lastErrorMessage,
    lastCheckedAt: new Date().toISOString(),
  };
  return includeJobs ? { record, jobs: [] } : { record };
}

export async function validateBoardsBatch(candidates, options = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length === 0) return [];

  const concurrency = Math.min(
    Math.max(1, Math.floor(typeof options.concurrency === 'number' && Number.isFinite(options.concurrency) ? options.concurrency : 6)),
    MAX_CONCURRENCY,
  );
  const minDelayMs =
    typeof options.minDelayMs === 'number' && Number.isFinite(options.minDelayMs) && options.minDelayMs >= 0
      ? options.minDelayMs
      : 100;
  const sleepImpl = typeof options.sleepImpl === 'function' ? options.sleepImpl : sleep;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  const results = new Array(list.length);
  let nextIndex = 0;
  let completed = 0;

  async function worker() {
    let handledCount = 0;
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= list.length) break;

      if (handledCount > 0 && minDelayMs > 0) {
        await sleepImpl(minDelayMs);
      }
      const result = await validateBoard(list[idx], options);
      results[idx] = result;
      handledCount += 1;
      completed += 1;
      onProgress?.(completed, list.length, result.record);
    }
  }

  const workerCount = Math.min(concurrency, list.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
