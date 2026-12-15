/**
 * Provider-agnostic job catalog schema, sharding, and source abstraction.
 *
 * Designed so Option 1 (Static Pre-Indexed Feed cached in IndexedDB) and
 * Option 2 (Hosted Backend Search API across Ashby + Greenhouse + Lever)
 * emit the exact same normalized role records for Studio UI & future web apps.
 */

export const CATALOG_SCHEMA_VERSION = 1;

export const DEFAULT_CATALOG_FEED_URLS = Object.freeze([
  'https://sarafujimoto.github.io/AshbyFilter/catalog',
  'https://babo533.github.io/AshbyFilter/catalog',
]);

export const CATALOG_SHARDS = Object.freeze([
  { id: 'ai-data', label: 'AI, ML & Data' },
  { id: 'engineering', label: 'Engineering & Security' },
  { id: 'product-design', label: 'Product & Design' },
  { id: 'gtm-ops', label: 'GTM, Ops & Business' },
  { id: 'other', label: 'Other Roles' },
]);

const AI_DATA_RE =
  /\b(?:ai\b|ml\b|machine\s+learning|research\s+(?:scientist|engineer)|data\s+(?:scientist|engineer|analyst)|analytics\s+engineer|llm|nlp|computer\s+vision|applied\s+ai|post[- ]training|reinforcement\s+learning|deep\s+learning|robotics|autonomy)\b/i;

const ENGINEERING_RE =
  /\b(?:software|engineer|developer|swe\b|mts\b|member\s+of\s+technical\s+staff|front[- ]?end|back[- ]?end|full[- ]?stack|infrastructure|devops|sre\b|site\s+reliability|security|appsec|infosec|cloud|platform|systems|embedded|firmware|mobile|ios\b|android|qa\b|quality\s+assurance|test\s+automation|solutions?\s+architect|forward\s+deployed|architect)\b/i;

const PRODUCT_DESIGN_RE =
  /\b(?:product\s+manag(?:er|ement)|product\s+owner|program\s+manag(?:er|ement)|technical\s+program|product\s+design(?:er)?|ux\b|ui\/ux|brand\s+design(?:er)?|visual\s+design(?:er)?|design\s+systems|creative\s+director|user\s+research(?:er)?|design\s+engineer)\b/i;

const GTM_OPS_RE =
  /\b(?:sales|account\s+executive|account\s+manager|sdr\b|bdr\b|business\s+development|partnerships|marketing|growth|communications|public\s+relations|customer\s+success|customer\s+support|support\s+specialist|solutions?\s+engineer|recruiter|recruiting|talent|people\s+ops|human\s+resources|finance|accounting|controller|legal|counsel|attorney|paralegal|operations|chief\s+of\s+staff|deal\s+desk|revops|revenue\s+operations)\b/i;

/**
 * Classifies a role into one of the 5 functional catalog shards so clients can
 * sync selectively or load all shards cleanly into IndexedDB.
 */
export function classifyRoleShard(title = '', department = '') {
  const hay = `${String(title || '')} ${String(department || '')}`.trim();
  if (!hay) return 'other';
  if (AI_DATA_RE.test(hay)) return 'ai-data';
  if (PRODUCT_DESIGN_RE.test(hay)) return 'product-design';
  if (ENGINEERING_RE.test(hay)) return 'engineering';
  if (GTM_OPS_RE.test(hay)) return 'gtm-ops';
  return 'other';
}

/**
 * Produces a compact, normalized multi-ATS role record shared across:
 * - Static pre-indexed JSON shards (Option 1)
 * - Live browser-scanned boards (IndexedDB / chrome.storage.local)
 * - Future hosted backend search API (Option 2: Ashby + Greenhouse + Lever)
 */
