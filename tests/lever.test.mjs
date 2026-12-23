import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCatalogRole } from '../src/core/catalog.mjs';
import { extractExperience } from '../src/core/experience.mjs';
import { extractJobKeywords } from '../src/core/skills.mjs';
import {
  apiUrl,
  boardFromUrl,
  fetchListedJobs,
  leverProvider,
  listedJobs,
  routeFromUrl,
} from '../src/providers/lever.mjs';
import { detectProviderFromUrl, getProvider, routeFromAnyUrl } from '../src/providers/registry.mjs';

const UUID_A = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const UUID_B = '1805cb44-ab61-409b-8409-8d9067032d40';

test('leverProvider is frozen, pre-registered in registry, and routes both US and EU Lever hosts', () => {
  assert.equal(Object.isFrozen(leverProvider), true);
  assert.equal(Object.isFrozen(leverProvider.hosts), true);
  assert.deepEqual(leverProvider.hosts, ['jobs.lever.co', 'jobs.eu.lever.co']);
  assert.equal(leverProvider.boardFromUrl, boardFromUrl);
  assert.equal(leverProvider.routeFromUrl, routeFromUrl);
  assert.equal(leverProvider.apiUrl, apiUrl);
  assert.equal(leverProvider.listedJobs, listedJobs);
  assert.equal(leverProvider.fetchListedJobs, fetchListedJobs);

  const fromRegistry = getProvider('lever');
  assert.deepEqual(fromRegistry, leverProvider);
  assert.equal(detectProviderFromUrl('https://jobs.lever.co/netflix')?.id, 'lever');
  assert.equal(detectProviderFromUrl('https://jobs.eu.lever.co/mistral/' + UUID_A)?.id, 'lever');

  assert.equal(boardFromUrl('https://jobs.lever.co/Mistral/?lever-source=web'), 'Mistral');
  assert.equal(boardFromUrl('https://jobs.eu.lever.co/Mistral/'), 'Mistral');
  assert.equal(boardFromUrl('https://jobs.lever.co/Mistral/' + UUID_A), null);

  assert.deepEqual(routeFromAnyUrl('https://jobs.lever.co/Mistral'), {
    providerId: 'lever',
    kind: 'board',
    board: 'Mistral',
    jobId: null,
  });
  assert.deepEqual(routeFromAnyUrl('https://jobs.eu.lever.co/Mistral/' + UUID_A.toUpperCase() + '/apply?src=x'), {
    providerId: 'lever',
    kind: 'job',
    board: 'Mistral',
    jobId: UUID_A,
  });

  // Security & invalid URL rejections
  const invalidUrls = [
    'http://jobs.lever.co/mistral',
    'https://user:pass@jobs.lever.co/mistral',
    'https://jobs.lever.co:8443/mistral',
    'https://jobs.lever.co.evil.com/mistral',
    'https://jobs.lever.co/mistral/not-a-uuid',
    'https://jobs.lever.co/mistral/' + UUID_A + '/other',
    'https://jobs.lever.co/mistral%2fother/' + UUID_A,
    null,
  ];
  for (const url of invalidUrls) {
    assert.equal(routeFromUrl(url), null, `Expected routeFromUrl(${String(url)}) === null`);
    assert.equal(routeFromAnyUrl(url), null, `Expected routeFromAnyUrl(${String(url)}) === null`);
  }
});

test('apiUrl validates Lever board slugs strictly', () => {
  assert.equal(apiUrl('mistral'), 'https://api.lever.co/v0/postings/mistral?mode=json');
  assert.equal(apiUrl('palantir.ai'), 'https://api.lever.co/v0/postings/palantir.ai?mode=json');

  for (const bad of ['/', 'a/b', 'a/', '..', '.', '%2f', 'foo?bar=1', 'foo#hash', '', 'a'.repeat(101), null, 42]) {
    assert.throws(() => apiUrl(bad), /Invalid board/);
  }
});

