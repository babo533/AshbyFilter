import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  extractAshbySlugsFromText,
  generateSlugCandidates,
  isValidBoardSlug,
  normalizeBoardSlug,
  parseUserCandidateList,
} from '../src/discovery/slugs.mjs';
import { CURATED_SEED_SLUGS } from '../src/discovery/seeds.mjs';
import {
  discoverFromCuratedSeeds,
  discoverFromHnAlgolia,
  discoverFromUserInputs,
  discoverFromYcHiring,
  mergeCandidates,
} from '../src/discovery/sources.mjs';
import { validateBoard, validateBoardsBatch } from '../src/discovery/validator.mjs';
import {
  DEFAULT_TTL_MS,
  REGISTRY_SCHEMA_VERSION,
  createEmptyRegistry,
  isRecordFresh,
  loadRegistry,
  rankBoards,
  saveRegistry,
  upsertBoardRecords,
} from '../src/discovery/registry.mjs';
import { runDiscoveryCli } from '../src/cli/discover.mjs';

const UUID_1 = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const UUID_2 = '1805cb44-ab61-409b-8409-8d9067032d40';
const UUID_3 = 'a1b2c3d4-e5f6-4789-abcd-1234567890ef';

function makeStreamResponse(bodyObj, status = 200, headers = {}) {
  const text = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
  const bytes = new TextEncoder().encode(text);
  let cancelled = false;
  let sent = false;
  const body = new ReadableStream({
    pull(controller) {
      if (sent) {
        controller.close();
        return;
      }
      sent = true;
      controller.enqueue(bytes);
    },
    cancel() {
      cancelled = true;
    },
  });
  const lowerHeaders = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => lowerHeaders.get(name.toLowerCase()) ?? null },
    body,
    json: async () => JSON.parse(text),
    wasCancelled: () => cancelled,
  };
}

function makeAshbyJob(board, id, overrides = {}) {
  return {
    isListed: true,
    title: 'Software Engineer',
    location: 'San Francisco, CA',
    isRemote: false,
    workplaceType: 'Hybrid',
    department: 'Engineering',
    employmentType: 'FullTime',
    jobUrl: `https://jobs.ashbyhq.com/${board}/${id}`,
    descriptionPlain: '1-2 years of software engineering experience.',
    ...overrides,
  };
}

test('extractAshbySlugsFromText decodes HN HTML entities, filters reserved paths, and deduplicates', () => {
  const hnComment = `
    We're hiring! Apply at https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;My-Startup&#x2F;${UUID_1}
    or https://jobs.ashbyhq.com/my-startup?utm=hn
    Also ignore https://jobs.ashbyhq.com/embed/widget and https://jobs.ashbyhq.com/api/v1
    Check https://jobs.ashbyhq.com/tiny-ai-lab/
  `;
  assert.deepEqual(extractAshbySlugsFromText(hnComment), ['my-startup', 'tiny-ai-lab']);
});

test('generateSlugCandidates and parseUserCandidateList normalize names, domains, URLs, and CSV lists', () => {
  const fromCompany = generateSlugCandidates({
    name: 'Acme Robotics Labs, Inc.',
    website: 'https://www.acmerobotics.ai',
  });
  assert.ok(fromCompany.length <= 4);
  assert.ok(fromCompany.includes('acmerobotics'));
  assert.ok(fromCompany.every(isValidBoardSlug));

  const fromYc = generateSlugCandidates({ slug: 'circuit-hub', name: 'Circuit Hub' });
  assert.deepEqual(fromYc.slice(0, 2), ['circuit-hub', 'circuithub']);

  const parsed = parseUserCandidateList(`
    # comment line
    company,url
    https://jobs.ashbyhq.com/Vanta/${UUID_1}
    Linear
    Orbit Systems, Inc.
  `);
  const slugs = parsed.map(p => p.slug);
  assert.ok(slugs.includes('vanta'));
  assert.ok(slugs.includes('linear'));
  assert.ok(slugs.includes('orbit-systems'));
  assert.ok(!slugs.includes('company'));
  assert.ok(!slugs.includes('url'));
  assert.equal(normalizeBoardSlug('bad/slug'), null);
});

