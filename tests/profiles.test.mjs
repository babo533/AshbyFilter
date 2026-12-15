import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_PROFILES,
  findBestProfileForJob,
  getActiveProfile,
  normalizeProfilesState,
  normalizeTriageMap,
  scoreProfileFit,
  selectIndexedRolesForProfiles,
  summarizeProfilesState,
  triageToCsv,
} from '../src/core/profiles.mjs';
import {
  ASHBY_BOARD_NAME_BY_KEY,
  ASHBY_DIRECTORY_BOARDS,
  ASHBY_SECTORS,
} from '../src/core/boards.mjs';
import { inferProfileDomain } from '../src/core/skills.mjs';
import { packageExtension } from '../scripts/package.mjs';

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

test('findBestProfileForJob recommends a stronger resume slot and stays silent when active slot already fits best', () => {
  const multi = normalizeProfilesState({
    activeProfileId: 'fe',
    profiles: [
      {
        id: 'fe',
        name: 'Frontend Resume',
        maxYears: 3,
        skills: ['TypeScript', 'React', 'Next.js', 'CSS'],
        projectTags: ['Tailwind CSS'],
        targetRoles: ['Frontend', 'Full Stack'],
        resumeLabel: 'C:\\Users\\alex\\Frontend_2026.pdf',
      },
      {
        id: 'ai',
        name: 'Applied AI Resume',
        maxYears: 3,
        skills: ['Python', 'PyTorch', 'LLMs', 'RAG', 'Evals', 'MCP'],
        projectTags: ['Post-training'],
        targetRoles: ['Applied AI', 'ML Engineer'],
        resumeLabel: 'AppliedAI_2026.pdf',
      },
    ],
  });

  assert.equal(multi.profiles[0].resumeLabel, 'Frontend_2026.pdf');

  const aiJob = {
    id: 'ai-1',
    title: 'Applied AI Engineer',
    department: 'AI',
    jdKeywords: ['Python', 'PyTorch', 'LLMs', 'RAG', 'Evals', 'TypeScript'],
    experience: { filterable: true, minimum: 2 },
  };
  const altForAi = findBestProfileForJob(multi, aiJob);
  assert.ok(altForAi);
  assert.equal(altForAi.profileId, 'ai');
  assert.equal(altForAi.profileName, 'Applied AI Resume');
  assert.equal(altForAi.roleMatched, true);

  const feJob = {
    id: 'fe-1',
    title: 'Senior Front-End Engineer',
    department: 'Product Engineering',
    jdKeywords: ['TypeScript', 'React', 'Next.js', 'CSS'],
    experience: { filterable: true, minimum: 2 },
  };
  assert.equal(findBestProfileForJob(multi, feJob), null);
});

test('selectIndexedRolesForProfiles indexes top roles for every saved resume slot without starving smaller tracks', () => {
  const multi = normalizeProfilesState({
    activeProfileId: 'infra',
    profiles: [
      { id: 'infra', name: 'Infra', maxYears: 5, skills: ['Go', 'Kubernetes', 'Rust', 'Terraform'], targetRoles: ['Backend'] },
      { id: 'pm', name: 'PM', maxYears: 5, skills: ['Product Management', 'Analytics'], targetRoles: ['Product Manager'] },
    ],
  });

  // 30 keyword-heavy infra jobs + 2 Product Manager jobs with fewer keywords
  const jobs = [];
  for (let i = 0; i < 30; i++) {
    jobs.push({
      id: `infra-${i}`,
      title: `Backend Engineer ${i}`,
      department: 'Infrastructure',
      jdKeywords: ['Go', 'Kubernetes', 'Rust', 'Terraform', 'AWS', 'Docker', 'Linux', 'gRPC'],
      experience: { filterable: true, minimum: 3 },
    });
  }
  jobs.push({
    id: 'pm-1',
    title: 'Product Manager, Core Experience',
    department: 'Product',
    jdKeywords: ['Product Management', 'Analytics'],
    experience: { filterable: true, minimum: 3 },
  });

  const indexed = selectIndexedRolesForProfiles(jobs, multi, 25);
  assert.ok(indexed.some(j => j.id === 'pm-1'), 'PM role must be indexed for the PM resume slot');
  assert.ok(indexed.some(j => j.id.startsWith('infra-')), 'Infra roles must be indexed too');
});

