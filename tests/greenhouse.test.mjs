import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCatalogRole } from '../src/core/catalog.mjs';
import { extractExperience } from '../src/core/experience.mjs';
import { extractJobKeywords } from '../src/core/skills.mjs';
import {
  apiUrl,
  boardFromUrl,
  fetchListedJobs,
  greenhouseProvider,
  listedJobs,
  routeFromUrl,
} from '../src/providers/greenhouse.mjs';
import { detectProviderFromUrl, getProvider, routeFromAnyUrl } from '../src/providers/registry.mjs';

test('greenhouseProvider is frozen, pre-registered in registry, and routes both Greenhouse hosts', () => {
  assert.equal(Object.isFrozen(greenhouseProvider), true);
  assert.equal(Object.isFrozen(greenhouseProvider.hosts), true);
  assert.deepEqual(greenhouseProvider.hosts, ['boards.greenhouse.io', 'job-boards.greenhouse.io']);
  assert.equal(greenhouseProvider.boardFromUrl, boardFromUrl);
  assert.equal(greenhouseProvider.routeFromUrl, routeFromUrl);
  assert.equal(greenhouseProvider.apiUrl, apiUrl);
  assert.equal(greenhouseProvider.listedJobs, listedJobs);
  assert.equal(greenhouseProvider.fetchListedJobs, fetchListedJobs);

  const fromRegistry = getProvider('greenhouse');
  assert.deepEqual(fromRegistry, greenhouseProvider);
  assert.equal(detectProviderFromUrl('https://boards.greenhouse.io/stripe')?.id, 'greenhouse');
  assert.equal(detectProviderFromUrl('https://job-boards.greenhouse.io/anthropic/jobs/4429103007')?.id, 'greenhouse');

  assert.equal(boardFromUrl('https://boards.greenhouse.io/Stripe/?utm_source=test'), 'Stripe');
  assert.equal(boardFromUrl('https://job-boards.greenhouse.io/Anthropic/'), 'Anthropic');
  assert.equal(boardFromUrl('https://boards.greenhouse.io/stripe/jobs/123456'), null);

  assert.deepEqual(routeFromAnyUrl('https://boards.greenhouse.io/Stripe?ref=nav'), {
    providerId: 'greenhouse',
    kind: 'board',
    board: 'Stripe',
    jobId: null,
  });
  assert.deepEqual(routeFromAnyUrl('https://job-boards.greenhouse.io/Stripe/jobs/9876543210/'), {
    providerId: 'greenhouse',
    kind: 'job',
    board: 'Stripe',
    jobId: '9876543210',
  });

  // Security & invalid URL rejections
  const invalidUrls = [
    'http://boards.greenhouse.io/stripe',
    'https://user:pass@boards.greenhouse.io/stripe',
    'https://boards.greenhouse.io:8443/stripe',
    'https://boards.greenhouse.io.evil.com/stripe',
    'https://boards.greenhouse.io/stripe/jobs/0',
    'https://boards.greenhouse.io/stripe/jobs/not-a-number',
    'https://boards.greenhouse.io/stripe/jobs/12345678901234567',
    'https://boards.greenhouse.io/stripe/jobs/1234/apply',
    'https://boards.greenhouse.io/stripe%2fother/jobs/1234',
    null,
  ];
  for (const url of invalidUrls) {
    assert.equal(routeFromUrl(url), null, `Expected routeFromUrl(${String(url)}) === null`);
    assert.equal(routeFromAnyUrl(url), null, `Expected routeFromAnyUrl(${String(url)}) === null`);
  }
});

test('apiUrl validates Greenhouse board slugs strictly', () => {
  assert.equal(
    apiUrl('stripe'),
    'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true',
  );
  assert.equal(
    apiUrl('cal.com'),
    'https://boards-api.greenhouse.io/v1/boards/cal.com/jobs?content=true',
  );

  for (const bad of ['/', 'a/b', 'a/', '..', '.', '%2f', 'foo?bar=1', 'foo#hash', '', 'a'.repeat(101), null, 42]) {
    assert.throws(() => apiUrl(bad), /Invalid board/);
  }
});