test('listedJobs flattens Lever lists[], preserves EU host, normalizes workplaceType, and feeds core extractors', () => {
  const payload = [
    {
      id: UUID_A.toUpperCase(),
      text: '  Staff ML Infrastructure Engineer  ',
      hostedUrl: 'https://jobs.eu.lever.co/mistral/' + UUID_A,
      workplaceType: 'hybrid',
      categories: {
        location: 'Paris, France',
        allLocations: ['Paris, France', 'London, UK', 'Remote - Europe', 'London, UK'],
        department: 'AI Infrastructure',
        team: 'Core Compute',
        commitment: 'Full-time',
      },
      descriptionPlain: 'Build high-throughput inference systems.',
      lists: [
        {
          text: 'Qualifications',
          content:
            '<li>4-6 years of production Go or Rust experience</li>' +
            '<li>Hands-on experience with Kubernetes, PyTorch &amp; CUDA</li>',
        },
        {
          text: 'Nice to have',
          content: '<li>Experience with distributed systems &amp;amp; observability</li>',
        },
      ],
      additionalPlain: 'Competitive equity and relocation support.',
    },
    {
      id: UUID_B,
      text: 'Frontend Engineer',
      hostedUrl: 'https://evil.example.com/phish/' + UUID_B,
      workplaceType: 'on-site',
      categories: {
        location: 'New York, NY',
        team: 'Web Platform',
        commitment: 'Full-time',
      },
      description: '<p>Build fast web interfaces with React &amp; TypeScript.</p>',
      lists: [],
      additional: '<p>Apply today!</p>',
    },
    // Invalid IDs skipped
    { id: 'not-a-uuid', text: 'Bad Job' },
    null,
  ];

  const jobs = listedJobs(payload, 'mistral');
  assert.equal(jobs.length, 2);

  const [mlEng, feEng] = jobs;
  assert.equal(mlEng.id, UUID_A);
  assert.equal(mlEng.title, 'Staff ML Infrastructure Engineer');
  assert.equal(mlEng.location, 'Paris, France');
  assert.deepEqual(mlEng.secondaryLocations, ['London, UK', 'Remote - Europe']);
  assert.equal(mlEng.workplaceType, 'Hybrid');
  assert.equal(mlEng.isRemote, true);
  assert.equal(mlEng.department, 'AI Infrastructure');
  assert.equal(mlEng.employmentType, 'Full-time');
  assert.equal(mlEng.jobUrl, 'https://jobs.eu.lever.co/mistral/' + UUID_A);
  assert.equal(mlEng.description.includes('<li>'), false);
  assert.equal(mlEng.description.includes('Qualifications\n4-6 years of production Go or Rust experience'), true);
  assert.equal(mlEng.description.includes('Kubernetes, PyTorch & CUDA'), true);
  assert.equal(mlEng.description.includes('distributed systems & observability'), true);

  // Feed directly into untouched src/core/ extractors & normalizer
  const experience = extractExperience(mlEng.description, { title: mlEng.title });
  assert.equal(experience.kind, 'stated');
  assert.equal(experience.minimum, 4);
  assert.equal(experience.maximum, 6);

  const jdKeywords = extractJobKeywords(mlEng.description);
  const kwNames = jdKeywords.map(k => k.name);
  assert.ok(kwNames.includes('Rust'));
  assert.ok(kwNames.includes('Kubernetes'));
  assert.ok(kwNames.includes('PyTorch'));

  const catalogRole = normalizeCatalogRole(
    { ...mlEng, experience, jdKeywords },
    { ats: leverProvider.id, board: 'Mistral', boardKey: 'mistral' },
  );
  assert.equal(catalogRole.ats, 'lever');
  assert.equal(catalogRole.boardKey, 'mistral');
  assert.equal(catalogRole.id, UUID_A);
  assert.equal(catalogRole.url, 'https://jobs.eu.lever.co/mistral/' + UUID_A);
  assert.equal(catalogRole.shard, 'ai-data');

  // Spoofed hostedUrl falls back to canonical jobs.lever.co; on-site maps to OnSite; team fallback works
  assert.equal(feEng.jobUrl, 'https://jobs.lever.co/mistral/' + UUID_B);
  assert.equal(feEng.workplaceType, 'OnSite');
  assert.equal(feEng.isRemote, false);
  assert.equal(feEng.department, 'Web Platform');
  assert.equal(feEng.description, 'Build fast web interfaces with React & TypeScript.\n\nApply today!');
});

test('listedJobs rejects malformed Lever payloads and invalid board slugs', () => {
  assert.throws(() => listedJobs({ jobs: [] }, 'mistral'), /Unexpected Lever response/);
  assert.throws(() => listedJobs(null, 'mistral'), /Unexpected Lever response/);
  assert.throws(() => listedJobs('[]', 'mistral'), /Unexpected Lever response/);
  assert.throws(() => listedJobs([], '../evil'), /Invalid board/);
});