test('packageExtension builds a clean Chrome Web Store zip with runtime files only', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-pkg-'));
  try {
    const res = await packageExtension(tmp);
    assert.ok(res.fileCount >= 16);
    assert.ok(res.bytes > 20_000);
    assert.match(path.basename(res.zipPath), /^ashbyfilter-v\d+\.\d+\.\d+\.zip$/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('normalizeProfilesState preserves per-slot location preferences and scoreProfileFit boosts matching locations', () => {
  const state = normalizeProfilesState({
    activeProfileId: 'remote-ai',
    profiles: [
      {
        id: 'remote-ai',
        name: 'Remote AI',
        maxYears: 5,
        skills: ['Python', 'PyTorch'],
        preferredLocations: ['Remote', 'New York'],
        workMode: 'remote',
      },
      {
        id: 'sf-fe',
        name: 'SF Frontend',
        maxYears: 5,
        skills: ['TypeScript', 'React'],
        preferredLocations: ['San Francisco'],
        workMode: 'hybrid',
      },
    ],
  });

  const remoteSlot = getActiveProfile(state);
  assert.deepEqual(remoteSlot.preferredLocations, ['Remote', 'New York']);
  assert.equal(remoteSlot.workMode, 'remote');

  const summary = summarizeProfilesState(state);
  assert.deepEqual(summary.profiles[0].preferredLocations, ['Remote', 'New York']);
  assert.equal(summary.profiles[0].workMode, 'remote');
  assert.deepEqual(summary.profiles[1].preferredLocations, ['San Francisco']);
  assert.equal(summary.profiles[1].workMode, 'hybrid');

  const remoteJob = {
    title: 'AI Engineer',
    location: 'Remote - US',
    isRemote: true,
    workplaceType: 'Remote',
    jdKeywords: ['Python', 'PyTorch'],
    experience: { filterable: true, minimum: 3 },
  };
  const londonJob = {
    title: 'AI Engineer',
    location: 'London, UK',
    isRemote: false,
    workplaceType: 'OnSite',
    jdKeywords: ['Python', 'PyTorch'],
    experience: { filterable: true, minimum: 3 },
  };

  const remoteFit = scoreProfileFit(remoteSlot, remoteJob);
  const londonFit = scoreProfileFit(remoteSlot, londonJob);
  assert.equal(remoteFit.locationPasses, true);
  assert.equal(londonFit.locationPasses, false);
  assert.ok(
    remoteFit.compositeScore > londonFit.compositeScore,
    'Remote job should score higher for a Remote-preferred resume slot',
  );
});

test('ASHBY_DIRECTORY_BOARDS exports >= 60 unique verified boards grouped cleanly by sector', () => {
  assert.ok(ASHBY_DIRECTORY_BOARDS.length >= 60);
  const slugs = new Set(ASHBY_DIRECTORY_BOARDS.map(b => b.slug.toLowerCase()));
  assert.equal(slugs.size, ASHBY_DIRECTORY_BOARDS.length, 'Every directory board slug must be unique');
  assert.equal(ASHBY_BOARD_NAME_BY_KEY.get('openai'), 'OpenAI');
  assert.equal(ASHBY_BOARD_NAME_BY_KEY.get('ramp'), 'Ramp');

  assert.ok(ASHBY_SECTORS.length >= 5);
  const sectorSet = new Set(ASHBY_SECTORS);
  for (const board of ASHBY_DIRECTORY_BOARDS) {
    assert.ok(sectorSet.has(board.sector), `Unexpected sector "${board.sector}" for ${board.slug}`);
  }
});


