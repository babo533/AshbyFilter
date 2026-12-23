#!/usr/bin/env node
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMemoryJobStore } from './ingest.mjs';

export const MAX_SEARCH_LIMIT = 250;
export const DEFAULT_SEARCH_LIMIT = 120;
export const MAX_SEARCH_OFFSET = 100_000;
export const MAX_REQUEST_URL_LENGTH = 2048;

const ALLOWED_ATS = new Set(['ashby', 'greenhouse', 'lever']);
const ALLOWED_WORK_MODES = new Set(['any', 'remote', 'hybrid', 'onsite']);
const BOARD_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
const YEARS_RE = /^\d+(?:\.\d+)?$/;
const INT_RE = /^\d+$/;

class ApiError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function invalidParam(message) {
  return new ApiError(400, 'INVALID_PARAM', message);
}

function parseCommaList(raw, { name, maxItems, maxItemLen, lowercase = false }) {
  if (raw === null || raw === undefined) return [];
  const trimmed = String(raw).trim();
  if (!trimmed) return [];

  const items = trimmed
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  if (items.length > maxItems) {
    throw invalidParam(`Parameter "${name}" accepts at most ${maxItems} items.`);
  }

  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (item.length > maxItemLen) {
      throw invalidParam(`Each item in "${name}" must be at most ${maxItemLen} characters.`);
    }
    const normalized = lowercase ? item.toLowerCase() : item;
    const dedupKey = normalized.toLowerCase();
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      out.push(normalized);
    }
  }
  return out;
}

function parseAtsFilter(raw) {
  const items = parseCommaList(raw, { name: 'ats', maxItems: 3, maxItemLen: 32, lowercase: true });
  for (const ats of items) {
    if (!ALLOWED_ATS.has(ats)) {
      throw invalidParam(`Parameter "ats" contains unrecognized provider "${ats}".`);
    }
  }
  return items;
}

function parseYearsParam(raw, name) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (!YEARS_RE.test(trimmed)) {
    throw invalidParam(`Parameter "${name}" must be a number between 0 and 30.`);
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 30) {
    throw invalidParam(`Parameter "${name}" must be a number between 0 and 30.`);
  }
  return value;
}

export function parseSearchParams(searchParams) {
  const params =
    searchParams instanceof URLSearchParams ? searchParams : new URLSearchParams(searchParams || '');

  const rawQ = params.get('q');
  const q = rawQ === null ? '' : rawQ.trim();
  if (q.length > 120) {
    throw invalidParam('Parameter "q" must be at most 120 characters.');
  }

  const locations = parseCommaList(params.get('locations'), {
    name: 'locations',
    maxItems: 12,
    maxItemLen: 60,
  });

  const rawWorkMode = params.get('workMode');
  const workMode =
    rawWorkMode === null || !rawWorkMode.trim() ? 'any' : rawWorkMode.trim().toLowerCase();
  if (!ALLOWED_WORK_MODES.has(workMode)) {
    throw invalidParam('Parameter "workMode" must be one of: any, remote, hybrid, onsite.');
  }

  const minYears = parseYearsParam(params.get('minYears'), 'minYears');
  const maxYears = parseYearsParam(params.get('maxYears'), 'maxYears');
  if (minYears !== null && maxYears !== null && minYears > maxYears) {
    throw invalidParam('Parameter "minYears" cannot exceed "maxYears".');
  }

  const skills = parseCommaList(params.get('skills'), {
    name: 'skills',
    maxItems: 25,
    maxItemLen: 48,
  });

  const targetRoles = parseCommaList(params.get('targetRoles'), {
    name: 'targetRoles',
    maxItems: 8,
    maxItemLen: 64,
  });

  const ats = parseAtsFilter(params.get('ats'));

  const rawBoard = params.get('board');
  let board = null;
  if (rawBoard !== null && rawBoard.trim()) {
    const trimmedBoard = rawBoard.trim();
    if (!BOARD_SLUG_RE.test(trimmedBoard)) {
      throw invalidParam('Parameter "board" must be a valid board slug.');
    }
    board = trimmedBoard.toLowerCase();
  }

  const rawLimit = params.get('limit');
  let limit = DEFAULT_SEARCH_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const trimmedLimit = rawLimit.trim();
    if (!INT_RE.test(trimmedLimit)) {
      throw invalidParam(`Parameter "limit" must be an integer between 1 and ${MAX_SEARCH_LIMIT}.`);
    }
    const parsedLimit = Number.parseInt(trimmedLimit, 10);
    if (parsedLimit < 1 || parsedLimit > MAX_SEARCH_LIMIT) {
      throw invalidParam(`Parameter "limit" must be an integer between 1 and ${MAX_SEARCH_LIMIT}.`);
    }
    limit = parsedLimit;
  }

  const rawOffset = params.get('offset');
  let offset = 0;
  if (rawOffset !== null && rawOffset.trim() !== '') {
    const trimmedOffset = rawOffset.trim();
    if (!INT_RE.test(trimmedOffset)) {
      throw invalidParam(`Parameter "offset" must be an integer between 0 and ${MAX_SEARCH_OFFSET}.`);
    }
    const parsedOffset = Number.parseInt(trimmedOffset, 10);
    if (parsedOffset < 0 || parsedOffset > MAX_SEARCH_OFFSET) {
      throw invalidParam(`Parameter "offset" must be an integer between 0 and ${MAX_SEARCH_OFFSET}.`);
    }
    offset = parsedOffset;
  }

  return {
    q,
    locations,
    workMode,
    minYears,
    maxYears,
    skills,
    targetRoles,
    ats,
    board,
    limit,
    offset,
  };
}