export function normalizeCatalogRole(raw, defaults = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? '').trim();
  const title = String(raw.title ?? '').trim();
  const boardKey = String(raw.boardKey ?? defaults.boardKey ?? raw.board ?? '').trim().toLowerCase();
  const board = String(raw.board ?? defaults.board ?? boardKey).trim();
  const url = String(raw.url ?? raw.jobUrl ?? '').trim();
  if (!id || !title || !boardKey || !/^https:\/\//i.test(url)) return null;

  const atsRaw = String(raw.ats ?? defaults.ats ?? 'ashby').trim().toLowerCase();
  const ats = atsRaw === 'greenhouse' || atsRaw === 'lever' ? atsRaw : 'ashby';

  const exp = raw.experience && typeof raw.experience === 'object' ? raw.experience : {};
  const secondaryLocations = Array.isArray(raw.secondaryLocations)
    ? raw.secondaryLocations.map(s => String(s || '').trim()).filter(Boolean).slice(0, 6)
    : [];

  const jdKeywords = Array.isArray(raw.jdKeywords)
    ? raw.jdKeywords
        .map(k => (typeof k === 'string' ? k : k?.name))
        .map(s => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 20)
    : [];

  const department = String(raw.department ?? '').trim();
  const shard =
    typeof raw.shard === 'string' && CATALOG_SHARDS.some(s => s.id === raw.shard)
      ? raw.shard
      : classifyRoleShard(title, department);

  return {
    ats,
    boardKey,
    board,
    id,
    title,
    department,
    location: String(raw.location ?? '').trim(),
    secondaryLocations,
    isRemote: Boolean(raw.isRemote),
    workplaceType: String(raw.workplaceType ?? '').trim(),
    employmentType: String(raw.employmentType ?? '').trim(),
    url,
    experience: {
      kind: String(exp.kind || 'unspecified'),
      seniorityLabel: exp.seniorityLabel ? String(exp.seniorityLabel) : null,
      minimum: typeof exp.minimum === 'number' && Number.isFinite(exp.minimum) ? exp.minimum : null,
      maximum: typeof exp.maximum === 'number' && Number.isFinite(exp.maximum) ? exp.maximum : null,
      openEnded: Boolean(exp.openEnded),
      upperBoundOnly: Boolean(exp.upperBoundOnly),
      filterable: Boolean(exp.filterable),
      evidence: typeof exp.evidence === 'string' ? exp.evidence.slice(0, 180) : '',
    },
    jdKeywords,
    shard,
  };
}

/**
 * Validates and trims a user-provided Catalog Feed base URL or Option 2 API URL.
 * Allows https:// URLs (and http://localhost / http://127.0.0.1 for local dev testing).
 */
