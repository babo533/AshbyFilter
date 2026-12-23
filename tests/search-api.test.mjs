import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { queryRemoteSearchApi } from '../src/core/catalog.mjs';
import {
  DEFAULT_INGEST_TIMEOUT_MS,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_MAX_RETRIES,
  createMemoryJobStore,
  ingestBoards,
  roleCompositeKey,
} from '../server/ingest.mjs';
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_REQUEST_URL_LENGTH,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_OFFSET,
  createRateLimiter,
  createSearchServer,
  parseSearchParams,
} from '../server/search-api.mjs';

const ASHBY_JOB_1 = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const ASHBY_JOB_2 = '1805cb44-ab61-409b-8409-8d9067032d40';
const LEVER_JOB_1 = 'a1b2c3d4-e5f6-4789-abcd-1234567890ab';
const LEVER_JOB_2 = 'b2c3d4e5-f6a7-4890-bcde-2345678901bc';

function makeJsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function sampleAshbyPayload() {
  return {
    jobs: [
      {
        title: 'Senior Backend Engineer',
        location: 'Palo Alto, CA',
        secondaryLocations: [{ location: 'Remote - US' }],
        isRemote: true,
        workplaceType: 'Hybrid',
        department: 'Engineering',
        employmentType: 'FullTime',
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/linear/${ASHBY_JOB_1}`,
        descriptionPlain: 'Requirements:\n4+ years of experience with TypeScript, PostgreSQL, and Node.js.',
      },
      {
        title: 'Product Designer',
        location: 'New York, NY',
        secondaryLocations: [],
        isRemote: false,
        workplaceType: 'OnSite',
        department: 'Design',
        employmentType: 'FullTime',
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/linear/${ASHBY_JOB_2}`,
        descriptionPlain: 'Requirements:\n2+ years of experience designing software in Figma.',
      },
    ],
  };
}

function sampleGreenhousePayload() {
  return {
    jobs: [
      {
        id: 4429103007,
        title: 'Staff Infrastructure Engineer',
        absolute_url: 'https://job-boards.greenhouse.io/stripe/jobs/4429103007',
        location: { name: 'Remote - US' },
        offices: [{ name: 'Remote - US' }, { name: 'Seattle, WA' }],
        departments: [{ name: 'Infrastructure' }],
        metadata: [{ name: 'Employment Type', value: 'Full-time' }],
        content:
          '&lt;h2&gt;Qualifications&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;6+ years of production Go and Kubernetes experience&lt;/li&gt;&lt;/ul&gt;',
      },
      {
        id: 4429103008,
        title: 'Frontend Software Engineer',
        absolute_url: 'https://boards.greenhouse.io/stripe/jobs/4429103008',
        location: { name: 'San Francisco, CA' },
        offices: [{ name: 'San Francisco, CA' }],
        departments: [{ name: 'Web Platform' }],
        content:
          '&lt;p&gt;2-4 years of experience building React and TypeScript applications.&lt;/p&gt;',
      },
    ],
  };
}

function sampleLeverPayload() {
  return [
    {
      id: LEVER_JOB_1,
      text: 'Applied AI Engineer',
      hostedUrl: `https://jobs.eu.lever.co/mistral/${LEVER_JOB_1}`,
      workplaceType: 'hybrid',
      categories: {
        location: 'Paris, France',
        allLocations: ['Paris, France', 'London, UK'],
        department: 'AI Research',
        commitment: 'Full-time',
      },
      descriptionPlain: 'Build LLM inference pipelines.',
      lists: [
        {
          text: 'Requirements',
          content: '<li>3-5 years of Python and PyTorch experience</li>',
        },
      ],
    },
    {
      id: LEVER_JOB_2,
      text: 'Enterprise Account Executive',
      hostedUrl: `https://jobs.lever.co/mistral/${LEVER_JOB_2}`,
      workplaceType: 'onsite',
      categories: {
        location: 'New York, NY',
        department: 'Sales',
        commitment: 'Full-time',
      },
      descriptionPlain: '5+ years of enterprise SaaS sales experience.',
      lists: [],
    },
  ];
}