test('listedJobs decodes double-encoded HTML, canonicalizes URLs, normalizes locations, and feeds core extractors', () => {
  const payload = {
    jobs: [
      {
        id: 4429103007,
        title: '  Senior Backend Engineer  ',
        absolute_url: 'https://job-boards.greenhouse.io/stripe/jobs/4429103007?gh_src=abc',
        location: { name: 'San Francisco, CA' },
        offices: [
          { name: 'San Francisco, CA' },
          { name: 'New York, NY' },
          { name: 'Remote - US' },
          { name: 'New York, NY' },
          { name: 'Seattle, WA' },
          { name: 'Austin, TX' },
          { name: 'Boston, MA' },
          { name: 'Chicago, IL' },
          { name: 'Denver, CO' },
        ],
        departments: [{ name: 'Platform Engineering' }],
        metadata: [{ name: 'Employment Type', value: 'Full-time' }],
        content:
          '&amp;lt;div class=&amp;quot;intro&amp;quot;&amp;gt;&amp;lt;h2&amp;gt;Requirements&amp;lt;/h2&amp;gt;' +
          '&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;' +
          '&amp;lt;ul&amp;gt;&amp;lt;li&amp;gt;5+ years of backend software engineering experience&amp;lt;/li&amp;gt;' +
          '&amp;lt;li&amp;gt;Strong Python, TypeScript &amp;amp; PostgreSQL skills&amp;lt;/li&amp;gt;' +
          '&amp;lt;li&amp;gt;Experience with Kubernetes &amp;ndash; production scale&amp;lt;/li&amp;gt;&amp;lt;/ul&amp;gt;&amp;lt;/div&amp;gt;',
      },
      {
        id: '9001',
        title: 'Product Designer',
        absolute_url: 'https://evil.example.com/phish/9001',
        location: { name: 'Hybrid - London, UK' },
        offices: [],
        departments: [{ name: 'Design' }],
        content: '&lt;p&gt;We welcome candidates with &lt;3 years of experience.&lt;/p&gt;&lt;p&gt;Figma proficiency required.&lt;/p&gt;',
      },
      // Invalid IDs that must be skipped
      { id: 0, title: 'Zero ID', content: '' },
      { id: -5, title: 'Negative ID', content: '' },
      { id: 'abc', title: 'Non-numeric ID', content: '' },
      { id: '12345678901234567', title: 'Oversized ID', content: '' },
    ],
  };

  const jobs = listedJobs(payload, 'stripe');
  assert.equal(jobs.length, 2);

  const [backend, designer] = jobs;
  assert.equal(backend.id, '4429103007');
  assert.equal(backend.title, 'Senior Backend Engineer');
  assert.equal(backend.location, 'San Francisco, CA');
  assert.deepEqual(backend.secondaryLocations, [
    'New York, NY',
    'Remote - US',
    'Seattle, WA',
    'Austin, TX',
    'Boston, MA',
    'Chicago, IL',
  ]);
  assert.equal(backend.isRemote, true);
  assert.equal(backend.workplaceType, 'Remote');
  assert.equal(backend.department, 'Platform Engineering');
  assert.equal(backend.employmentType, 'Full-time');
  assert.equal(backend.jobUrl, 'https://job-boards.greenhouse.io/stripe/jobs/4429103007');
  assert.equal(backend.description.includes('alert(1)'), false);
  assert.equal(backend.description.includes('<li'), false);
  assert.equal(backend.description.includes('5+ years of backend software engineering experience'), true);
  assert.equal(backend.description.includes('Python, TypeScript & PostgreSQL'), true);

  // Feed directly into untouched src/core/ extractors & normalizer
  const experience = extractExperience(backend.description, { title: backend.title });
  assert.equal(experience.kind, 'stated');
  assert.equal(experience.minimum, 5);
  assert.equal(experience.openEnded, true);

  const jdKeywords = extractJobKeywords(backend.description);
  const kwNames = jdKeywords.map(k => k.name);
  assert.ok(kwNames.includes('Python'));
  assert.ok(kwNames.includes('TypeScript'));
  assert.ok(kwNames.includes('PostgreSQL'));
  assert.ok(kwNames.includes('Kubernetes'));

  const catalogRole = normalizeCatalogRole(
    { ...backend, experience, jdKeywords },
    { ats: greenhouseProvider.id, board: 'Stripe', boardKey: 'stripe' },
  );
  assert.equal(catalogRole.ats, 'greenhouse');
  assert.equal(catalogRole.boardKey, 'stripe');
  assert.equal(catalogRole.id, '4429103007');
  assert.equal(catalogRole.url, 'https://job-boards.greenhouse.io/stripe/jobs/4429103007');
  assert.equal(catalogRole.shard, 'engineering');

  // Spoofed absolute_url must be canonicalized back to boards.greenhouse.io
  assert.equal(designer.jobUrl, 'https://boards.greenhouse.io/stripe/jobs/9001');
  assert.equal(designer.workplaceType, 'Hybrid');
  assert.equal(designer.isRemote, false);
  assert.equal(designer.description.includes('<3 years of experience.'), true);
});

test('listedJobs rejects malformed Greenhouse payloads and invalid board slugs', () => {
  assert.throws(() => listedJobs({ jobs: null }, 'stripe'), /Unexpected Greenhouse response/);
  assert.throws(() => listedJobs(null, 'stripe'), /Unexpected Greenhouse response/);
  assert.throws(() => listedJobs([], 'stripe'), /Unexpected Greenhouse response/);
  assert.throws(() => listedJobs({ jobs: [] }, '../evil'), /Invalid board/);
});
