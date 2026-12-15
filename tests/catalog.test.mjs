import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CATALOG_SHARDS,
  classifyRoleShard,
  normalizeCatalogEndpoint,
  normalizeCatalogRole,
  queryRemoteSearchApi,
  syncStaticCatalogFeed,
} from '../src/core/catalog.mjs';
import { createCatalogStore } from '../src/core/idb.mjs';
import {
  extractSlugFromAshbyUrl,
  mergeDiscoveredBoards,
  parseCdxSlugs,
} from '../scripts/discover-ashby-boards.mjs';
import { buildCatalog } from '../scripts/build-catalog.mjs';

test('classifyRoleShard and normalizeCatalogRole support multi-ATS normalized records', () => {
  assert.equal(classifyRoleShard('Staff Applied AI Engineer', 'Research'), 'ai-data');
  assert.equal(classifyRoleShard('Senior Backend Engineer', 'Infrastructure'), 'engineering');
  assert.equal(classifyRoleShard('Product Designer', 'Design'), 'product-design');
  assert.equal(classifyRoleShard('Enterprise Account Executive', 'Sales'), 'gtm-ops');
  assert.equal(classifyRoleShard('Office Chef', 'Workplace'), 'other');

  const ghRole = normalizeCatalogRole({
    ats: 'greenhouse',
    boardKey: 'stripe',
    board: 'Stripe',
    id: 'gh-123',
    title: 'Senior Software Engineer',
    department: 'Payments',
    location: 'San Francisco, CA',
    secondaryLocations: ['Remote - US'],
    isRemote: true,
    workplaceType: 'Hybrid',
    url: 'https://boards.greenhouse.io/stripe/jobs/123',
    experience: { kind: 'seniority', seniorityLabel: 'Senior', minimum: 5, openEnded: true, filterable: true },
    jdKeywords: ['Go', 'TypeScript', 'PostgreSQL'],
  });
  assert.equal(ghRole.ats, 'greenhouse');
  assert.equal(ghRole.shard, 'engineering');
  assert.equal(ghRole.experience.seniorityLabel, 'Senior');
  assert.deepEqual(ghRole.secondaryLocations, ['Remote - US']);

  // Reject unsafe non-https URLs
  assert.equal(
    normalizeCatalogRole({ id: 'x', title: 'Eng', boardKey: 'acme', url: 'javascript:alert(1)' }),
    null,
  );

  // Endpoint validator allows https and localhost dev servers only
  assert.equal(normalizeCatalogEndpoint('https://sarafujimoto.github.io/AshbyFilter/catalog/'), 'https://sarafujimoto.github.io/AshbyFilter/catalog');
  assert.equal(normalizeCatalogEndpoint('http://localhost:4173/'), 'http://localhost:4173');
  assert.equal(normalizeCatalogEndpoint('http://evil.example.com/catalog'), '');
});

test('extractSlugFromAshbyUrl and parseCdxSlugs filter system paths and parse Common Crawl + Wayback formats', () => {
  assert.equal(extractSlugFromAshbyUrl('https://jobs.ashbyhq.com/openai/0dc614c9-4eec-475f-b215-5480fe41317a'), 'openai');
  assert.equal(extractSlugFromAshbyUrl('https://jobs.ashbyhq.com/Linear?utm_source=x'), 'Linear');
  assert.equal(extractSlugFromAshbyUrl('https://jobs.ashbyhq.com/api/non-user-graphql'), null);
  assert.equal(extractSlugFromAshbyUrl('https://jobs.ashbyhq.com/robots.txt'), null);
  assert.equal(extractSlugFromAshbyUrl('https://evil.com/openai'), null);

  const ccJsonl = [
    JSON.stringify({ url: 'https://jobs.ashbyhq.com/openai' }),
    JSON.stringify({ url: 'https://jobs.ashbyhq.com/ramp/1234' }),
    JSON.stringify({ url: 'https://jobs.ashbyhq.com/static/bundle.js' }),
  ].join('\n');
  const ccMap = parseCdxSlugs(ccJsonl);
  assert.deepEqual([...ccMap.keys()].sort(), ['openai', 'ramp']);

  const waybackJson = JSON.stringify([
    ['original'],
    ['https://jobs.ashbyhq.com/modal'],
    ['https://jobs.ashbyhq.com/MODAL/apply'],
    ['https://jobs.ashbyhq.com/assets/logo.png'],
  ]);
  const wbMap = parseCdxSlugs(waybackJson);
  assert.deepEqual([...wbMap.keys()], ['modal']);

  const merged = mergeDiscoveredBoards(
    [{ slug: 'acme', name: 'Acme', sector: 'AI', jobCount: 4, verifiedAt: '2026-12-10T00:00:00Z' }],
    new Map([
      ['openai', { ok: true, status: 200, slug: 'openai', jobCount: 500 }],
      ['acme', { ok: false, status: 500, slug: 'acme' }],
      ['deadco', { ok: false, status: 404, slug: 'deadco' }],
    ]),
    '2026-12-15T00:00:00Z',
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].slug, 'openai');
  assert.equal(merged[0].name, 'OpenAI');
  assert.equal(merged[1].slug, 'acme');
});

