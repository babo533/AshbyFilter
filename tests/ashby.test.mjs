import test from 'node:test';
import assert from 'node:assert/strict';
import { boardFromUrl, listedJobs } from '../src/providers/ashby.mjs';

const first = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const second = '1805cb44-ab61-409b-8409-8d9067032d40';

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
    { id: first, description: '2+ years of experience' },
    { id: second, description: '5+ years of experience' },
  ]);
});

test('A malformed feed fails explicitly', () => {
  assert.throws(() => listedJobs({ jobs: null }, 'example'), /Unexpected Ashby response/);
});
