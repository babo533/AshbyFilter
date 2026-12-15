/**
 * Zero-dependency IndexedDB catalog cache for AshbyFilter.
 *
 * Replaces the 10 MB chrome.storage.local ceiling for job catalogs so
 * AshbyFilter Studio can cache 2,000–4,000+ companies (40k–50k+ roles)
 * locally with sub-100ms loads and 100% local resume privacy.
 *
 * Falls back cleanly to an in-memory Map store in Node / headless test
 * environments where indexedDB is unavailable.
 */

const DB_NAME = 'ashbyfilter_catalog_v1';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_SHARDS = 'shards';
const META_KEY = 'catalog';

function createMemoryCatalogStore() {
  let meta = null;
  const shards = new Map();

  return {
    backend: 'memory',
    async getMeta() {
      return meta;
    },
    async putMeta(nextMeta) {
      meta = nextMeta ? { ...nextMeta } : null;
    },
    async hasShard(shardId) {
      return shards.has(String(shardId));
    },
    async putShard(shardId, roles, updatedAt = new Date().toISOString()) {
      const list = Array.isArray(roles) ? roles : [];
      shards.set(String(shardId), {
        shardId: String(shardId),
        updatedAt,
        roleCount: list.length,
        roles: list,
      });
    },
    async getAllRoles() {
      const out = [];
      for (const entry of shards.values()) {
        if (Array.isArray(entry.roles)) out.push(...entry.roles);
      }
      return out;
    },
    async getStats() {
      let roleCount = 0;
      let approxBytes = 0;
      for (const entry of shards.values()) {
        roleCount += entry.roleCount || 0;
        approxBytes += JSON.stringify(entry.roles || []).length;
      }
      return {
        backend: 'memory',
        shardCount: shards.size,
        boardCount: meta?.totalBoards || 0,
        roleCount,
        approxBytes,
        generatedAt: meta?.generatedAt || null,
        syncedAt: meta?.syncedAt || null,
        sourceUrl: meta?.sourceUrl || '',
      };
    },
    async clear() {
      meta = null;
      shards.clear();
    },
  };
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SHARDS)) {
        db.createObjectStore(STORE_SHARDS, { keyPath: 'shardId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function txRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

export function createCatalogStore({ forceMemory = false } = {}) {
  if (forceMemory || typeof indexedDB === 'undefined') {
    return createMemoryCatalogStore();
  }

  let dbPromise = null;
  function getDb() {
    if (!dbPromise) {
      dbPromise = openDatabase().catch(err => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  }

  return {
    backend: 'indexeddb',

    async getMeta() {
      const db = await getDb();
      const tx = db.transaction(STORE_META, 'readonly');
      const rec = await txRequest(tx.objectStore(STORE_META).get(META_KEY));
      return rec?.value ?? null;
    },

    async putMeta(nextMeta) {
      const db = await getDb();
      const tx = db.transaction(STORE_META, 'readwrite');
      await txRequest(tx.objectStore(STORE_META).put({ key: META_KEY, value: nextMeta }));
    },

    async hasShard(shardId) {
      const db = await getDb();
      const tx = db.transaction(STORE_SHARDS, 'readonly');
      const rec = await txRequest(tx.objectStore(STORE_SHARDS).getKey(String(shardId)));
      return rec !== undefined;
    },

    async putShard(shardId, roles, updatedAt = new Date().toISOString()) {
      const list = Array.isArray(roles) ? roles : [];
      const approxBytes = new TextEncoder().encode(JSON.stringify(list)).length;
      const db = await getDb();
      const tx = db.transaction(STORE_SHARDS, 'readwrite');
      await txRequest(
        tx.objectStore(STORE_SHARDS).put({
          shardId: String(shardId),
          updatedAt,
          roleCount: list.length,
          approxBytes,
          roles: list,
        }),
      );
    },

    async getAllRoles() {
      const db = await getDb();
      const tx = db.transaction(STORE_SHARDS, 'readonly');
      const records = await txRequest(tx.objectStore(STORE_SHARDS).getAll());
      const out = [];
      for (const rec of records || []) {
        if (Array.isArray(rec?.roles)) {
          for (const role of rec.roles) out.push(role);
        }
      }
      return out;
    },

    async getStats() {
      const [meta, db] = await Promise.all([this.getMeta(), getDb()]);
      const tx = db.transaction(STORE_SHARDS, 'readonly');
      const records = await txRequest(tx.objectStore(STORE_SHARDS).getAll());
      let roleCount = 0;
      let approxBytes = 0;
      for (const rec of records || []) {
        roleCount += Number(rec?.roleCount) || (Array.isArray(rec?.roles) ? rec.roles.length : 0);
        approxBytes += Number(rec?.approxBytes) || 0;
      }
      return {
        backend: 'indexeddb',
        shardCount: (records || []).length,
        boardCount: Number(meta?.totalBoards) || 0,
        roleCount,
        approxBytes,
        generatedAt: meta?.generatedAt || null,
        syncedAt: meta?.syncedAt || null,
        sourceUrl: meta?.sourceUrl || '',
      };
    },

    async clear() {
      const db = await getDb();
      const tx = db.transaction([STORE_META, STORE_SHARDS], 'readwrite');
      await Promise.all([
        txRequest(tx.objectStore(STORE_META).clear()),
        txRequest(tx.objectStore(STORE_SHARDS).clear()),
      ]);
    },
  };
}
