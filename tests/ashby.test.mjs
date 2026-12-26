import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JOB_RECORD_SCHEMA_VERSION,
  boardFromUrl,
  fetchListedJobs,
  listedJobs,
  normalizeBoardSlug,
} from '../src/providers/ashby.mjs';

const first = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const second = '1805cb44-ab61-409b-8409-8d9067032d40';

function streamFromText(text, chunkSize = 64) {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.subarray(offset, offset + chunkSize));
      offset += chunkSize;
    },
    cancel() {
      cancelled = true;
    },
  });
  return { stream, wasCancelled: () => cancelled };
}

test('The provider accepts only top-level Ashby careers pages', () => {
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example/?source=email'), 'Example');
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example/' + first), null);
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com.example.com/Example'), null);
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example%2fother'), null);
});

test('Identical job titles are kept distinct by canonical posting link', () => {
  const jobs = listedJobs({ jobs: [
    { title: 'Engineer', isListed: true, jobUrl: 'https://jobs.ashbyhq.com/Example/' + first, descriptionPlain: '2+ years of experience' },
    { title: 'Engineer', isListed: true, jobUrl: 'https://jobs.ashbyhq.com/example/' + second + '?source=email', descriptionPlain: '5+ years of experience' },
    { isListed: false, jobUrl: 'https://jobs.ashbyhq.com/example/' + first, descriptionPlain: 'Unlisted' },
    { isListed: true, jobUrl: 'https://jobs.ashbyhq.com/other/' + first, descriptionPlain: 'Different board' },
    { isListed: true, jobUrl: 'https://example.com/example/' + second, descriptionPlain: 'Different origin' },
  ] }, 'example');

  assert.deepEqual(jobs, [
    {
      schemaVersion: JOB_RECORD_SCHEMA_VERSION,
      id: first,
      provider: 'ashby',
      board: 'example',
      title: 'Engineer',
      location: '',
      secondaryLocations: [],
      isRemote: null,
      workplaceType: null,
      department: '',
      team: '',
      employmentType: null,
      publishedAt: null,
      jobUrl: 'https://jobs.ashbyhq.com/Example/' + first,
      applyUrl: 'https://jobs.ashbyhq.com/Example/' + first + '/application',
      description: '2+ years of experience',
    },
    {
      schemaVersion: JOB_RECORD_SCHEMA_VERSION,
      id: second,
      provider: 'ashby',
      board: 'example',
      title: 'Engineer',
      location: '',
      secondaryLocations: [],
      isRemote: null,
      workplaceType: null,
      department: '',
      team: '',
      employmentType: null,
      publishedAt: null,
      jobUrl: 'https://jobs.ashbyhq.com/example/' + second,
      applyUrl: 'https://jobs.ashbyhq.com/example/' + second + '/application',
      description: '5+ years of experience',
    },
  ]);
});

test('A malformed feed fails explicitly', () => {
  assert.throws(() => listedJobs({ jobs: null }, 'example'), /Unexpected Ashby response/);
});

test('listedJobs normalizes rich metadata, enums, secondaryLocations, and strips URL query/hash', () => {
  const jobs = listedJobs({
    jobs: [
      {
        isListed: true,
        title: '  Senior Software Engineer  ',
        location: ' San Francisco, CA ',
        secondaryLocations: [
          { location: 'New York, NY', address: { postalAddress: { addressLocality: 'New York' } } },
          { location: 'new york, ny' },
          '  Remote - US  ',
          { location: '   ' },
          null,
        ],
        isRemote: false,
        workplaceType: 'on-site',
        department: ' Engineering ',
        team: ' Platform ',
        employmentType: 'full_time',
        publishedAt: '2026-01-15T12:30:00.000Z',
        jobUrl: `https://jobs.ashbyhq.com/Acme/${first.toUpperCase()}/?utm=abc#top`,
        applyUrl: `https://jobs.ashbyhq.com/Acme/${first.toUpperCase()}/application/?ref=123`,
        descriptionPlain: '5+ years of experience building distributed systems',
      },
    ],
  }, 'Acme');

  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0], {
    schemaVersion: 1,
    id: first,
    provider: 'ashby',
    board: 'acme',
    title: 'Senior Software Engineer',
    location: 'San Francisco, CA',
    secondaryLocations: ['New York, NY', 'Remote - US'],
    isRemote: false,
    workplaceType: 'OnSite',
    department: 'Engineering',
    team: 'Platform',
    employmentType: 'FullTime',
    publishedAt: '2026-01-15T12:30:00.000Z',
    jobUrl: `https://jobs.ashbyhq.com/Acme/${first.toUpperCase()}`,
    applyUrl: `https://jobs.ashbyhq.com/Acme/${first.toUpperCase()}/application`,
    description: '5+ years of experience building distributed systems',
  });
});

