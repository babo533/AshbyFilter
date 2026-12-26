import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeBoardSlug } from './slugs.mjs';

export const REGISTRY_SCHEMA_VERSION = 1;

export const DEFAULT_TTL_MS = Object.freeze({
  active: 24 * 60 * 60 * 1000,
  empty: 48 * 60 * 60 * 1000,
  not_found: 7 * 24 * 60 * 60 * 1000,
  rate_limited: 60 * 60 * 1000,
  error: 60 * 60 * 1000,
});

const LONG_TAIL_SOURCES = new Set(['hn_algolia', 'yc_hiring']);

export function createEmptyRegistry() {
  return {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    boards: {},
  };
}

export async function loadRegistry(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return createEmptyRegistry();
    }
    throw error;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Corrupted board registry JSON at ${filePath}`);
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.schemaVersion !== REGISTRY_SCHEMA_VERSION ||
    !parsed.boards ||
    typeof parsed.boards !== 'object' ||
    Array.isArray(parsed.boards)
  ) {
    throw new Error(`Invalid board registry schema at ${filePath}`);
  }

  const normalizedBoards = {};
  for (const [key, record] of Object.entries(parsed.boards)) {
    const slug = normalizeBoardSlug(record?.slug ?? key);
    if (!slug || !record || typeof record !== 'object') continue;
    normalizedBoards[slug] = { ...record, slug };
  }

  return {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    boards: normalizedBoards,
  };
}

export async function saveRegistry(filePath, registry) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });

  const payload = {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    boards: registry?.boards && typeof registry.boards === 'object' ? registry.boards : {},
  };

  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  let handle;
  try {
    handle = await fs.open(tempPath, 'w', 0o644);
    await handle.writeFile(JSON.stringify(payload, null, 2) + '\n', 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(tempPath, filePath);
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
    }
    await fs.unlink(tempPath).catch(() => {});
    throw error;
  }
}

export function isRecordFresh(record, nowMs = Date.now(), ttlByStatus = {}) {
  if (!record || typeof record !== 'object') return false;
  if (typeof record.lastCheckedAt !== 'string') return false;
  const checkedAt = Date.parse(record.lastCheckedAt);
  if (!Number.isFinite(checkedAt)) return false;

  const ttl =
    typeof ttlByStatus?.[record.status] === 'number'
      ? ttlByStatus[record.status]
      : DEFAULT_TTL_MS[record.status] ?? DEFAULT_TTL_MS.error;

  return nowMs - checkedAt >= 0 && nowMs - checkedAt < ttl;
}

export function upsertBoardRecords(registry, records) {
  const nextBoards = { ...(registry?.boards ?? {}) };
  const list = Array.isArray(records) ? records : [];

  for (const record of list) {
    const slug = normalizeBoardSlug(record?.slug);
    if (!slug) continue;
    const prev = nextBoards[slug];
    const mergedSources = new Set([
      ...(Array.isArray(prev?.discoverySources) ? prev.discoverySources : []),
      ...(Array.isArray(record.discoverySources) ? record.discoverySources : []),
    ]);

    nextBoards[slug] = {
      ...record,
      slug,
      companyName: record.companyName ?? prev?.companyName ?? null,
      website: record.website ?? prev?.website ?? null,
      discoverySources: [...mergedSources],
      sourceMeta: {
        ...(prev?.sourceMeta && typeof prev.sourceMeta === 'object' ? prev.sourceMeta : {}),
        ...(record.sourceMeta && typeof record.sourceMeta === 'object' ? record.sourceMeta : {}),
      },
    };
  }

  return {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    boards: nextBoards,
  };
}

function isLongTailBoard(record) {
  return Array.isArray(record?.discoverySources) &&
    record.discoverySources.some(src => LONG_TAIL_SOURCES.has(src));
}

function requestedRoleFamilyCount(record, roleFamilies) {
  if (!Array.isArray(roleFamilies) || roleFamilies.length === 0) return 0;
  const counts = record?.roleFamilyCounts ?? {};
  let sum = 0;
  for (const family of roleFamilies) {
    const val = counts[family];
    if (typeof val === 'number' && Number.isFinite(val)) sum += val;
  }
  return sum;
}

export function rankBoards(registry, options = {}) {
  const allowedStatuses = new Set(
    Array.isArray(options.status) && options.status.length > 0 ? options.status : ['active'],
  );
  const minJobs = typeof options.minJobs === 'number' && Number.isFinite(options.minJobs) ? options.minJobs : 1;
  const minEntryLevelJobs =
    typeof options.minEntryLevelJobs === 'number' && Number.isFinite(options.minEntryLevelJobs)
      ? options.minEntryLevelJobs
      : 0;
  const roleFamilies = Array.isArray(options.roleFamilies) ? options.roleFamilies.filter(Boolean) : [];
  const allowedSources =
    Array.isArray(options.sources) && options.sources.length > 0 ? new Set(options.sources) : null;
  const preferLongTail = options.preferLongTail !== false;
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.floor(options.limit)
      : null;

  const records = Object.values(registry?.boards ?? {}).filter(record => {
    if (!allowedStatuses.has(record.status)) return false;
    if ((record.jobCount ?? 0) < minJobs) return false;
    if ((record.entryLevelJobCount ?? 0) < minEntryLevelJobs) return false;
    if (allowedSources) {
      const hasSource = Array.isArray(record.discoverySources) &&
        record.discoverySources.some(src => allowedSources.has(src));
      if (!hasSource) return false;
    }
    if (roleFamilies.length > 0 && requestedRoleFamilyCount(record, roleFamilies) <= 0) {
      return false;
    }
    return true;
  });

  records.sort((a, b) => {
    // 1. Primary: entryLevelJobCount descending (NEVER brand popularity)
    const entryDiff = (b.entryLevelJobCount ?? 0) - (a.entryLevelJobCount ?? 0);
    if (entryDiff !== 0) return entryDiff;

    // 2. Secondary (when roleFamilies provided): sum of requested role family counts descending
    if (roleFamilies.length > 0) {
      const rfDiff = requestedRoleFamilyCount(b, roleFamilies) - requestedRoleFamilyCount(a, roleFamilies);
      if (rfDiff !== 0) return rfDiff;
    }

    // 3. Tertiary: early-career ratio descending
    const ratioA = (a.entryLevelJobCount ?? 0) / Math.max(1, a.jobCount ?? 0);
    const ratioB = (b.entryLevelJobCount ?? 0) / Math.max(1, b.jobCount ?? 0);
    if (ratioB !== ratioA) return ratioB - ratioA;

    // 4. Optional long-tail tie-break boost for HN / YC startups
    if (preferLongTail) {
      const ltDiff = Number(isLongTailBoard(b)) - Number(isLongTailBoard(a));
      if (ltDiff !== 0) return ltDiff;
    }

    // 5. Quaternary: total jobCount descending, then deterministic slug ascending
    const jobDiff = (b.jobCount ?? 0) - (a.jobCount ?? 0);
    if (jobDiff !== 0) return jobDiff;

    return String(a.slug ?? '').localeCompare(String(b.slug ?? ''));
  });

  return limit !== null ? records.slice(0, limit) : records;
}