export function createRateLimiter({
  windowMs = 60_000,
  maxRequests = 120,
  maxTrackedIps = 10_000,
  now = () => Date.now(),
} = {}) {
  const hitsByIp = new Map();
  const limit = Number.isFinite(maxRequests) ? Math.max(0, Math.floor(maxRequests)) : 120;
  const windowDuration = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 60_000;
  const maxEntries = Number.isFinite(maxTrackedIps) && maxTrackedIps > 0 ? Math.floor(maxTrackedIps) : 10_000;

  function check(ipKey) {
    if (limit === 0) {
      return { allowed: true, limit: 0, remaining: 0, retryAfterSec: 0 };
    }
    const key = String(ipKey || 'unknown');
    const current = now();
    const cutoff = current - windowDuration;

    const prev = hitsByIp.get(key) || [];
    const active = prev.filter(ts => ts > cutoff);

    if (active.length >= limit) {
      hitsByIp.delete(key);
      hitsByIp.set(key, active);
      const retryAfterMs = Math.max(1, active[0] + windowDuration - current);
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(current);
    hitsByIp.delete(key);
    hitsByIp.set(key, active);

    while (hitsByIp.size > maxEntries) {
      const oldestKey = hitsByIp.keys().next().value;
      if (oldestKey === undefined) break;
      hitsByIp.delete(oldestKey);
    }

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      retryAfterSec: 0,
    };
  }

  return { check };
}

function resolveClientIp(req, trustProxy) {
  if (trustProxy) {
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      const first = forwarded.split(',')[0].trim();
      if (first) return first;
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    ...headers,
  });
  res.end(body);
}