test('CURATED_SEED_SLUGS contains >= 120 unique valid board slugs', () => {
  assert.ok(CURATED_SEED_SLUGS.length >= 120, `Expected >=120 seeds, got ${CURATED_SEED_SLUGS.length}`);
  const unique = new Set(CURATED_SEED_SLUGS);
  assert.equal(unique.size, CURATED_SEED_SLUGS.length);
  for (const slug of CURATED_SEED_SLUGS) {
    assert.equal(isValidBoardSlug(slug), true, `Invalid seed slug: ${slug}`);
  }
  assert.equal(discoverFromCuratedSeeds().length, CURATED_SEED_SLUGS.length);
});

test('discoverFromHnAlgolia and discoverFromYcHiring parse public feeds, prioritize lean startups, and handle partial failures', async () => {
  const requestedUrls = [];
  const fetchImpl = async (url, init) => {
    assert.equal(init.credentials, 'omit');
    requestedUrls.push(url);

    if (url.includes('hn.algolia.com/api/v1/search_by_date')) {
      return makeStreamResponse({
        nbPages: 1,
        hits: [
          {
            objectID: '1001',
            story_title: 'Ask HN: Who is hiring?',
            created_at: '2026-01-01T00:00:00Z',
            comment_text: 'Hiring New Grads: https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;small-hn-co&#x2F;roles',
          },
        ],
      });
    }
    if (url.includes('hn.algolia.com/api/v1/search?')) {
      return makeStreamResponse('error', 503);
    }
    if (url.includes('yc-oss.github.io')) {
      return makeStreamResponse([
        { name: 'Giant Corp', slug: 'giant-corp', status: 'Active', isHiring: true, batch: 'S12', team_size: 2000, website: 'https://giant.com' },
        { name: 'Fresh Seed AI', slug: 'fresh-seed', status: 'Active', isHiring: true, batch: 'W25', team_size: 12, website: 'https://freshseed.ai' },
        { name: 'Paused Co', slug: 'paused-co', status: 'Inactive', isHiring: false, batch: 'W25', team_size: 5 },
      ]);
    }
    return makeStreamResponse({}, 404);
  };

  const warnings = [];
  const hnCandidates = await discoverFromHnAlgolia({ fetchImpl, maxPages: 2, onWarning: w => warnings.push(w) });
  assert.equal(hnCandidates.length, 1);
  assert.equal(hnCandidates[0].slug, 'small-hn-co');
  assert.equal(hnCandidates[0].discoverySource, 'hn_algolia');
  assert.ok(warnings.length >= 1, 'Expected partial failure warning from failing search endpoint');

  const ycCandidates = await discoverFromYcHiring({ fetchImpl, maxCompanies: 1, maxCandidatesPerCompany: 2 });
  assert.equal(ycCandidates[0].slug, 'fresh-seed', 'Should prioritize lean/recent startup over 2000-person giant');
  assert.equal(ycCandidates[0].sourceMeta.ycBatch, 'W25');

  const merged = mergeCandidates([
    hnCandidates,
    ycCandidates,
    discoverFromUserInputs(['https://jobs.ashbyhq.com/small-hn-co']),
  ]);
  const hnMerged = merged.find(c => c.slug === 'small-hn-co');
  assert.deepEqual(hnMerged.discoverySources, ['hn_algolia', 'user_list']);
});