export function normalizeCatalogEndpoint(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * Fetches a JSON payload from either a plain `.json` or gzipped `.json.gz` URL
 * using the browser's built-in DecompressionStream (zero external libraries).
 */
export async function fetchMaybeGzipJson(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const isGzipUrl = /\.gz(?:[?#]|$)/i.test(url);
  if (isGzipUrl && typeof DecompressionStream === 'function' && res.body) {
    const decompressed = res.body.pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(decompressed).text();
    return JSON.parse(text);
  }
  return res.json();
}

/**
 * Resolves a relative or absolute shard path against a feed base URL safely.
 */
export function resolveFeedAssetUrl(baseUrl, relOrAbs) {
  const cleanBase = normalizeCatalogEndpoint(baseUrl);
  if (!cleanBase) return '';
  const target = String(relOrAbs ?? '').trim();
  if (!target) return '';
  try {
    const resolved = new URL(target, `${cleanBase}/`);
    if (resolved.protocol !== 'https:' && resolved.hostname !== 'localhost' && resolved.hostname !== '127.0.0.1') {
      return '';
    }
    return resolved.href;
  } catch {
    return '';
  }
}

/**
 * Option 1 Static Feed Syncer:
 * Downloads `manifest.json` and sharded role payloads from a static CDN / GitHub Pages
 * feed and writes them into the supplied catalog store (IndexedDB).
 *
 * Returns a summary of synced boards and roles.
 */
export async function syncStaticCatalogFeed({
  feedBaseUrl,
  store,
  shardIds = null,
  onProgress = null,
  fetchImpl = globalThis.fetch,
}) {
  const base = normalizeCatalogEndpoint(feedBaseUrl);
  if (!base) {
    throw new Error('Invalid catalog feed URL (must be https:// or http://localhost)');
  }

  const manifestUrl = `${base}/manifest.json`;
  const manifest = await fetchMaybeGzipJson(manifestUrl, fetchImpl);
  if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.shards)) {
    throw new Error('Invalid catalog manifest format');
  }

  const wanted = Array.isArray(shardIds) && shardIds.length
    ? manifest.shards.filter(s => shardIds.includes(s.id))
    : manifest.shards;

  const existingMeta = store ? await store.getMeta() : null;
  const cachedShardStamps = existingMeta?.shardStamps || {};
  const nextShardStamps = { ...cachedShardStamps };

  let syncedShards = 0;
  let totalRolesLoaded = 0;
  const shardErrors = [];

  for (let i = 0; i < wanted.length; i++) {
    const shard = wanted[i];
    const stamp = `${manifest.generatedAt || ''}:${shard.roleCount || 0}`;
    if (typeof onProgress === 'function') {
      onProgress({
        phase: 'shard',
        shardId: shard.id,
        shardLabel: shard.label || shard.id,
        completed: i,
        total: wanted.length,
        totalRolesLoaded,
      });
    }

    if (
      store &&
      existingMeta?.sourceUrl === base &&
      cachedShardStamps[shard.id] === stamp &&
      (await store.hasShard(shard.id))
    ) {
      syncedShards++;
      totalRolesLoaded += Number(shard.roleCount) || 0;
      continue;
    }

    const preferGzip = typeof DecompressionStream === 'function' && shard.gzipUrl;
    const primaryUrl = resolveFeedAssetUrl(base, preferGzip ? shard.gzipUrl : shard.url);
    const fallbackUrl = resolveFeedAssetUrl(base, shard.url);

    let payload = null;
    try {
      payload = await fetchMaybeGzipJson(primaryUrl, fetchImpl);
    } catch (err) {
      if (fallbackUrl && fallbackUrl !== primaryUrl) {
        try {
          payload = await fetchMaybeGzipJson(fallbackUrl, fetchImpl);
        } catch (fallbackErr) {
          shardErrors.push(`${shard.id}: ${fallbackErr.message}`);
          continue;
        }
      } else {
        shardErrors.push(`${shard.id}: ${err.message}`);
        continue;
      }
    }

    const rawRoles = Array.isArray(payload?.roles) ? payload.roles : Array.isArray(payload) ? payload : [];
    const normalized = [];
    for (const r of rawRoles) {
      const clean = normalizeCatalogRole(r);
      if (clean) normalized.push(clean);
    }

    if (store) {
      await store.putShard(shard.id, normalized, manifest.generatedAt || new Date().toISOString());
    }
    nextShardStamps[shard.id] = stamp;
    syncedShards++;
    totalRolesLoaded += normalized.length;
  }

  const boards = Array.isArray(manifest.boards) ? manifest.boards : [];
  const meta = {
    schemaVersion: Number(manifest.schemaVersion) || CATALOG_SCHEMA_VERSION,
    mode: 'static-feed',
    sourceUrl: base,
    generatedAt: manifest.generatedAt || new Date().toISOString(),
    syncedAt: new Date().toISOString(),
    ruleVersion: manifest.ruleVersion || '',
    totalBoards: Number(manifest.totalBoards) || boards.length,
    totalRoles: totalRolesLoaded || Number(manifest.totalRoles) || 0,
    shards: wanted.map(s => ({ id: s.id, label: s.label || s.id, roleCount: Number(s.roleCount) || 0 })),
    shardStamps: nextShardStamps,
    boards,
  };

  if (store) {
    await store.putMeta(meta);
  }

  if (typeof onProgress === 'function') {
    onProgress({
      phase: 'done',
      completed: wanted.length,
      total: wanted.length,
      totalRolesLoaded,
    });
  }

  return {
    ok: syncedShards > 0,
    meta,
    syncedShards,
    totalRolesLoaded,
    shardErrors,
  };
}

/**
 * Option 2 Backend Search API Adapter (ready for Greenhouse + Lever + Ashby backend):
 * Expects `GET <apiBaseUrl>/v1/jobs/search?...` returning `{ total, roles: [...] }`
 * using the exact same normalized role schema as Option 1 static shards.
 */
export async function queryRemoteSearchApi({
  apiBaseUrl,
  query = '',
  locations = [],
  workMode = 'any',
  maxYears = null,
  skills = [],
  targetRoles = [],
  ats = [],
  limit = 120,
  offset = 0,
  fetchImpl = globalThis.fetch,
}) {
  const base = normalizeCatalogEndpoint(apiBaseUrl);
  if (!base) throw new Error('Invalid Search API base URL');

  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (locations.length) params.set('locations', locations.join(','));
  if (workMode && workMode !== 'any') params.set('workMode', workMode);
  if (typeof maxYears === 'number' && Number.isFinite(maxYears)) params.set('maxYears', String(maxYears));
  if (skills.length) params.set('skills', skills.slice(0, 25).join(','));
  if (targetRoles.length) params.set('targetRoles', targetRoles.slice(0, 8).join(','));
  if (ats.length) params.set('ats', ats.join(','));
  params.set('limit', String(Math.max(1, Math.min(250, limit))));
  if (offset > 0) params.set('offset', String(offset));

  const data = await fetchMaybeGzipJson(`${base}/v1/jobs/search?${params.toString()}`, fetchImpl);
  const rawRoles = Array.isArray(data?.roles) ? data.roles : [];
  const roles = [];
  for (const r of rawRoles) {
    const clean = normalizeCatalogRole(r);
    if (clean) roles.push(clean);
  }
  return {
    total: Number(data?.total) || roles.length,
    roles,
    generatedAt: data?.generatedAt || new Date().toISOString(),
  };
}
