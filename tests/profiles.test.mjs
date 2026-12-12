import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PROFILES,
  getActiveProfile,
  normalizeProfilesState,
  normalizeTriageMap,
  summarizeProfilesState,
  triageToCsv,
} from '../src/core/profiles.mjs';
import { inferProfileDomain } from '../src/core/skills.mjs';

test('normalizeProfilesState seamlessly migrates legacy v0.3.0 profile and maxYears', () => {
  const migrated = normalizeProfilesState(
    null,
    { skills: ['Python', 'React'], projectTags: ['LLMs', 'Python'] },
    2,
  );
  assert.equal(migrated.version, 2);
  assert.equal(migrated.profiles.length, 1);
  const active = getActiveProfile(migrated);
  assert.equal(active.name, 'Main Profile');
  assert.equal(active.maxYears, 2);
  assert.deepEqual(active.skills, ['Python', 'React']);
  assert.deepEqual(active.projectTags, ['LLMs']);
});

test('normalizeProfilesState enforces MAX_PROFILES and preserves per-profile maxYears', () => {
  const raw = {
    activeProfileId: 'ai',
    profiles: [
      { id: 'infra', name: 'Backend / Infra', maxYears: 5, skills: ['Go', 'Kubernetes'], projectTags: ['Distributed Systems'] },
      { id: 'ai', name: 'Applied AI', maxYears: 3, skills: ['Python', 'PyTorch'], projectTags: ['LLMs', 'Evals'] },
      { id: 'p3', name: 'Track 3', maxYears: 2, skills: ['React'], projectTags: [] },
      { id: 'p4', name: 'Track 4', maxYears: 4, skills: ['SQL'], projectTags: [] },
      { id: 'p5', name: 'Track 5', maxYears: 6, skills: ['Rust'], projectTags: [] },
      { id: 'p6', name: 'Overflow', maxYears: 8, skills: ['Java'], projectTags: [] },
    ],
  };
  const state = normalizeProfilesState(raw);
  assert.equal(state.profiles.length, MAX_PROFILES);
  assert.equal(state.activeProfileId, 'ai');
  const summary = summarizeProfilesState(state);
  assert.equal(summary.activeProfile.name, 'Applied AI');
  assert.equal(summary.maxYears, 3);
  assert.equal(summary.totalTags, 4);
});

test('inferProfileDomain detects Engineering, Product, and GTM profiles accurately', () => {
  assert.equal(inferProfileDomain({ skills: ['Python', 'PyTorch', 'Kubernetes'], projectTags: ['LLMs'] }), 'Engineering & AI');
  assert.equal(inferProfileDomain({ skills: ['Figma', 'Design Systems', 'Prototyping'], projectTags: [] }), 'Product & Design');
  assert.equal(inferProfileDomain({ skills: ['Salesforce', 'RevOps', 'Enterprise Sales'], projectTags: [] }), 'GTM & Operations');
  assert.equal(inferProfileDomain({ skills: [], projectTags: [] }), 'All');
});

test('normalizeTriageMap validates URLs and triageToCsv prevents formula injection', () => {
  const clean = normalizeTriageMap({
    'ramp:11111111-1111-1111-1111-111111111111': {
      status: 'applied',
      appliedAt: '2026-12-12T10:00:00.000Z',
      note: '=HYPERLINK("https://evil.test","click")',
      meta: {
        board: 'ramp',
        jobId: '11111111-1111-1111-1111-111111111111',
        title: 'Applied AI Engineer, Core',
        location: 'New York, NY',
        department: 'Engineering',
        url: 'https://jobs.ashbyhq.com/ramp/11111111-1111-1111-1111-111111111111',
        yoeText: '2+ YOE',
        matchScore: 4,
        jdKeywordCount: 6,
      },
    },
    'evil:22222222-2222-2222-2222-222222222222': {
      status: 'saved',
      meta: {
        board: 'ramp',
        jobId: '22222222-2222-2222-2222-222222222222',
        url: 'javascript:alert(1)',
        title: 'Safe Fallback',
      },
    },
  });

  assert.equal(Object.keys(clean).length, 2);
  assert.equal(
    clean['ramp:22222222-2222-2222-2222-222222222222'].meta.url,
    'https://jobs.ashbyhq.com/ramp/22222222-2222-2222-2222-222222222222',
  );

  const csv = triageToCsv(clean);
  assert.ok(csv.includes('"Applied AI Engineer, Core"'));
  assert.ok(csv.includes('4/6 JD'));
  assert.ok(csv.includes('"\'=HYPERLINK('));
});
