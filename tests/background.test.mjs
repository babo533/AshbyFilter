import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boardCacheKey,
  boardExperience,
  resolveScanBoards,
} from '../src/background.mjs';
import { createProviderRegistry } from '../src/providers/registry.mjs';

const SAMPLE_JOB = {
  id: '7458d4e9-da2e-47bd-98cb-adfda43d42b2',
  title: 'Software Engineer',
  location: 'San Francisco, CA',
  secondaryLocations: [],
  isRemote: false,
  workplaceType: 'Hybrid',
  department: 'Engineering',
  employmentType: 'FullTime',
  jobUrl: 'https://jobs.ashbyhq.com/Linear/7458d4e9-da2e-47bd-98cb-adfda43d42b2',
  description: '3+ years of experience with TypeScript and React.',
};

function makeAdapter(id, host, fetchListedJobs) {
  return {
    id,
    label: id.toUpperCase(),
    hosts: [host],
    boardUrlPattern: new RegExp(`^https://${host.replace(/\./g, '\\.')}/([a-z0-9][a-z0-9._-]{0,99})/?$`, 'i'),
    boardFromUrl(url) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== host) return null;
        const m = parsed.pathname.match(/^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i);
        return m ? m[1] : null;
      } catch {
        return null;
      }
    },
    routeFromUrl() {
      return null;
    },
    apiUrl(board) {
      return `https://${host}/api/${encodeURIComponent(board)}`;
    },
    listedJobs() {
      return [];
    },
    fetchListedJobs,
  };
}

test('boardExperience catches synchronous throws from non-async adapters and cleans up pending', async () => {
  let calls = 0;
  const registry = createProviderRegistry([
    makeAdapter('sync-ats', 'sync.example.com', board => {
      calls += 1;
      if (calls === 1) {
        throw new Error(`Sync failure for ${board}`);
      }
      return [SAMPLE_JOB];
    }),
  ]);

  const cacheMap = new Map();
  const pendingMap = new Map();

  // First call throws synchronously inside non-async fetchListedJobs: must return a rejected Promise
  const firstPromise = boardExperience('Linear', {
    skipPersist: true,
    providerId: 'sync-ats',
    resolveProvider: registry.getProvider,
    cacheMap,
    pendingMap,
  });

  assert.equal(pendingMap.has(boardCacheKey('sync-ats', 'Linear')), true);
  await assert.rejects(firstPromise, /Sync failure for Linear/);

  // Pending entry must be cleaned up (no leaked promise) and cache must not store failed result
  assert.equal(pendingMap.size, 0);
  assert.equal(cacheMap.size, 0);

  // Subsequent call must execute fresh and succeed cleanly
  const jobs = await boardExperience('Linear', {
    skipPersist: true,
    providerId: 'sync-ats',
    resolveProvider: registry.getProvider,
    cacheMap,
    pendingMap,
  });
  assert.equal(calls, 2);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, SAMPLE_JOB.id);
  assert.equal(pendingMap.size, 0);
  assert.equal(cacheMap.has('sync-ats:linear'), true);
});

test('boardExperience deduplicates concurrent requests, isolates provider cache namespaces, and rejects unsupported providers', async () => {
  let greenCalls = 0;
  let leverCalls = 0;
  const registry = createProviderRegistry([
    makeAdapter('greenhouse', 'boards.greenhouse.io', async () => {
      greenCalls += 1;
      await new Promise(resolve => setTimeout(resolve, 10));
      return [{ ...SAMPLE_JOB, title: 'GH Engineer' }];
    }),
    makeAdapter('lever', 'jobs.lever.co', async () => {
      leverCalls += 1;
      return [{ ...SAMPLE_JOB, title: 'Lever Engineer' }];
    }),
  ]);

  const cacheMap = new Map();
  const pendingMap = new Map();

  const [a, b] = await Promise.all([
    boardExperience('Stripe', {
      skipPersist: true,
      providerId: 'greenhouse',
      resolveProvider: registry.getProvider,
      cacheMap,
      pendingMap,
    }),
    boardExperience('stripe', {
      skipPersist: true,
      providerId: 'greenhouse',
      resolveProvider: registry.getProvider,
      cacheMap,
      pendingMap,
    }),
  ]);
  assert.equal(greenCalls, 1);
  assert.equal(a[0].title, 'GH Engineer');
  assert.equal(b[0].title, 'GH Engineer');
  assert.equal(pendingMap.size, 0);

  // Same slug on another provider uses a distinct namespaced cache key
  const leverJobs = await boardExperience('Stripe', {
    skipPersist: true,
    providerId: 'lever',
    resolveProvider: registry.getProvider,
    cacheMap,
    pendingMap,
  });
  assert.equal(leverCalls, 1);
  assert.equal(leverJobs[0].title, 'Lever Engineer');
  assert.equal(cacheMap.has('greenhouse:stripe'), true);
  assert.equal(cacheMap.has('lever:stripe'), true);

  // Unsupported provider rejects cleanly
  await assert.rejects(
    boardExperience('Stripe', {
      skipPersist: true,
      providerId: 'unknown-ats',
      resolveProvider: registry.getProvider,
      cacheMap,
      pendingMap,
    }),
    /Unsupported ATS provider: unknown-ats/,
  );
});

test('resolveScanBoards deduplicates slugs case-insensitively across raw slugs and full URLs while preserving first-seen casing and order', () => {
  const resolved = resolveScanBoards([
    '  Linear  ',
    'linear',
    'https://jobs.ashbyhq.com/LINEAR/',
    'https://jobs.ashbyhq.com/OpenAI?source=nav',
    'openai',
    'OPENAI',
    'https://jobs.ashbyhq.com/Anthropic',
    'https://jobs.ashbyhq.com/anthropic/',
    'cal.com',
    'https://jobs.ashbyhq.com/CAL.COM',
  ]);

  assert.deepEqual(resolved, ['Linear', 'OpenAI', 'Anthropic', 'cal.com']);
});

test('resolveScanBoards filters invalid/unsafe entries and applies maxBoards cap after deduplication', () => {
  const resolved = resolveScanBoards(
    [
      null,
      undefined,
      123,
      true,
      '',
      '   ',
      'http://jobs.ashbyhq.com/insecure',
      'https://evil.com/spoof',
      'https://jobs.ashbyhq.com.evil.com/spoof',
      'https://jobs.ashbyhq.com/Linear/7458d4e9-da2e-47bd-98cb-adfda43d42b2',
      '../etc',
      'FirstBoard',
      'firstboard',
      'https://jobs.ashbyhq.com/FIRSTBOARD/',
      'SecondBoard',
      'ThirdBoard',
    ],
    undefined,
    2,
  );

  // Duplicates of FirstBoard must not consume quota before SecondBoard is included
  assert.deepEqual(resolved, ['FirstBoard', 'SecondBoard']);
  assert.deepEqual(resolveScanBoards('not-an-array'), []);
});