test('validateBoardsBatch enforces concurrency hard cap <= 10, retries 429 with Retry-After, handles 404/5xx, and indexes entry-level jobs', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const attempts = new Map();
  const sleepDelays = [];

  const fetchImpl = async (url, init) => {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);

    await new Promise(resolve => setTimeout(resolve, 8));
    const slug = decodeURIComponent(url.split('/').pop());
    const count = (attempts.get(slug) ?? 0) + 1;
    attempts.set(slug, count);

    try {
      if (slug === 'rate-recovered') {
        if (count === 1) return makeStreamResponse('Too Many Requests', 429, { 'Retry-After': '1' });
        return makeStreamResponse({
          jobs: [
            makeAshbyJob(slug, UUID_1, { title: 'Associate Product Manager', department: 'Product', isRemote: true, workplaceType: 'Remote' }),
            makeAshbyJob(slug, UUID_2, { title: 'New Grad Software Engineer', department: 'Engineering', location: 'New York, NY' }),
            makeAshbyJob(slug, UUID_3, { title: 'Software Engineer Intern', employmentType: 'Intern', department: 'Engineering' }),
          ],
        });
      }
      if (slug === 'always-429') {
        return makeStreamResponse('Rate limited', 429, { 'Retry-After': '1' });
      }
      if (slug === 'missing-co') {
        return makeStreamResponse('Not Found', 404);
      }
      if (slug === 'broken-500') {
        return makeStreamResponse('Server Error', 500);
      }
      return makeStreamResponse({
        jobs: [makeAshbyJob(slug, UUID_1, { title: 'Senior Staff Engineer', descriptionPlain: '8+ years of experience' })],
      });
    } finally {
      inFlight -= 1;
    }
  };

  const candidates = [
    { slug: 'rate-recovered', discoverySources: ['hn_algolia'] },
    { slug: 'always-429', discoverySources: ['yc_hiring'] },
    { slug: 'missing-co', discoverySources: ['yc_hiring'] },
    { slug: 'broken-500', discoverySources: ['curated_seed'] },
    ...Array.from({ length: 12 }, (_, i) => ({ slug: `co-${i}`, discoverySources: ['curated_seed'] })),
  ];

  const results = await validateBoardsBatch(candidates, {
    concurrency: 50, // exceeds hard cap 10
    minDelayMs: 0,
    maxRetries: 2,
    baseBackoffMs: 50,
    maxBackoffMs: 2_000,
    sleepImpl: async ms => { sleepDelays.push(ms); },
    fetchImpl,
  });

  assert.ok(maxInFlight <= 10, `Expected maxInFlight <= 10, got ${maxInFlight}`);
  assert.equal(results.length, candidates.length);

  const recovered = results[0].record;
  assert.equal(recovered.status, 'active');
  assert.equal(recovered.jobCount, 3);
  assert.equal(recovered.entryLevelJobCount, 2);
  assert.equal(recovered.internJobCount, 1);
  assert.equal(recovered.remoteCount, 1);
  assert.equal(recovered.sampleEntryLevelTitles.length, 2);
  assert.ok(sleepDelays.includes(1000), 'Expected Retry-After: 1 to produce 1000ms backoff');

  assert.equal(results[1].record.status, 'rate_limited');
  assert.equal(attempts.get('always-429'), 3);

  assert.equal(results[2].record.status, 'not_found');
  assert.equal(attempts.get('missing-co'), 1, '404 must not retry');

  assert.equal(results[3].record.status, 'error');
  assert.equal(results[3].record.httpStatus, 500);

  // includeJobs: true returns normalized jobs alongside record
  const withJobs = await validateBoard('rate-recovered', {
    fetchImpl: async () => makeStreamResponse({ jobs: [makeAshbyJob('rate-recovered', UUID_1)] }),
    includeJobs: true,
  });
  assert.equal(withJobs.jobs.length, 1);
  assert.equal(withJobs.jobs[0].id, UUID_1);
});