test('listedJobs normalizes workplaceType and employmentType variants and drops invalid dates', () => {
  const jobs = listedJobs({
    jobs: [
      {
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/acme/${first}`,
        workplaceType: 'Hybrid',
        employmentType: 'Internship',
        publishedAt: 'not-a-date',
        isRemote: 'yes',
      },
      {
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/acme/${second}`,
        workplaceType: 'in-person',
        employmentType: 'contractor',
        publishedAt: '2026-02-01',
        isRemote: true,
      },
    ],
  }, 'acme');

  assert.equal(jobs[0].workplaceType, 'Hybrid');
  assert.equal(jobs[0].employmentType, 'Intern');
  assert.equal(jobs[0].publishedAt, null);
  assert.equal(jobs[0].isRemote, null);

  assert.equal(jobs[1].workplaceType, 'OnSite');
  assert.equal(jobs[1].employmentType, 'Contract');
  assert.equal(jobs[1].publishedAt, '2026-02-01');
  assert.equal(jobs[1].isRemote, true);
});

test('listedJobs rejects malicious or mismatched applyUrl values and falls back safely', () => {
  const jobs = listedJobs({
    jobs: [
      {
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/acme/${first}`,
        applyUrl: 'https://evil.example/phish',
      },
      {
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/acme/${second}`,
        applyUrl: `https://user:pass@jobs.ashbyhq.com/acme/${second}/application`,
      },
    ],
  }, 'acme');

  assert.equal(jobs[0].applyUrl, `https://jobs.ashbyhq.com/acme/${first}/application`);
  assert.equal(jobs[1].applyUrl, `https://jobs.ashbyhq.com/acme/${second}/application`);

  const wrongBoardApply = listedJobs({
    jobs: [
      {
        isListed: true,
        jobUrl: `https://jobs.ashbyhq.com/acme/${first}`,
        applyUrl: `https://jobs.ashbyhq.com/other/${first}/application`,
      },
    ],
  }, 'acme');
  assert.equal(wrongBoardApply[0].applyUrl, `https://jobs.ashbyhq.com/acme/${first}/application`);
});

test('normalizeBoardSlug strictly validates slugs and rejects unsafe characters', () => {
  assert.equal(normalizeBoardSlug('Linear'), 'linear');
  assert.equal(normalizeBoardSlug('my_co.1-jobs'), 'my_co.1-jobs');
  assert.equal(normalizeBoardSlug('bad/slug'), null);
  assert.equal(normalizeBoardSlug('bad%2fslug'), null);
  assert.equal(normalizeBoardSlug('has space'), null);
  assert.equal(normalizeBoardSlug('has\nnewline'), null);
  assert.equal(normalizeBoardSlug(''), null);
  assert.equal(normalizeBoardSlug(null), null);
});

