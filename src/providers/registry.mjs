import { ashbyProvider } from './ashby.mjs';
import { greenhouseProvider } from './greenhouse.mjs';
import { leverProvider } from './lever.mjs';

export const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;
export const MAX_URL_LENGTH = 2048;

const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const MAX_HOST_LENGTH = 253;
const MAX_LABEL_LENGTH = 64;

function parseSafeHttpsUrl(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port !== '') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createProviderRegistry(initialProviders = []) {
  if (!Array.isArray(initialProviders)) {
    throw new TypeError('initialProviders must be an array');
  }

  const providersById = new Map();
  const hostToProvider = new Map();

  function registerProvider(provider) {
    if (!provider || typeof provider !== 'object' || Array.isArray(provider)) {
      throw new TypeError('Provider must be a non-null object');
    }

    const id = provider.id;
    const rawLabel = provider.label;
    const rawHosts = provider.hosts;
    const boardUrlPattern = provider.boardUrlPattern;
    const boardFromUrl = provider.boardFromUrl;
    const routeFromUrl = provider.routeFromUrl;
    const apiUrl = provider.apiUrl;
    const listedJobs = provider.listedJobs;
    const fetchListedJobs = provider.fetchListedJobs;

    if (typeof id !== 'string') {
      throw new TypeError('Provider id must be a string');
    }
    if (!PROVIDER_ID_PATTERN.test(id)) {
      throw new Error(`Invalid provider id: ${id}`);
    }
    if (providersById.has(id)) {
      throw new Error(`Provider already registered: ${id}`);
    }

    if (typeof rawLabel !== 'string') {
      throw new TypeError('Provider label must be a string');
    }
    const label = rawLabel.trim();
    if (!label || label.length > MAX_LABEL_LENGTH) {
      throw new Error('Provider label must be a non-empty string up to 64 characters');
    }

    if (!Array.isArray(rawHosts)) {
      throw new TypeError('Provider hosts must be an array');
    }
    if (rawHosts.length === 0) {
      throw new Error('Provider hosts must be a non-empty array');
    }

    const validatedHosts = [];
    const seenHosts = new Set();
    for (const host of rawHosts) {
      if (typeof host !== 'string') {
        throw new TypeError('Provider host must be a string');
      }
      if (host.length > MAX_HOST_LENGTH || !HOST_PATTERN.test(host)) {
        throw new Error(`Invalid provider host: ${host}`);
      }
      if (seenHosts.has(host)) {
        throw new Error(`Duplicate host in provider "${id}": ${host}`);
      }
      if (hostToProvider.has(host)) {
        throw new Error(`Host already registered: ${host}`);
      }
      seenHosts.add(host);
      validatedHosts.push(host);
    }

    if (!(boardUrlPattern instanceof RegExp)) {
      throw new TypeError('Provider boardUrlPattern must be a RegExp');
    }
    if (typeof boardFromUrl !== 'function') {
      throw new TypeError('Provider boardFromUrl must be a function');
    }
    if (typeof routeFromUrl !== 'function') {
      throw new TypeError('Provider routeFromUrl must be a function');
    }
    if (typeof apiUrl !== 'function') {
      throw new TypeError('Provider apiUrl must be a function');
    }
    if (typeof listedJobs !== 'function') {
      throw new TypeError('Provider listedJobs must be a function');
    }
    if (fetchListedJobs !== undefined && typeof fetchListedJobs !== 'function') {
      throw new TypeError('Provider fetchListedJobs must be a function when provided');
    }

    const descriptor = {
      id,
      label,
      hosts: Object.freeze(validatedHosts),
      boardUrlPattern,
      boardFromUrl,
      routeFromUrl,
      apiUrl,
      listedJobs,
    };
    if (fetchListedJobs !== undefined) {
      descriptor.fetchListedJobs = fetchListedJobs;
    }

    const frozen = Object.freeze(descriptor);
    providersById.set(id, frozen);
    for (const host of validatedHosts) {
      hostToProvider.set(host, frozen);
    }
    return frozen;
  }

  function getProvider(id) {
    if (typeof id !== 'string') return null;
    const key = id.trim().toLowerCase();
    if (!key) return null;
    return providersById.get(key) ?? null;
  }

  function listProviders() {
    return Object.freeze([...providersById.values()]);
  }

  function detectProviderFromUrl(url) {
    const parsed = parseSafeHttpsUrl(url);
    if (!parsed) return null;
    return hostToProvider.get(parsed.hostname.toLowerCase()) ?? null;
  }

  function routeFromAnyUrl(url) {
    const provider = detectProviderFromUrl(url);
    if (!provider) return null;

    let rawRoute;
    try {
      rawRoute = provider.routeFromUrl(url);
    } catch {
      return null;
    }

    if (!rawRoute || typeof rawRoute !== 'object' || Array.isArray(rawRoute)) {
      return null;
    }

    let kind;
    let board;
    let jobId;
    try {
      kind = rawRoute.kind;
      board = rawRoute.board;
      jobId = rawRoute.jobId;
    } catch {
      return null;
    }

    if (kind !== 'board' && kind !== 'job') return null;
    if (typeof board !== 'string' || board.trim().length === 0) return null;

    if (kind === 'board') {
      if (jobId !== null) return null;
    } else if (typeof jobId !== 'string' || jobId.trim().length === 0) {
      return null;
    }

    return {
      providerId: provider.id,
      kind,
      board,
      jobId,
    };
  }

  for (const provider of initialProviders) {
    registerProvider(provider);
  }

  return Object.freeze({
    registerProvider,
    getProvider,
    listProviders,
    detectProviderFromUrl,
    routeFromAnyUrl,
  });
}

const defaultRegistry = createProviderRegistry([ashbyProvider, greenhouseProvider, leverProvider]);

export const registerProvider = defaultRegistry.registerProvider;
export const getProvider = defaultRegistry.getProvider;
export const listProviders = defaultRegistry.listProviders;
export const detectProviderFromUrl = defaultRegistry.detectProviderFromUrl;
export const routeFromAnyUrl = defaultRegistry.routeFromAnyUrl;