test('registry atomic save/load, TTL freshness, and entry-level-first ranking over brand size', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-reg-'));
  const regPath = path.join(tmpDir, 'nested', 'boards.json');

  try {
    // Missing file returns empty registry
    const initial = await loadRegistry(regPath);
    assert.equal(initial.schemaVersion, REGISTRY_SCHEMA_VERSION);
    assert.deepEqual(initial.boards, {});

    const nowIso = new Date().toISOString();
    const staleIso = new Date(Date.now() - DEFAULT_TTL_MS.active - 60_000).toISOString();

    const updated = upsertBoardRecords(initial, [
      {
        slug: 'famous-brand',
        status: 'active',
        jobCount: 100,
        entryLevelJobCount: 0,
        internJobCount: 0,
        remoteCount: 10,
        roleFamilyCounts: { engineering: 80, product: 20 },
        discoverySources: ['curated_seed'],
        lastCheckedAt: nowIso,
      },
      {
        slug: 'hn-startup',
        status: 'active',
        jobCount: 12,
        entryLevelJobCount: 6,
        internJobCount: 1,
        remoteCount: 12,
        roleFamilyCounts: { engineering: 8, product: 4 },
        discoverySources: ['hn_algolia'],
        lastCheckedAt: nowIso,
      },
      {
        slug: 'yc-lean-startup',
        status: 'active',
        jobCount: 10,
        entryLevelJobCount: 6,
        internJobCount: 0,
        remoteCount: 10,
        roleFamilyCounts: { engineering: 10 },
        discoverySources: ['yc_hiring'],
        lastCheckedAt: staleIso,
      },
    ]);

    await saveRegistry(regPath, updated);
    const filesInDir = await fs.readdir(path.dirname(regPath));
    assert.deepEqual(filesInDir, ['boards.json'], 'No leftover .tmp files after atomic save');

    const reloaded = await loadRegistry(regPath);
    assert.equal(isRecordFresh(reloaded.boards['hn-startup']), true);
    assert.equal(isRecordFresh(reloaded.boards['yc-lean-startup']), false);

    // Entry-level ranking: startups with 6 entry-level jobs outrank famous brand with 100 total / 0 entry-level;
    // yc-lean-startup (6/10 = 0.60 ratio) outranks hn-startup (6/12 = 0.50 ratio) on tie!
    const ranked = rankBoards(reloaded);
    assert.deepEqual(
      ranked.map(b => b.slug),
      ['yc-lean-startup', 'hn-startup', 'famous-brand'],
    );

    // Role-family filter narrows to boards hiring product
    const productBoards = rankBoards(reloaded, { roleFamilies: ['product'] });
    assert.deepEqual(productBoards.map(b => b.slug), ['hn-startup', 'famous-brand']);

    // Corrupted JSON throws explicit error
    await fs.writeFile(regPath, '{broken json', 'utf8');
    await assert.rejects(() => loadRegistry(regPath), /Corrupted board registry JSON/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('discover CLI reuses fresh TTL cache without re-fetching unless --force is passed', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-cli-'));
  const regPath = path.join(tmpDir, 'registry.json');
  const urlsPath = path.join(tmpDir, 'urls.txt');

  try {
    await fs.writeFile(urlsPath, 'https://jobs.ashbyhq.com/tiny-cached-co\n', 'utf8');

    let ashbyFetchCalls = 0;
    const fetchImpl = async url => {
      if (url.includes('api.ashbyhq.com')) {
        ashbyFetchCalls += 1;
        return makeStreamResponse({
          jobs: [makeAshbyJob('tiny-cached-co', UUID_1, { title: 'Junior Software Engineer' })],
        });
      }
      return makeStreamResponse({}, 404);
    };

    // First run probes API
    const run1 = await runDiscoveryCli(
      ['--sources', '', '--urls-file', urlsPath, '--registry', regPath, '--json'],
      { fetchImpl, minDelayMs: 0 },
    );
    assert.equal(run1.exitCode, 0);
    assert.equal(ashbyFetchCalls, 1);
    assert.equal(run1.summary.probedNow, 1);
    assert.equal(run1.summary.reusedFromCache, 0);

    // Second run uses fresh cache -> 0 Ashby API fetches
    const run2 = await runDiscoveryCli(
      ['--sources', '', '--urls-file', urlsPath, '--registry', regPath, '--json'],
      { fetchImpl, minDelayMs: 0 },
    );
    assert.equal(ashbyFetchCalls, 1);
    assert.equal(run2.summary.probedNow, 0);
    assert.equal(run2.summary.reusedFromCache, 1);

    // Third run with --force re-fetches
    const run3 = await runDiscoveryCli(
      ['--sources', '', '--urls-file', urlsPath, '--registry', regPath, '--force', '--json'],
      { fetchImpl, minDelayMs: 0 },
    );
    assert.equal(ashbyFetchCalls, 2);
    assert.equal(run3.summary.probedNow, 1);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