function makeMultiAtsFetch(overrides = {}) {
  const payloads = {
    'https://api.ashbyhq.com/posting-api/job-board/linear': () => makeJsonResponse(sampleAshbyPayload()),
    'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true': () =>
      makeJsonResponse(sampleGreenhousePayload()),
    'https://api.lever.co/v0/postings/mistral?mode=json': () => makeJsonResponse(sampleLeverPayload()),
    ...overrides,
  };
  return async url => {
    const handler = payloads[url];
    if (!handler) return makeJsonResponse({ error: 'Not found' }, { status: 404 });
    return handler(url);
  };
}

async function startTestServer(options) {
  const server = createSearchServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    server,
    baseUrl,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

test('1. Multi-ATS ingestion & idempotency enriches via src/core/, prunes removed roles, and preserves board on failure', async () => {
  assert.equal(DEFAULT_INGEST_TIMEOUT_MS, 12_000);
  assert.equal(DEFAULT_MAX_RESPONSE_BYTES, 32 * 1024 * 1024);
  assert.equal(DEFAULT_MAX_RETRIES, 2);
  assert.equal(roleCompositeKey('Ashby', 'Linear', ' 123 '), 'ashby:linear:123');

  const store = createMemoryJobStore({ now: () => '2026-12-23T12:00:00.000Z' });
  const boards = [
    { ats: 'ashby', slug: 'linear', name: 'Linear' },
    { ats: 'greenhouse', slug: 'stripe', name: 'Stripe' },
    { ats: 'lever', slug: 'mistral', name: 'Mistral AI' },
  ];

  const first = await ingestBoards({
    boards,
    store,
    fetchImpl: makeMultiAtsFetch(),
    sleepImpl: async () => {},
    now: () => '2026-12-23T12:00:00.000Z',
  });

  assert.equal(first.ok, true);
  assert.equal(first.succeededBoards, 3);
  assert.equal(first.failedBoards, 0);
  assert.equal(first.totalRoles, 6);
  assert.equal(first.upserted, 6);
  assert.equal(first.removed, 0);

  const stats1 = await store.stats();
  assert.equal(stats1.totalRoles, 6);
  assert.equal(stats1.totalBoards, 3);
  assert.deepEqual(stats1.byAts, {
    ashby: { boards: 1, roles: 2 },
    greenhouse: { boards: 1, roles: 2 },
    lever: { boards: 1, roles: 2 },
  });

  // Verify enrichment from untouched src/core/experience.mjs & src/core/skills.mjs
  const ghSearch = await store.search({ ats: ['greenhouse'], board: 'stripe', limit: 20, offset: 0 });
  const infra = ghSearch.roles.find(r => r.id === '4429103007');
  assert.equal(infra.experience.minimum, 6);
  assert.ok(infra.jdKeywords.includes('Kubernetes'));

  // Re-ingesting the exact same payloads must be 100% idempotent (zero duplicates)
  const second = await ingestBoards({
    boards,
    store,
    fetchImpl: makeMultiAtsFetch(),
    sleepImpl: async () => {},
  });
  assert.equal(second.totalRoles, 6);
  assert.equal(second.removed, 0);
  assert.equal((await store.stats()).totalRoles, 6);

  // Removing 1 role from Ashby prunes only that role, while failing Lever preserves its 2 prior roles
  const ashbyTrimmed = { jobs: [sampleAshbyPayload().jobs[0]] };
  const third = await ingestBoards({
    boards: [
      { ats: 'ashby', slug: 'linear', name: 'Linear' },
      { ats: 'lever', slug: 'mistral', name: 'Mistral AI' },
    ],
    store,
    fetchImpl: makeMultiAtsFetch({
      'https://api.ashbyhq.com/posting-api/job-board/linear': () => makeJsonResponse(ashbyTrimmed),
      'https://api.lever.co/v0/postings/mistral?mode=json': () => makeJsonResponse({ err: 'down' }, { status: 503 }),
    }),
    maxRetries: 0,
    sleepImpl: async () => {},
  });

  assert.equal(third.succeededBoards, 1);
  assert.equal(third.failedBoards, 1);
  assert.equal(third.removed, 1);
  assert.equal(third.errors[0].code, 'HTTP_ERROR');
  assert.equal(third.errors[0].status, 503);

  const statsAfter = await store.stats();
  assert.equal(statsAfter.totalRoles, 5); // 1 Ashby + 2 Greenhouse + 2 preserved Lever
  assert.equal(statsAfter.byAts.lever.roles, 2);
});

test('2. Ingestion retries 429/503 with exponential backoff, skips retry on 404, and enforces maxBytes cap', async () => {
  const store = createMemoryJobStore();
  const sleepCalls = [];
  const attemptCounts = { gh: 0, ashby: 0, lever: 0, oversize: 0 };

  const fetchImpl = async url => {
    if (url.includes('greenhouse')) {
      attemptCounts.gh += 1;
      if (attemptCounts.gh === 1) {
        return makeJsonResponse({ err: 'rate limited' }, { status: 429, headers: { 'retry-after': '1' } });
      }
      if (attemptCounts.gh === 2) {
        return makeJsonResponse({ err: 'unavailable' }, { status: 503 });
      }
      return makeJsonResponse(sampleGreenhousePayload());
    }
    if (url.includes('ashby')) {
      attemptCounts.ashby += 1;
      return makeJsonResponse({ err: 'not found' }, { status: 404 });
    }
    if (url.includes('lever') && url.includes('oversize')) {
      attemptCounts.oversize += 1;
      return makeJsonResponse('x'.repeat(500));
    }
    attemptCounts.lever += 1;
    throw new Error('ECONNRESET');
  };

  const summary = await ingestBoards({
    boards: [
      { ats: 'greenhouse', slug: 'stripe', name: 'Stripe' },
      { ats: 'ashby', slug: 'missing-board', name: 'Missing' },
      { ats: 'lever', slug: 'oversize', name: 'Oversize' },
      { ats: 'lever', slug: 'flaky', name: 'Flaky' },
      { ats: 'workday', slug: 'unknown', name: 'Unknown' },
      { ats: 'ashby', slug: '../bad', name: 'Bad' },
    ],
    store,
    fetchImpl,
    concurrency: 1,
    maxBytes: 1000,
    maxRetries: 2,
    retryBaseDelayMs: 250,
    sleepImpl: async ms => {
      sleepCalls.push(ms);
    },
  });

  // Greenhouse succeeded on 3rd attempt (Retry-After: 1s = 1000ms, then 503 backoff 250 * 2^1 = 500ms)
  assert.equal(attemptCounts.gh, 3);
  assert.equal(summary.succeededBoards, 1);
  // 404 must NOT retry
  assert.equal(attemptCounts.ashby, 1);
  // Network error retried maxRetries times (3 total attempts)
  assert.equal(attemptCounts.lever, 3);
  assert.deepEqual(sleepCalls, [1000, 500, 250, 500]);

  const bySlug = new Map(summary.errors.map(e => [e.slug, e]));
  assert.equal(bySlug.get('missing-board').code, 'HTTP_ERROR');
  assert.equal(bySlug.get('missing-board').status, 404);
  assert.equal(bySlug.get('flaky').code, 'FETCH_ERROR');
  assert.equal(bySlug.get('unknown').code, 'UNKNOWN_PROVIDER');
  assert.equal(bySlug.get('../bad').code, 'INVALID_SLUG');

  // Strict maxBytes rejection with zero retries
  const smallStore = createMemoryJobStore();
  let oversizeCalls = 0;
  const oversizeSummary = await ingestBoards({
    boards: [{ ats: 'lever', slug: 'huge', name: 'Huge' }],
    store: smallStore,
    fetchImpl: async () => {
      oversizeCalls += 1;
      return makeJsonResponse(sampleLeverPayload());
    },
    maxBytes: 64,
    maxRetries: 2,
    sleepImpl: async () => {},
  });
  assert.equal(oversizeCalls, 1);
  assert.equal(oversizeSummary.errors[0].code, 'RESPONSE_TOO_LARGE');
});

test('3. Snapshot persistence flushes atomically and reloads cleanly into a fresh store', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-store-'));
  const snapshotPath = path.join(tmpDir, 'catalog.json');
  try {
    const store1 = createMemoryJobStore({ filePath: snapshotPath });
    // ENOENT load is treated as empty store
    await store1.load();
    assert.equal((await store1.stats()).totalRoles, 0);

    await ingestBoards({
      boards: [
        { ats: 'ashby', slug: 'linear', name: 'Linear' },
        { ats: 'greenhouse', slug: 'stripe', name: 'Stripe' },
      ],
      store: store1,
      fetchImpl: makeMultiAtsFetch(),
      sleepImpl: async () => {},
    });

    const store2 = createMemoryJobStore({ filePath: snapshotPath });
    await store2.load();
    assert.deepEqual(await store2.stats(), await store1.stats());
    assert.deepEqual(await store2.listBoards(), await store1.listBoards());

    // Corrupted JSON throws explicitly
    await writeFile(snapshotPath, '{not-valid-json', 'utf8');
    const store3 = createMemoryJobStore({ filePath: snapshotPath });
    await assert.rejects(() => store3.load(), SyntaxError);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('4-7. HTTP endpoints (/v1/health, /v1/boards, /v1/jobs/search), filtering parity, pagination, and strict error contracts', async () => {
  assert.equal(MAX_SEARCH_LIMIT, 250);
  assert.equal(DEFAULT_SEARCH_LIMIT, 120);
  assert.equal(MAX_SEARCH_OFFSET, 100_000);
  assert.equal(MAX_REQUEST_URL_LENGTH, 2048);

  const store = createMemoryJobStore({ now: () => '2026-12-23T15:00:00.000Z' });
  await ingestBoards({
    boards: [
      { ats: 'ashby', slug: 'linear', name: 'Linear' },
      { ats: 'greenhouse', slug: 'stripe', name: 'Stripe' },
      { ats: 'lever', slug: 'mistral', name: 'Mistral AI' },
    ],
    store,
    fetchImpl: makeMultiAtsFetch(),
    sleepImpl: async () => {},
    now: () => '2026-12-23T15:00:00.000Z',
  });

  const srv = await startTestServer({ store, rateLimit: null, version: '1.0.0' });
  try {
    // 4. Health & Boards
    const healthRes = await fetch(`${srv.baseUrl}/v1/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'ashbyfilter-search-api');
    assert.equal(health.version, '1.0.0');
    assert.equal(health.totalRoles, 6);
    assert.equal(health.totalBoards, 3);

    const boardsRes = await fetch(`${srv.baseUrl}/v1/boards?ats=greenhouse`);
    assert.equal(boardsRes.status, 200);
    assert.equal(boardsRes.headers.get('cache-control'), 'public, max-age=30');
    const boardsData = await boardsRes.json();
    assert.equal(boardsData.total, 1);
    assert.equal(boardsData.boards[0].ats, 'greenhouse');
    assert.equal(boardsData.boards[0].boardKey, 'stripe');

    // 5. Filtering parity (Bay Area alias, workMode, YOE range, skills, targetRoles, q, ats, board)
    const sfRes = await fetch(`${srv.baseUrl}/v1/jobs/search?locations=San+Francisco`);
    const sfData = await sfRes.json();
    // Matches both Palo Alto (Bay Area alias on Linear) and San Francisco (Stripe)
    assert.equal(sfData.total, 2);
    assert.deepEqual(
      sfData.roles.map(r => r.boardKey).sort(),
      ['linear', 'stripe'],
    );

    const remoteRes = await fetch(`${srv.baseUrl}/v1/jobs/search?workMode=remote`);
    const remoteData = await remoteRes.json();
    assert.equal(remoteData.total, 2); // Linear Backend (isRemote) + Stripe Infra (Remote - US)

    const hybridRes = await fetch(`${srv.baseUrl}/v1/jobs/search?workMode=hybrid&ats=lever`);
    const hybridData = await hybridRes.json();
    assert.equal(hybridData.total, 1);
    assert.equal(hybridData.roles[0].title, 'Applied AI Engineer');

    const onsiteRes = await fetch(`${srv.baseUrl}/v1/jobs/search?workMode=onsite`);
    const onsiteData = await onsiteRes.json();
    // Matches matchJobLocation() parity: all 4 non-remote roles with physical office locations
    assert.equal(onsiteData.total, 4);

    const yoeRes = await fetch(`${srv.baseUrl}/v1/jobs/search?minYears=3&maxYears=5`);
    const yoeData = await yoeRes.json();
    // Linear Backend (4+), Mistral Applied AI (3-5), Mistral AE (5+)
    assert.equal(yoeData.total, 3);

    const skillRoleRes = await fetch(
      `${srv.baseUrl}/v1/jobs/search?skills=TypeScript,PostgreSQL&targetRoles=Backend&q=engineer`,
    );
    const skillRoleData = await skillRoleRes.json();
    assert.equal(skillRoleData.total, 1);
    assert.equal(skillRoleData.roles[0].boardKey, 'linear');

    // 6. Deterministic pagination
    const allRes = await fetch(`${srv.baseUrl}/v1/jobs/search?limit=10&offset=0`);
    const allData = await allRes.json();
    const page1 = await (await fetch(`${srv.baseUrl}/v1/jobs/search?limit=2&offset=0`)).json();
    const page2 = await (await fetch(`${srv.baseUrl}/v1/jobs/search?limit=2&offset=2`)).json();
    const page3 = await (await fetch(`${srv.baseUrl}/v1/jobs/search?limit=2&offset=4`)).json();
    assert.equal(page1.total, 6);
    assert.equal(page2.total, 6);
    assert.equal(page3.total, 6);
    assert.deepEqual(
      [...page1.roles, ...page2.roles, ...page3.roles].map(r => `${r.ats}:${r.id}`),
      allData.roles.map(r => `${r.ats}:${r.id}`),
    );

    // 7. Strict validation & HTTP error contracts
    const badQueries = [
      'limit=0',
      'limit=251',
      'limit=abc',
      'offset=-1',
      'offset=100001',
      'ats=workday',
      'workMode=teleport',
      'minYears=6&maxYears=3',
      'maxYears=40',
      'board=../etc',
      `q=${'a'.repeat(121)}`,
    ];
    for (const qs of badQueries) {
      const res = await fetch(`${srv.baseUrl}/v1/jobs/search?${qs}`);
      assert.equal(res.status, 400, `Expected 400 for ?${qs}`);
      const body = await res.json();
      assert.equal(body.error.code, 'INVALID_PARAM');
    }

    // URL > 2048 chars -> 400 URL_TOO_LONG
    const longRes = await fetch(`${srv.baseUrl}/v1/jobs/search?extra=${'x'.repeat(MAX_REQUEST_URL_LENGTH)}`);
    assert.equal(longRes.status, 400);
    assert.equal((await longRes.json()).error.code, 'URL_TOO_LONG');

    // Unknown route -> 404 NOT_FOUND
    const notFound = await fetch(`${srv.baseUrl}/v1/unknown`);
    assert.equal(notFound.status, 404);
    assert.equal((await notFound.json()).error.code, 'NOT_FOUND');

    // POST -> 405 METHOD_NOT_ALLOWED
    const postRes = await fetch(`${srv.baseUrl}/v1/jobs/search`, { method: 'POST' });
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get('allow'), 'GET, OPTIONS');
    assert.equal((await postRes.json()).error.code, 'METHOD_NOT_ALLOWED');

    // OPTIONS -> 204 CORS preflight
    const optRes = await fetch(`${srv.baseUrl}/v1/jobs/search`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-methods'), 'GET, OPTIONS');

    // parseSearchParams ignores unknown query keys cleanly
    const parsed = parseSearchParams('q=rust&unknownKey=ignored&limit=10');
    assert.equal(parsed.q, 'rust');
    assert.equal(parsed.limit, 10);
  } finally {
    await srv.close();
  }

  // 500 INTERNAL_ERROR never leaks stack traces
  const brokenServer = await startTestServer({
    store: {
      async search() {
        throw new Error('Sensitive DB credential failure');
      },
      async listBoards() {
        return { total: 0, generatedAt: '', boards: [] };
      },
      async stats() {
        return { totalRoles: 0, totalBoards: 0, byAts: {}, updatedAt: null };
      },
    },
    rateLimit: null,
  });
  try {
    const errRes = await fetch(`${brokenServer.baseUrl}/v1/jobs/search`);
    assert.equal(errRes.status, 500);
    const body = await errRes.json();
    assert.equal(body.error.code, 'INTERNAL_ERROR');
    assert.equal(body.error.message.includes('Sensitive'), false);
  } finally {
    await brokenServer.close();
  }
});

test('8. Sliding-window rate limiter enforces maxRequests, emits Retry-After, skips OPTIONS, and recovers after windowMs', async () => {
  let currentMs = 1_000_000;
  const now = () => currentMs;

  // Direct unit check on createRateLimiter LRU eviction
  const limiter = createRateLimiter({ windowMs: 10_000, maxRequests: 2, maxTrackedIps: 2, now });
  assert.equal(limiter.check('1.1.1.1').allowed, true);
  assert.equal(limiter.check('2.2.2.2').allowed, true);
  assert.equal(limiter.check('3.3.3.3').allowed, true); // Evicts oldest IP cleanly

  const store = createMemoryJobStore();
  const srv = await startTestServer({
    store,
    rateLimit: { windowMs: 10_000, maxRequests: 2 },
    now,
  });

  try {
    const r1 = await fetch(`${srv.baseUrl}/v1/health`);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-ratelimit-limit'), '2');
    assert.equal(r1.headers.get('x-ratelimit-remaining'), '1');

    const r2 = await fetch(`${srv.baseUrl}/v1/health`);
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-ratelimit-remaining'), '0');

    // OPTIONS preflight is not rate limited
    const opt = await fetch(`${srv.baseUrl}/v1/jobs/search`, { method: 'OPTIONS' });
    assert.equal(opt.status, 204);

    // 3rd GET within window -> 429 RATE_LIMITED
    const r3 = await fetch(`${srv.baseUrl}/v1/health`);
    assert.equal(r3.status, 429);
    assert.equal(r3.headers.get('retry-after'), '10');
    assert.equal((await r3.json()).error.code, 'RATE_LIMITED');

    // Spoofed X-Forwarded-For must be ignored when trustProxy is false (default)
    const rSpoofed = await fetch(`${srv.baseUrl}/v1/health`, {
      headers: { 'X-Forwarded-For': '203.0.113.99' },
    });
    assert.equal(rSpoofed.status, 429);
    assert.equal((await rSpoofed.json()).error.code, 'RATE_LIMITED');

    // Advance clock past windowMs -> requests succeed again
    currentMs += 10_001;
    const r4 = await fetch(`${srv.baseUrl}/v1/health`);
    assert.equal(r4.status, 200);
    assert.equal(r4.headers.get('x-ratelimit-remaining'), '1');
  } finally {
    await srv.close();
  }
});

test('9. End-to-end integration with real queryRemoteSearchApi() in src/core/catalog.mjs over HTTP', async () => {
  const store = createMemoryJobStore({ now: () => '2026-12-23T16:00:00.000Z' });
  await ingestBoards({
    boards: [
      { ats: 'ashby', slug: 'linear', name: 'Linear' },
      { ats: 'greenhouse', slug: 'stripe', name: 'Stripe' },
      { ats: 'lever', slug: 'mistral', name: 'Mistral AI' },
    ],
    store,
    fetchImpl: makeMultiAtsFetch(),
    sleepImpl: async () => {},
    now: () => '2026-12-23T16:00:00.000Z',
  });

  const srv = await startTestServer({ store, rateLimit: null });
  try {
    const result = await queryRemoteSearchApi({
      apiBaseUrl: srv.baseUrl,
      query: 'engineer',
      locations: ['San Francisco'],
      maxYears: 5,
      skills: ['TypeScript'],
      ats: ['ashby', 'greenhouse'],
      limit: 50,
      offset: 0,
    });

    assert.equal(result.total, 2);
    assert.equal(result.generatedAt, '2026-12-23T16:00:00.000Z');
    assert.equal(result.roles.length, 2);
    assert.deepEqual(
      result.roles.map(r => r.ats).sort(),
      ['ashby', 'greenhouse'],
    );
    for (const role of result.roles) {
      assert.ok(/^https:\/\//.test(role.url));
      assert.ok(role.jdKeywords.includes('TypeScript'));
    }
  } finally {
    await srv.close();
  }
});

test('10. Store invariants: duplicate hydration never inflates board counts and upsertBoardRoles strictly scopes roles', async () => {
  const dupRole = {
    ats: 'greenhouse',
    boardKey: 'stripe',
    board: 'Stripe',
    id: '4429103007',
    title: 'Staff Infrastructure Engineer',
    url: 'https://boards.greenhouse.io/stripe/jobs/4429103007',
  };
  const hydratedStore = createMemoryJobStore({
    initialRoles: [dupRole, { ...dupRole }, { ...dupRole, title: 'Staff Infrastructure Engineer (Updated)' }],
  });

  const hStats = await hydratedStore.stats();
  const hBoards = await hydratedStore.listBoards();
  const sumBoardCounts = hBoards.boards.reduce((acc, b) => acc + b.roleCount, 0);
  assert.equal(hStats.totalRoles, 1);
  assert.equal(sumBoardCounts, hStats.totalRoles);
  assert.equal(hStats.byAts.greenhouse.roles, 1);

  // upsertBoardRoles must override mismatched raw.ats / raw.boardKey so no cross-board orphans can leak
  const scopedStore = createMemoryJobStore();
  await scopedStore.upsertBoardRoles('greenhouse', 'stripe', 'Stripe', [
    {
      ats: 'lever',
      boardKey: 'other-company',
      board: 'Other Company',
      id: '9001',
      title: 'Backend Engineer',
      url: 'https://boards.greenhouse.io/stripe/jobs/9001',
    },
    null,
    'not-an-object',
  ]);

  const afterUpsert = await scopedStore.search({ limit: 10, offset: 0 });
  assert.equal(afterUpsert.total, 1);
  assert.equal(afterUpsert.roles[0].ats, 'greenhouse');
  assert.equal(afterUpsert.roles[0].boardKey, 'stripe');
  assert.equal(afterUpsert.roles[0].board, 'Stripe');

  // Reconciling with empty list must cleanly remove the role with zero orphans left behind
  const reconcile = await scopedStore.upsertBoardRoles('greenhouse', 'stripe', 'Stripe', []);
  assert.equal(reconcile.removed, 1);
  assert.equal(reconcile.totalForBoard, 0);
  const afterClear = await scopedStore.stats();
  assert.equal(afterClear.totalRoles, 0);
  assert.equal(afterClear.totalBoards, 0);
});