test('fetchListedJobs enforces security fetch options, streaming byte cap, and error handling', async () => {
  let capturedUrl = null;
  let capturedInit = null;
  const payload = JSON.stringify({
    jobs: [
      {
        isListed: true,
        title: 'Software Engineer',
        jobUrl: `https://jobs.ashbyhq.com/acme/${first}`,
        descriptionPlain: '2+ years of experience',
      },
    ],
  });

  const jobs = await fetchListedJobs('acme', {
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedInit = init;
      return { ok: true, body: streamFromText(payload, 16).stream };
    },
  });

  assert.equal(capturedUrl, 'https://api.ashbyhq.com/posting-api/job-board/acme');
  assert.equal(capturedInit.credentials, 'omit');
  assert.equal(capturedInit.redirect, 'error');
  assert.ok(capturedInit.signal instanceof AbortSignal);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, first);

  // Oversized response triggers reader.cancel() and throws explicitly
  const big = streamFromText('x'.repeat(500), 100);
  await assert.rejects(
    () =>
      fetchListedJobs('acme', {
        maxResponseBytes: 250,
        fetchImpl: async () => ({ ok: true, body: big.stream }),
      }),
    /Ashby feed is too large/,
  );
  assert.equal(big.wasCancelled(), true);

  // Invalid board slug rejects before fetch
  await assert.rejects(() => fetchListedJobs('bad/board'), /Invalid board/);
  await assert.rejects(() => fetchListedJobs('bad%2fboard'), /Invalid board/);

  // Non-OK status cancels unread response body and throws explicitly
  const errorStream = streamFromText('Internal Server Error', 16);
  await assert.rejects(
    () => fetchListedJobs('acme', { fetchImpl: async () => ({ ok: false, body: errorStream.stream }) }),
    /Ashby feed unavailable/,
  );
  assert.equal(errorStream.wasCancelled(), true);

  await assert.rejects(
    () => fetchListedJobs('acme', { fetchImpl: async () => ({ ok: true, body: streamFromText('{bad json').stream }) }),
    /Unexpected Ashby response/,
  );
});

test('listedJobs deduplicates identical UUIDs case-insensitively', () => {
  const jobs = listedJobs({
    jobs: [
      {
        isListed: true,
        title: 'Old Title',
        jobUrl: `https://jobs.ashbyhq.com/acme/${first}`,
        descriptionPlain: '2+ years of experience',
      },
      {
        isListed: true,
        title: 'Updated Title',
        jobUrl: `https://jobs.ashbyhq.com/acme/${first.toUpperCase()}`,
        descriptionPlain: '3+ years of experience',
      },
    ],
  }, 'acme');

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, first);
  assert.equal(jobs[0].title, 'Updated Title');
  assert.equal(jobs[0].description, '3+ years of experience');
});

test('fetchListedJobs handles pre-aborted signal, mid-stream signal abort, and timeoutMs expiration', async () => {
  // 1. Pre-aborted signal rejects immediately without calling fetchImpl
  const preAborted = new AbortController();
  preAborted.abort(new Error('already cancelled'));
  let fetchCalled = false;
  await assert.rejects(
    () =>
      fetchListedJobs('acme', {
        signal: preAborted.signal,
        fetchImpl: async () => {
          fetchCalled = true;
          return { ok: true, body: streamFromText('{"jobs":[]}').stream };
        },
      }),
    /already cancelled/,
  );
  assert.equal(fetchCalled, false);

  // 2. Mid-stream abort cancels stream and rejects cleanly
  const midAbort = new AbortController();
  let midStreamCancelled = false;
  let chunkCount = 0;
  const stallingStream = new ReadableStream({
    pull(controller) {
      chunkCount += 1;
      if (chunkCount === 1) {
        controller.enqueue(new TextEncoder().encode('{"jobs":['))
        setTimeout(() => midAbort.abort(new Error('mid-stream abort')), 10);
      }
      // Stall subsequent pull until cancelled
    },
    cancel() {
      midStreamCancelled = true;
    },
  });
  await assert.rejects(
    () =>
      fetchListedJobs('acme', {
        signal: midAbort.signal,
        timeoutMs: 5_000,
        fetchImpl: async () => ({ ok: true, body: stallingStream }),
      }),
    /mid-stream abort/,
  );
  assert.equal(midStreamCancelled, true);

  // 3. timeoutMs expiration aborts hung fetch/stream
  let timedOutStreamCancelled = false;
  const hungStream = new ReadableStream({
    pull() {
      // Never resolves
    },
    cancel() {
      timedOutStreamCancelled = true;
    },
  });
  await assert.rejects(
    () =>
      fetchListedJobs('acme', {
        timeoutMs: 20,
        fetchImpl: async () => ({ ok: true, body: hungStream }),
      }),
    /timed out/,
  );
  assert.equal(timedOutStreamCancelled, true);
});
