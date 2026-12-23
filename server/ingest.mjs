import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CATALOG_SCHEMA_VERSION, normalizeCatalogRole } from '../src/core/catalog.mjs';
import { extractExperience } from '../src/core/experience.mjs';
import { extractJobKeywords, matchJobLocation, matchRoleTargets } from '../src/core/skills.mjs';
import { getProvider } from '../src/providers/registry.mjs';

export const DEFAULT_INGEST_TIMEOUT_MS = 12_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024; // 32 MiB
export const DEFAULT_MAX_RETRIES = 2; // up to 3 total attempts

const MAX_RETRY_AFTER_MS = 10_000;

export function roleCompositeKey(ats, boardKey, id) {
  return `${String(ats ?? '').trim().toLowerCase()}:${String(boardKey ?? '').trim().toLowerCase()}:${String(id ?? '').trim()}`;
}

function boardCompositeKey(ats, boardKey) {
  return `${String(ats ?? '').trim().toLowerCase()}:${String(boardKey ?? '').trim().toLowerCase()}`;
}

export function createMemoryJobStore({
  filePath = null,
  initialRoles = [],
  now = () => new Date().toISOString(),
} = {}) {
  const rolesByKey = new Map();
  const boardsByKey = new Map();
  let updatedAt = null;

  function hydrateRoles(rawRoles, savedBoards = null, stamp = null) {
    rolesByKey.clear();
    boardsByKey.clear();

    const boardMetaByKey = new Map();
    if (Array.isArray(savedBoards)) {
      for (const b of savedBoards) {
        if (!b || typeof b !== 'object') continue;
        const bAts = String(b.ats || 'ashby').trim().toLowerCase();
        const bKey = String(b.boardKey || '').trim().toLowerCase();
        if (!bKey) continue;
        boardMetaByKey.set(boardCompositeKey(bAts, bKey), {
          ats: bAts,
          boardKey: bKey,
          board: String(b.board || bKey).trim() || bKey,
          updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : stamp || now(),
        });
      }
    }

    if (Array.isArray(rawRoles)) {
      for (const raw of rawRoles) {
        const clean = normalizeCatalogRole(raw);
        if (!clean) continue;
        const rKey = roleCompositeKey(clean.ats, clean.boardKey, clean.id);
        rolesByKey.set(rKey, clean);
      }
    }

    const countsByBoard = new Map();
    const displayByBoard = new Map();
    for (const clean of rolesByKey.values()) {
      const bKey = boardCompositeKey(clean.ats, clean.boardKey);
      countsByBoard.set(bKey, (countsByBoard.get(bKey) || 0) + 1);
      if (!displayByBoard.has(bKey)) {
        displayByBoard.set(bKey, { ats: clean.ats, boardKey: clean.boardKey, board: clean.board });
      }
    }

    const fallbackTime = stamp || (rolesByKey.size > 0 ? now() : null);
    for (const [bKey, count] of countsByBoard.entries()) {
      const meta = boardMetaByKey.get(bKey);
      const fallback = displayByBoard.get(bKey);
      boardsByKey.set(bKey, {
        ats: meta?.ats || fallback.ats,
        boardKey: meta?.boardKey || fallback.boardKey,
        board: meta?.board || fallback.board,
        roleCount: count,
        updatedAt: meta?.updatedAt || fallbackTime || now(),
      });
    }

    updatedAt = stamp || (rolesByKey.size > 0 ? fallbackTime : null);
  }

  if (Array.isArray(initialRoles) && initialRoles.length > 0) {
    hydrateRoles(initialRoles, null, now());
  }

  async function upsertBoardRoles(ats, boardKey, boardDisplay, roles, syncedAt = now()) {
    const rawAts = String(ats || 'ashby').trim().toLowerCase();
    const atsNorm = rawAts === 'greenhouse' || rawAts === 'lever' ? rawAts : 'ashby';
    const bKeyNorm = String(boardKey || '').trim().toLowerCase();
    const display = String(boardDisplay || bKeyNorm).trim() || bKeyNorm;
    const incoming = new Map();

    if (Array.isArray(roles)) {
      for (const raw of roles) {
        if (!raw || typeof raw !== 'object') continue;
        const clean = normalizeCatalogRole({
          ...raw,
          ats: atsNorm,
          board: display,
          boardKey: bKeyNorm,
        });
        if (!clean) continue;
        incoming.set(roleCompositeKey(clean.ats, clean.boardKey, clean.id), clean);
      }
    }

    let removed = 0;
    for (const [key, existing] of rolesByKey.entries()) {
      if (existing.ats === atsNorm && existing.boardKey === bKeyNorm && !incoming.has(key)) {
        rolesByKey.delete(key);
        removed += 1;
      }
    }

    for (const [key, role] of incoming.entries()) {
      rolesByKey.set(key, role);
    }

    const bKey = boardCompositeKey(atsNorm, bKeyNorm);
    if (incoming.size > 0) {
      boardsByKey.set(bKey, {
        ats: atsNorm,
        boardKey: bKeyNorm,
        board: display,
        roleCount: incoming.size,
        updatedAt: syncedAt,
      });
    } else {
      boardsByKey.delete(bKey);
    }

    updatedAt = syncedAt;
    return {
      upserted: incoming.size,
      removed,
      totalForBoard: incoming.size,
    };
  }

  async function search(query = {}) {
    const q = typeof query.q === 'string' ? query.q.trim() : '';
    const locations = Array.isArray(query.locations) ? query.locations.filter(Boolean) : [];
    const workMode = typeof query.workMode === 'string' ? query.workMode.toLowerCase() : 'any';
    const minYears = typeof query.minYears === 'number' && Number.isFinite(query.minYears) ? query.minYears : null;
    const maxYears = typeof query.maxYears === 'number' && Number.isFinite(query.maxYears) ? query.maxYears : null;
    const skills = Array.isArray(query.skills) ? query.skills.filter(Boolean) : [];
    const targetRoles = Array.isArray(query.targetRoles) ? query.targetRoles.filter(Boolean) : [];
    const atsList = Array.isArray(query.ats) ? query.ats.filter(Boolean) : [];
    const boardLower = typeof query.board === 'string' && query.board.trim() ? query.board.trim().toLowerCase() : null;
    const limit = Number.isInteger(query.limit) && query.limit > 0 ? query.limit : 120;
    const offset = Number.isInteger(query.offset) && query.offset >= 0 ? query.offset : 0;

    const atsSet = atsList.length > 0 ? new Set(atsList.map(a => a.toLowerCase())) : null;
    const skillSet = skills.length > 0 ? new Set(skills.map(s => s.toLowerCase())) : null;
    const qTokens = q ? q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10) : [];

    const matched = [];

    for (const role of rolesByKey.values()) {
      if (atsSet && !atsSet.has(role.ats)) continue;
      if (boardLower && role.boardKey !== boardLower) continue;

      if (workMode !== 'any' || locations.length > 0) {
        const loc = matchJobLocation(role.location, locations, {
          secondaryLocations: role.secondaryLocations,
          isRemote: role.isRemote,
          workplaceType: role.workplaceType,
          workMode,
        });
        if (!loc.passes) continue;
      }

      if (maxYears !== null) {
        if (
          role.experience?.filterable === true &&
          typeof role.experience?.minimum === 'number' &&
          role.experience.minimum > maxYears
        ) {
          continue;
        }
      }

      if (minYears !== null) {
        if (typeof role.experience?.minimum !== 'number' || role.experience.minimum < minYears) {
          continue;
        }
      }

      let score = 0;

      if (skillSet) {
        let skillHits = 0;
        for (const kw of role.jdKeywords) {
          if (skillSet.has(kw.toLowerCase())) skillHits += 1;
        }
        if (skillHits === 0) continue;
        score += skillHits * 10;
      }

      if (targetRoles.length > 0) {
        const roleMatch = matchRoleTargets(role.title, role.department, targetRoles);
        if (!roleMatch.roleMatched) continue;
        score += roleMatch.matchedRoles.length * 15;
      }

      if (qTokens.length > 0) {
        const titleLower = role.title.toLowerCase();
        const haystack = [
          titleLower,
          role.department.toLowerCase(),
          role.board.toLowerCase(),
          role.boardKey,
          role.location.toLowerCase(),
          ...role.secondaryLocations.map(s => s.toLowerCase()),
          ...role.jdKeywords.map(k => k.toLowerCase()),
        ].join(' ');

        let allTokensMatch = true;
        let titleHits = 0;
        for (const token of qTokens) {
          if (!haystack.includes(token)) {
            allTokensMatch = false;
            break;
          }
          if (titleLower.includes(token)) titleHits += 1;
        }
        if (!allTokensMatch) continue;
        score += titleHits * 5;
      }

      matched.push({ role, score });
    }

    matched.sort(
      (a, b) =>
        b.score - a.score ||
        a.role.boardKey.localeCompare(b.role.boardKey) ||
        a.role.title.localeCompare(b.role.title) ||
        a.role.id.localeCompare(b.role.id),
    );

    return {
      total: matched.length,
      generatedAt: updatedAt || now(),
      roles: matched.slice(offset, offset + limit).map(entry => entry.role),
    };
  }

  async function listBoards(filter = {}) {
    const atsList = Array.isArray(filter?.ats) ? filter.ats.filter(Boolean) : [];
    const atsSet = atsList.length > 0 ? new Set(atsList.map(a => a.toLowerCase())) : null;

    const boards = [...boardsByKey.values()]
      .filter(b => !atsSet || atsSet.has(b.ats))
      .sort((a, b) => a.ats.localeCompare(b.ats) || a.boardKey.localeCompare(b.boardKey));

    return {
      total: boards.length,
      generatedAt: updatedAt || now(),
      boards,
    };
  }

  async function stats() {
    const byAts = {};
    for (const board of boardsByKey.values()) {
      if (!byAts[board.ats]) {
        byAts[board.ats] = { boards: 0, roles: 0 };
      }
      byAts[board.ats].boards += 1;
      byAts[board.ats].roles += board.roleCount;
    }

    return {
      totalRoles: rolesByKey.size,
      totalBoards: boardsByKey.size,
      byAts,
      updatedAt,
    };
  }

  async function load() {
    if (!filePath) return;
    let raw;
    try {
      raw = await readFile(filePath, 'utf8');
    } catch (err) {
      if (err?.code === 'ENOENT') return;
      throw err;
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.roles)) {
      throw new Error('Invalid snapshot format');
    }
    hydrateRoles(
      parsed.roles,
      Array.isArray(parsed.boards) ? parsed.boards : null,
      typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    );
  }

  async function flush() {
    if (!filePath) return;
    const dir = path.dirname(filePath);
    await mkdir(dir, { recursive: true });
    const snapshot = {
      schemaVersion: CATALOG_SCHEMA_VERSION,
      updatedAt: updatedAt || now(),
      boards: [...boardsByKey.values()].sort(
        (a, b) => a.ats.localeCompare(b.ats) || a.boardKey.localeCompare(b.boardKey),
      ),
      roles: [...rolesByKey.values()],
    };
    const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
    try {
      await writeFile(tmpPath, JSON.stringify(snapshot), 'utf8');
      await rename(tmpPath, filePath);
    } catch (err) {
      await unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  return {
    upsertBoardRoles,
    search,
    listBoards,
    stats,
    load,
    flush,
  };
}

class IngestError extends Error {
  constructor(code, message, { status = null, retryable = false } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

async function readBoundedText(response, maxBytes) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new IngestError('RESPONSE_TOO_LARGE', `Upstream response exceeded ${maxBytes} bytes`, {
          retryable: false,
        });
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new IngestError('RESPONSE_TOO_LARGE', `Upstream response exceeded ${maxBytes} bytes`, {
      retryable: false,
    });
  }
  return text;
}

function parseRetryAfterMs(response) {
  const header = response?.headers?.get?.('retry-after');
  if (!header) return null;
  const trimmed = String(header).trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
}

async function fetchJsonWithRetries(
  url,
  { fetchImpl, timeoutMs, maxBytes, maxRetries, retryBaseDelayMs, sleepImpl },
) {
  let attempt = 0;
  while (true) {
    try {
      const response = await fetchImpl(url, {
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const status = Number(response.status) || 0;
        const retryable = status === 429 || (status >= 500 && status <= 599);
        const retryAfterMs = status === 429 ? parseRetryAfterMs(response) : null;
        await response.body?.cancel?.().catch(() => {});
        if (retryable && attempt < maxRetries) {
          const delay = retryAfterMs ?? retryBaseDelayMs * 2 ** attempt;
          attempt += 1;
          await sleepImpl(delay);
          continue;
        }
        throw new IngestError('HTTP_ERROR', `Upstream returned HTTP ${status}`, {
          status,
          retryable: false,
        });
      }

      const rawText = await readBoundedText(response, maxBytes);
      try {
        return JSON.parse(rawText);
      } catch {
        throw new IngestError('INVALID_JSON', 'Upstream returned malformed JSON', { retryable: false });
      }
    } catch (err) {
      if (err instanceof IngestError) {
        throw err;
      }
      if (attempt < maxRetries) {
        const delay = retryBaseDelayMs * 2 ** attempt;
        attempt += 1;
        await sleepImpl(delay);
        continue;
      }
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      throw new IngestError(isTimeout ? 'TIMEOUT' : 'FETCH_ERROR', err?.message || 'Upstream fetch failed', {
        retryable: false,
      });
    }
  }
}

export async function ingestBoards({
  boards,
  store,
  registry = null,
  fetchImpl = globalThis.fetch,
  concurrency = 6,
  timeoutMs = DEFAULT_INGEST_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_RESPONSE_BYTES,
  maxRetries = DEFAULT_MAX_RETRIES,
  retryBaseDelayMs = 400,
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = () => new Date().toISOString(),
} = {}) {
  if (!Array.isArray(boards)) {
    throw new TypeError('boards must be an array');
  }
  if (!store || typeof store.upsertBoardRoles !== 'function') {
    throw new TypeError('store with upsertBoardRoles() is required');
  }

  const resolveProvider = typeof registry?.getProvider === 'function' ? registry.getProvider : getProvider;
  const workerCount = Math.max(1, Math.min(20, Number.isInteger(concurrency) ? concurrency : 6));
  const retries = Math.max(0, Number.isInteger(maxRetries) ? maxRetries : DEFAULT_MAX_RETRIES);

  const results = [];
  const errors = [];
  let cursor = 0;

  async function processBoard(entry) {
    const ats = String(entry?.ats || 'ashby').trim().toLowerCase();
    const slug = String(entry?.slug || '').trim();
    const displayName = String(entry?.name || slug).trim() || slug;

    const provider = resolveProvider(ats);
    if (!provider) {
      errors.push({ ats, slug, code: 'UNKNOWN_PROVIDER', message: `Unknown ATS provider: ${ats}` });
      return;
    }

    let endpoint;
    try {
      endpoint = provider.apiUrl(slug);
    } catch (err) {
      errors.push({ ats: provider.id, slug, code: 'INVALID_SLUG', message: err?.message || 'Invalid board' });
      return;
    }

    let payload;
    try {
      payload = await fetchJsonWithRetries(endpoint, {
        fetchImpl,
        timeoutMs,
        maxBytes,
        maxRetries: retries,
        retryBaseDelayMs,
        sleepImpl,
      });
    } catch (err) {
      const errorRecord = {
        ats: provider.id,
        slug,
        code: err instanceof IngestError ? err.code : 'FETCH_ERROR',
        message: err?.message || 'Upstream fetch failed',
      };
      if (err instanceof IngestError && typeof err.status === 'number') {
        errorRecord.status = err.status;
      }
      errors.push(errorRecord);
      return;
    }

    let listings;
    try {
      listings = provider.listedJobs(payload, slug);
    } catch (err) {
      errors.push({
        ats: provider.id,
        slug,
        code: 'PARSE_ERROR',
        message: err?.message || 'Failed to parse ATS listings',
      });
      return;
    }

    const boardKey = slug.toLowerCase();
    const enriched = [];
    for (const job of listings) {
      const experience = extractExperience(job.description, { title: job.title });
      const jdKeywords = extractJobKeywords(job.description);
      const role = normalizeCatalogRole(
        { ...job, experience, jdKeywords },
        { ats: provider.id, board: displayName, boardKey },
      );
      if (role) enriched.push(role);
    }

    const syncedAt = now();
    const upsertResult = await store.upsertBoardRoles(provider.id, boardKey, displayName, enriched, syncedAt);
    results.push({
      ats: provider.id,
      boardKey,
      board: displayName,
      roles: upsertResult.totalForBoard,
      upserted: upsertResult.upserted,
      removed: upsertResult.removed,
    });
  }

  const workers = Array.from({ length: Math.min(workerCount, boards.length) }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= boards.length) break;
      await processBoard(boards[idx]);
    }
  });

  await Promise.all(workers);

  if (results.length > 0 && typeof store.flush === 'function') {
    await store.flush();
  }

  let totalRoles = 0;
  let upserted = 0;
  let removed = 0;
  for (const r of results) {
    totalRoles += r.roles;
    upserted += r.upserted;
    removed += r.removed;
  }

  return {
    ok: results.length > 0 || boards.length === 0,
    generatedAt: now(),
    totalBoards: boards.length,
    succeededBoards: results.length,
    failedBoards: errors.length,
    totalRoles,
    upserted,
    removed,
    results,
    errors,
  };
}
