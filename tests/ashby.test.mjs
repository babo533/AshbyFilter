import test from 'node:test';
import assert from 'node:assert/strict';
import { boardFromUrl, listedJobs, routeFromUrl } from '../src/providers/ashby.mjs';

const first = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const second = '1805cb44-ab61-409b-8409-8d9067032d40';

test('The provider accepts only top-level Ashby careers pages in boardFromUrl', () => {
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example/?source=email'), 'Example');
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example/' + first), null);
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com.example.com/Example'), null);
  assert.equal(boardFromUrl('https://jobs.ashbyhq.com/Example%2fother'), null);
});

test('routeFromUrl recognizes board routes and job detail/application routes securely', () => {
  assert.deepEqual(routeFromUrl('https://jobs.ashbyhq.com/Linear?utm_source=test'), {
    kind: 'board',
    board: 'Linear',
    jobId: null,
  });
  assert.deepEqual(routeFromUrl('https://jobs.ashbyhq.com/Linear/' + first.toUpperCase() + '/'), {
    kind: 'job',
    board: 'Linear',
    jobId: first,
  });
  assert.deepEqual(routeFromUrl('https://jobs.ashbyhq.com/Linear/' + first + '/application?foo=1'), {
    kind: 'job',
    board: 'Linear',
    jobId: first,
  });

  // Security & validation rejects
  assert.equal(routeFromUrl('https://evil.com/Linear/' + first), null);
  assert.equal(routeFromUrl('https://user:pass@jobs.ashbyhq.com/Linear'), null);
  assert.equal(routeFromUrl('https://jobs.ashbyhq.com/Linear%2fother/' + first), null);
  assert.equal(routeFromUrl('https://jobs.ashbyhq.com/Linear/not-a-uuid'), null);
  assert.equal(routeFromUrl('https://jobs.ashbyhq.com/Linear/' + first + '/other'), null);
  assert.equal(routeFromUrl(null), null);
});

test('Identical job titles are kept distinct by canonical posting link', () => {
  const jobs = listedJobs({ jobs: [
    {
      title: 'Engineer',
      location: 'San Francisco',
      secondaryLocations: [{ location: 'Austin, TX' }],
      workplaceType: 'Hybrid',
      department: 'Engineering',
      employmentType: 'FullTime',
      isListed: true,
      jobUrl: 'https://jobs.ashbyhq.com/Example/' + first,
      descriptionPlain: '2+ years of experience',
    },
    {
      title: 'Engineer',
      location: 'New York',
      isRemote: true,
      workplaceType: 'Remote',
      isListed: true,
      jobUrl: 'https://jobs.ashbyhq.com/example/' + second + '?source=email',
      descriptionPlain: '5+ years of experience',
    },
    { isListed: false, jobUrl: 'https://jobs.ashbyhq.com/example/' + first, descriptionPlain: 'Unlisted' },
    { isListed: true, jobUrl: 'https://jobs.ashbyhq.com/other/' + first, descriptionPlain: 'Different board' },
    { isListed: true, jobUrl: 'https://example.com/example/' + second, descriptionPlain: 'Different origin' },
  ] }, 'example');
  assert.deepEqual(jobs, [
    {
      id: first,
      title: 'Engineer',
      location: 'San Francisco',
      secondaryLocations: ['Austin, TX'],
      isRemote: false,
      workplaceType: 'Hybrid',
      department: 'Engineering',
      employmentType: 'FullTime',
      jobUrl: 'https://jobs.ashbyhq.com/Example/' + first,
      description: '2+ years of experience',
    },
    {
      id: second,
      title: 'Engineer',
      location: 'New York · Remote',
      secondaryLocations: [],
      isRemote: true,
      workplaceType: 'Remote',
      department: '',
      employmentType: '',
      jobUrl: 'https://jobs.ashbyhq.com/example/' + second,
      description: '5+ years of experience',
    },
  ]);
});

test('A malformed feed fails explicitly', () => {
  assert.throws(() => listedJobs({ jobs: null }, 'example'), /Unexpected Ashby response/);
});