test('buildCatalog writes sharded JSON + gzip files and syncStaticCatalogFeed loads them into store cleanly', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-cat-'));
  try {
    const mockFetchBoard = async slug => {
      if (slug === 'openai') {
        return {
          ok: true,
          status: 200,
          jobs: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              title: 'Applied AI Engineer',
              department: 'Research',
              location: 'San Francisco, CA',
              secondaryLocations: ['New York, NY'],
              isRemote: false,
              workplaceType: 'Hybrid',
              employmentType: 'FullTime',
              jobUrl: 'https://jobs.ashbyhq.com/openai/11111111-1111-1111-1111-111111111111',
              description: 'Requirements:\n- 3+ years of Python, PyTorch, and LLMs experience.',
            },
            {
              id: '22222222-2222-2222-2222-222222222222',
              title: 'Product Operations Manager',
              department: 'Operations',
              location: 'San Francisco, CA',
              secondaryLocations: [],
              isRemote: false,
              workplaceType: 'Hybrid',
              employmentType: 'FullTime',
              jobUrl: 'https://jobs.ashbyhq.com/openai/22222222-2222-2222-2222-222222222222',
              description: 'About the Role\nThis Product Operations Manager role is for a senior IC.',
            },
          ],
        };
      }
      return { ok: false, status: 404, jobs: [] };
    };

    const manifest = await buildCatalog({
      boards: [
        { slug: 'openai', name: 'OpenAI', sector: 'AI' },
        { slug: 'missing', name: 'Missing', sector: 'AI' },
      ],
      outDir: tmpDir,
      concurrency: 2,
      fetchBoard: mockFetchBoard,
    });

    assert.equal(manifest.totalBoards, 1);
    assert.equal(manifest.totalRoles, 2);
    assert.equal(manifest.shards.length, CATALOG_SHARDS.length);

    // Sync via local mock fetch serving files from tmpDir (exercises gzip decompression!)
    const mockHttpFetch = async url => {
      const rel = url.replace('http://localhost:4173/', '');
      const buf = await readFile(path.join(tmpDir, rel));
      return new Response(buf, { status: 200 });
    };

    const store = createCatalogStore({ forceMemory: true });
    const res = await syncStaticCatalogFeed({
      feedBaseUrl: 'http://localhost:4173',
      store,
      fetchImpl: mockHttpFetch,
    });
    assert.equal(res.ok, true);
    assert.equal(res.totalRolesLoaded, 2);

    const cachedRoles = await store.getAllRoles();
    assert.equal(cachedRoles.length, 2);
    const seniorRole = cachedRoles.find(r => r.title === 'Product Operations Manager');
    assert.equal(seniorRole.experience.kind, 'seniority');
    assert.equal(seniorRole.experience.minimum, 5);

    const stats = await store.getStats();
    assert.equal(stats.boardCount, 1);
    assert.equal(stats.roleCount, 2);

    await store.clear();
    assert.equal((await store.getAllRoles()).length, 0);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('queryRemoteSearchApi Option 2 adapter builds clean query params and normalizes multi-ATS roles', async () => {
  let seenUrl = '';
  const mockFetch = async url => {
    seenUrl = url;
    return new Response(
      JSON.stringify({
        total: 1,
        generatedAt: '2026-12-15T06:00:00Z',
        roles: [
          {
            ats: 'lever',
            boardKey: 'netflix',
            board: 'Netflix',
            id: 'lv-1',
            title: 'Senior Distributed Systems Engineer',
            location: 'Remote - US',
            isRemote: true,
            url: 'https://jobs.lever.co/netflix/lv-1',
            experience: { kind: 'stated', minimum: 5, filterable: true },
            jdKeywords: ['Java', 'Kubernetes'],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const out = await queryRemoteSearchApi({
    apiBaseUrl: 'https://api.ashbyfilter.dev/',
    query: 'distributed',
    locations: ['Remote'],
    workMode: 'remote',
    maxYears: 5,
    skills: ['Java', 'Kubernetes'],
    ats: ['ashby', 'greenhouse', 'lever'],
    fetchImpl: mockFetch,
  });

  assert.match(seenUrl, /^https:\/\/api\.ashbyfilter\.dev\/v1\/jobs\/search\?/);
  assert.match(seenUrl, /locations=Remote/);
  assert.match(seenUrl, /ats=ashby%2Cgreenhouse%2Clever/);
  assert.equal(out.total, 1);
  assert.equal(out.roles[0].ats, 'lever');
});