export function createSearchHandler({
  store,
  corsOrigin = '*',
  rateLimit = { windowMs: 60_000, maxRequests: 120 },
  trustProxy = false,
  now = () => Date.now(),
  version = '1.0.0',
} = {}) {
  if (!store || typeof store.search !== 'function') {
    throw new TypeError('store with search() is required');
  }

  const startedAt = now();
  const limiter =
    rateLimit && rateLimit.maxRequests !== 0
      ? createRateLimiter({ ...rateLimit, now })
      : null;

  const baseHeaders = {
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'X-Content-Type-Options': 'nosniff',
  };

  return async function handleRequest(req, res) {
    const method = String(req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204, baseHeaders);
      res.end();
      return;
    }

    if (method !== 'GET') {
      sendJson(
        res,
        405,
        { error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and OPTIONS are supported.' } },
        { ...baseHeaders, Allow: 'GET, OPTIONS', 'Cache-Control': 'no-store' },
      );
      return;
    }

    const rawUrl = String(req.url || '/');
    if (rawUrl.length > MAX_REQUEST_URL_LENGTH) {
      sendJson(
        res,
        400,
        {
          error: {
            code: 'URL_TOO_LONG',
            message: `Request URL exceeds maximum length of ${MAX_REQUEST_URL_LENGTH} characters.`,
          },
        },
        { ...baseHeaders, 'Cache-Control': 'no-store' },
      );
      return;
    }

    const rateHeaders = {};
    if (limiter) {
      const verdict = limiter.check(resolveClientIp(req, trustProxy));
      rateHeaders['X-RateLimit-Limit'] = String(verdict.limit);
      rateHeaders['X-RateLimit-Remaining'] = String(verdict.remaining);
      if (!verdict.allowed) {
        sendJson(
          res,
          429,
          { error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded. Please retry later.' } },
          {
            ...baseHeaders,
            ...rateHeaders,
            'Retry-After': String(verdict.retryAfterSec),
            'Cache-Control': 'no-store',
          },
        );
        return;
      }
    }

    try {
      const parsedUrl = new URL(rawUrl, 'http://localhost');
      const pathname = parsedUrl.pathname;

      if (pathname === '/v1/health') {
        const stats = await store.stats();
        const uptimeSec = Math.max(0, Math.floor((now() - startedAt) / 1000));
        sendJson(
          res,
          200,
          {
            ok: true,
            service: 'ashbyfilter-search-api',
            version,
            uptimeSec,
            totalRoles: stats.totalRoles,
            totalBoards: stats.totalBoards,
            byAts: stats.byAts,
            updatedAt: stats.updatedAt,
          },
          { ...baseHeaders, ...rateHeaders, 'Cache-Control': 'no-store' },
        );
        return;
      }

      if (pathname === '/v1/boards') {
        const ats = parseAtsFilter(parsedUrl.searchParams.get('ats'));
        const result = await store.listBoards({ ats });
        sendJson(res, 200, result, {
          ...baseHeaders,
          ...rateHeaders,
          'Cache-Control': 'public, max-age=30',
        });
        return;
      }

      if (pathname === '/v1/jobs/search') {
        const query = parseSearchParams(parsedUrl.searchParams);
        const page = await store.search(query);
        sendJson(res, 200, page, {
          ...baseHeaders,
          ...rateHeaders,
          'Cache-Control': 'public, max-age=30',
        });
        return;
      }

      sendJson(
        res,
        404,
        { error: { code: 'NOT_FOUND', message: `Route not found: ${pathname}` } },
        { ...baseHeaders, ...rateHeaders, 'Cache-Control': 'no-store' },
      );
    } catch (err) {
      if (err instanceof ApiError) {
        sendJson(
          res,
          err.status,
          { error: { code: err.code, message: err.message } },
          { ...baseHeaders, ...rateHeaders, ...err.headers, 'Cache-Control': 'no-store' },
        );
        return;
      }
      sendJson(
        res,
        500,
        { error: { code: 'INTERNAL_ERROR', message: 'Internal server error.' } },
        { ...baseHeaders, ...rateHeaders, 'Cache-Control': 'no-store' },
      );
    }
  };
}

export function createSearchServer(options) {
  return http.createServer(createSearchHandler(options));
}

function parseCliArgs(argv) {
  let host = '127.0.0.1';
  let port = 8787;
  let storePath = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--host' && argv[i + 1]) {
      host = argv[++i];
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) port = parsed;
    } else if (arg === '--store' && argv[i + 1]) {
      storePath = argv[++i];
    }
  }
  return { host, port, storePath };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { host, port, storePath } = parseCliArgs(process.argv.slice(2));
  const store = createMemoryJobStore({ filePath: storePath });
  store
    .load()
    .then(() => {
      const server = createSearchServer({ store });
      server.listen(port, host, () => {
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        console.log(`AshbyFilter Search API listening on http://${host}:${boundPort}`);
      });
    })
    .catch(err => {
      console.error('Failed to start Search API:', err?.message || err);
      process.exit(1);
    });
}
