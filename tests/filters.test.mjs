import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SENIORITY_ORDER,
  SENIORITY_RULES_VERSION,
  inferSeniority,
} from '../src/core/seniority.mjs';
import {
  FILTER_ENGINE_VERSION,
  ROLE_FAMILIES,
  classifyRoleFamily,
  evaluateJobFilters,
  filterJobs,
  normalizeWorkMode,
} from '../src/core/filters.mjs';

function makeJob(overrides = {}) {
  return {
    schemaVersion: 1,
    id: '7458d4e9-da2e-47bd-98cb-adfda43d42b2',
    provider: 'ashby',
    board: 'acme',
    title: 'Software Engineer',
    location: 'San Francisco, CA',
    secondaryLocations: [],
    isRemote: false,
    workplaceType: 'Hybrid',
    department: 'Engineering',
    team: 'Core',
    employmentType: 'FullTime',
    publishedAt: '2026-01-01T00:00:00Z',
    jobUrl: 'https://jobs.ashbyhq.com/acme/7458d4e9-da2e-47bd-98cb-adfda43d42b2',
    applyUrl: 'https://jobs.ashbyhq.com/acme/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application',
    description: '',
    ...overrides,
  };
}

// --- Seniority Inference Tests ---

test('inferSeniority enforces compound-title precedence traps (ADR-001 Section 6.3)', () => {
  const assocDir = inferSeniority({ title: 'Associate Director of Engineering' });
  assert.equal(assocDir.level, 'director');
  assert.equal(assocDir.rank, SENIORITY_ORDER.director);
  assert.equal(assocDir.isEntryLevelFriendly, false);
  assert.equal(assocDir.ruleId, 'SEN-TITLE-DIRECTOR');
  assert.equal(assocDir.ruleVersion, SENIORITY_RULES_VERSION);

  const assocVp = inferSeniority({ title: 'Associate Vice President, Growth' });
  assert.equal(assocVp.level, 'executive');
  assert.equal(assocVp.isEntryLevelFriendly, false);

  const srAssoc = inferSeniority({ title: 'Senior Associate, Operations' });
  assert.equal(srAssoc.level, 'senior');
  assert.equal(srAssoc.isEntryLevelFriendly, false);

  const apm = inferSeniority({ title: 'Associate Product Manager' });
  assert.equal(apm.level, 'entry');
  assert.equal(apm.rank, SENIORITY_ORDER.entry);
  assert.equal(apm.isEntryLevelFriendly, true);
  assert.equal(apm.entryLevelSignal, 'explicit');
  assert.equal(apm.ruleId, 'SEN-TITLE-ENTRY');

  const pm = inferSeniority({ title: 'Product Manager', description: 'Own our roadmap.' });
  assert.equal(pm.level, 'unknown');
  assert.equal(pm.rank, null);
  assert.equal(pm.ruleId, 'SEN-UNKNOWN');

  const intern = inferSeniority({ title: 'Software Engineer Intern' });
  assert.equal(intern.level, 'intern');
  assert.equal(intern.isIntern, true);
  assert.equal(intern.isEntryLevelFriendly, false);
  assert.equal(intern.ruleId, 'SEN-TITLE-INTERN');
});

test('inferSeniority handles IC manager exclusions, Solutions Architect, Lead Generation, and Chief of Staff', () => {
  for (const title of [
    'Product Manager',
    'Account Manager',
    'Customer Success Manager',
    'Project Manager',
    'Program Manager',
    'Community Manager',
    'Marketing Manager',
    'Solutions Architect',
    'Lead Generation Specialist',
    'Chief of Staff',
    'Internal Tools Engineer',
  ]) {
    const res = inferSeniority({ title });
    assert.equal(res.level, 'unknown', `Expected unknown for generic IC title "${title}", got ${res.level}`);
  }

  assert.equal(inferSeniority({ title: 'Engineering Manager' }).level, 'manager');
  assert.equal(inferSeniority({ title: 'Group Product Manager' }).level, 'manager');
  assert.equal(inferSeniority({ title: 'Manager, Backend Engineering' }).level, 'manager');
  assert.equal(inferSeniority({ title: 'Manager of Platform Engineering' }).level, 'manager');
  assert.equal(inferSeniority({ title: 'Principal Solutions Architect' }).level, 'staff');
  assert.equal(inferSeniority({ title: 'Senior Solutions Architect' }).level, 'senior');
  assert.equal(inferSeniority({ title: 'Staff Software Engineer' }).level, 'staff');
  assert.equal(inferSeniority({ title: 'VP of Engineering' }).level, 'executive');
  assert.equal(inferSeniority({ title: 'Chief Technology Officer' }).level, 'executive');
  assert.equal(inferSeniority({ title: 'Software Engineer I' }).level, 'entry');
  assert.equal(inferSeniority({ title: 'Software Engineer II' }).level, 'mid');
  assert.equal(inferSeniority({ title: 'Software Engineer III' }).level, 'senior');
  assert.equal(inferSeniority({ title: 'New Grad Software Engineer' }).isEntryLevelFriendly, true);
  assert.equal(inferSeniority({ title: 'Software Engineer', employmentType: 'Intern' }).level, 'intern');
});

test('inferSeniority falls back to stated YOE, early-career description text, and Founding ambiguity', () => {
  const yoeEntry = inferSeniority({ title: 'Software Engineer', description: '1–2 years of experience' });
  assert.equal(yoeEntry.level, 'entry');
  assert.equal(yoeEntry.isEntryLevelFriendly, true);
  assert.equal(yoeEntry.entryLevelSignal, 'explicit');
  assert.equal(yoeEntry.ruleId, 'SEN-YOE-ENTRY');

  const yoeMid = inferSeniority({ title: 'Software Engineer', description: '3+ years of experience' });
  assert.equal(yoeMid.level, 'mid');
  assert.equal(yoeMid.ruleId, 'SEN-YOE-MID');

  const yoeSenior = inferSeniority({ title: 'Software Engineer', description: '6+ years of experience' });
  assert.equal(yoeSenior.level, 'senior');
  assert.equal(yoeSenior.ruleId, 'SEN-YOE-SENIOR');

  const yoeStaff = inferSeniority({ title: 'Software Engineer', description: '9+ years of experience' });
  assert.equal(yoeStaff.level, 'staff');
  assert.equal(yoeStaff.ruleId, 'SEN-YOE-STAFF');

  const descEntry = inferSeniority({
    title: 'Design Engineer',
    description: 'You should have no more than 2 years of industry experience.',
  });
  assert.equal(descEntry.level, 'entry');
  assert.equal(descEntry.isEntryLevelFriendly, true);
  assert.equal(descEntry.ruleId, 'SEN-DESC-ENTRY');

  const founding = inferSeniority({ title: 'Founding Engineer', description: 'Build from zero to one.' });
  assert.equal(founding.level, 'unknown');
  assert.equal(founding.entryLevelSignal, 'likely');
  assert.equal(founding.isEntryLevelFriendly, false);
  assert.equal(founding.ruleId, 'SEN-FOUNDING-AMBIGUOUS');

  const foundingStaff = inferSeniority({ title: 'Founding Staff Engineer' });
  assert.equal(foundingStaff.level, 'staff');
  assert.equal(foundingStaff.ruleId, 'SEN-TITLE-STAFF');
});

// --- Work Mode & Role Family Tests ---

test('normalizeWorkMode follows strict priority order', () => {
  assert.equal(normalizeWorkMode({ workplaceType: 'Remote', location: 'NYC' }).mode, 'remote');
  assert.equal(normalizeWorkMode({ isRemote: true, location: 'San Francisco' }).mode, 'remote');
  assert.equal(normalizeWorkMode({ workplaceType: 'Hybrid', isRemote: false }).mode, 'hybrid');
  assert.equal(normalizeWorkMode({ location: 'San Francisco (Hybrid)' }).mode, 'hybrid');
  assert.equal(normalizeWorkMode({ workplaceType: 'OnSite' }).mode, 'onsite');
  assert.equal(normalizeWorkMode({ location: 'New York - In-Person' }).mode, 'onsite');
  assert.equal(normalizeWorkMode({ location: 'Remote - US' }).mode, 'remote');
  assert.equal(
    normalizeWorkMode({ location: 'San Francisco', secondaryLocations: ['Remote (US)'] }).mode,
    'remote',
  );
  assert.equal(normalizeWorkMode({ isRemote: false, location: 'Austin, TX' }).mode, 'onsite');
  assert.equal(normalizeWorkMode({}).mode, 'unknown');
});

test('classifyRoleFamily covers all role families and tie-breakers', () => {
  assert.ok(ROLE_FAMILIES.includes('engineering'));
  assert.equal(classifyRoleFamily({ title: 'Application Security Engineer' }).family, 'security');
  assert.equal(classifyRoleFamily({ title: 'Machine Learning Engineer' }).family, 'data_ml');
  assert.equal(classifyRoleFamily({ title: 'Associate Product Manager' }).family, 'product');
  assert.equal(classifyRoleFamily({ title: 'Product Designer' }).family, 'design');
  assert.equal(classifyRoleFamily({ title: 'Design Engineer', department: 'Engineering' }).family, 'engineering');
  assert.equal(classifyRoleFamily({ title: 'Design Engineer', department: 'Design' }).family, 'design');
  assert.equal(classifyRoleFamily({ title: 'Solutions Engineer', department: 'Engineering' }).family, 'engineering');
  assert.equal(classifyRoleFamily({ title: 'Solutions Engineer', department: 'Sales' }).family, 'gtm_sales');
  assert.equal(classifyRoleFamily({ title: 'Growth Software Engineer' }).family, 'engineering');
  assert.equal(classifyRoleFamily({ title: 'Enterprise Account Executive' }).family, 'gtm_sales');
  assert.equal(classifyRoleFamily({ title: 'Chief of Staff' }).family, 'operations');
  assert.equal(classifyRoleFamily({ title: 'Corporate Counsel' }).family, 'people_legal_finance');
  assert.equal(classifyRoleFamily({ title: 'Specialist', department: 'Finance' }).family, 'people_legal_finance');
  assert.equal(classifyRoleFamily({ title: 'Barista' }).family, 'other');
});

// --- Multi-Dimensional Filter Engine Tests ---

test('evaluateJobFilters filters across all dimensions with structured rule IDs and reasons', () => {
  const seniorOnsiteSales = makeJob({
    title: 'Senior Account Executive',
    location: 'London, UK',
    workplaceType: 'OnSite',
    isRemote: false,
    department: 'Sales',
    employmentType: 'Contract',
    description: 'Requirements:\n- 6+ years of B2B sales experience',
  });

  const evaluation = evaluateJobFilters(seniorOnsiteSales, {
    maxYears: 2,
    maxSeniority: 'entry',
    workModes: ['remote', 'hybrid'],
    locationQuery: 'SF, NYC',
    employmentTypes: ['FullTime'],
    roleFamilies: ['engineering', 'product'],
    entryLevelOnly: true,
  });

  assert.equal(evaluation.visible, false);
  assert.equal(evaluation.hidden, true);
  assert.equal(evaluation.jobId, seniorOnsiteSales.id);

  const dims = new Set(evaluation.hiddenBy.map(r => r.dimension));
  assert.deepEqual(
    dims,
    new Set(['experience', 'seniority', 'workMode', 'location', 'employmentType', 'roleFamily', 'entryLevel']),
  );
  for (const reason of evaluation.hiddenBy) {
    assert.ok(reason.ruleId.startsWith('FLT-'));
    assert.equal(reason.ruleVersion, FILTER_ENGINE_VERSION);
    assert.ok(reason.reasonCode.length > 0);
    assert.ok(reason.evidence.length > 0);
  }
});

test('Location query supports aliases without short-token false substring matches', () => {
  const sfJob = makeJob({ location: 'San Francisco, CA' });
  const nycJob = makeJob({ location: 'New York, NY' });
  const dallasJob = makeJob({ location: 'Dallas, TX' });
  const austinJob = makeJob({ location: 'Austin, TX' });
  const remoteJob = makeJob({ location: 'United States', isRemote: true, workplaceType: 'Remote' });

  assert.equal(evaluateJobFilters(sfJob, { locationQuery: 'SF, Seattle' }).visible, true);
  assert.equal(evaluateJobFilters(nycJob, { locationQuery: 'NYC' }).visible, true);
  assert.equal(evaluateJobFilters(dallasJob, { locationQuery: 'LA' }).visible, false);
  assert.equal(evaluateJobFilters(austinJob, { locationQuery: 'US' }).visible, false);
  assert.equal(evaluateJobFilters(remoteJob, { locationQuery: 'SF, Remote' }).visible, true);
  assert.equal(evaluateJobFilters(remoteJob, { locationQuery: 'US' }).visible, true);
});

test('Conservative defaults keep unknown seniority, unknown metadata, and non-filterable YOE visible', () => {
  const unknownJob = makeJob({
    title: 'Product Manager',
    location: '',
    secondaryLocations: [],
    isRemote: null,
    workplaceType: null,
    employmentType: null,
    description: '4 years of experience preferred',
  });

  const conservative = evaluateJobFilters(unknownJob, {
    maxYears: 2,
    maxSeniority: 'entry',
    workModes: ['remote'],
    locationQuery: 'San Francisco',
    employmentTypes: ['FullTime'],
    entryLevelOnly: true,
  });
  assert.equal(conservative.visible, true);
  assert.deepEqual(conservative.hiddenBy, []);

  // Opting out of includeUnknownMetadata hides missing metadata explicitly
  const strict = evaluateJobFilters(unknownJob, {
    workModes: ['remote'],
    locationQuery: 'San Francisco',
    employmentTypes: ['FullTime'],
    includeUnknownMetadata: false,
  });
  assert.equal(strict.visible, false);
  assert.deepEqual(
    new Set(strict.hiddenBy.map(r => r.reasonCode)),
    new Set(['WORKMODE_UNKNOWN', 'LOCATION_UNKNOWN', 'EMPTYPE_UNKNOWN']),
  );
});

test('entryLevelOnly keeps explicit entry-level and unspecified generic roles while hiding senior/mid/intern', () => {
  const jobs = [
    makeJob({ id: '1', title: 'New Grad Software Engineer' }),
    makeJob({ id: '2', title: 'Software Engineer', description: '1-2 years of experience' }),
    makeJob({ id: '3', title: 'Founding Engineer', description: 'Ship fast.' }),
    makeJob({ id: '4', title: 'Software Engineer Intern', employmentType: 'Intern' }),
    makeJob({ id: '5', title: 'Senior Software Engineer' }),
    makeJob({ id: '6', title: 'Software Engineer', description: '4+ years of experience' }),
  ];

  const { evaluations, visibleCount, hiddenCount } = filterJobs(jobs, { entryLevelOnly: true });
  assert.equal(evaluations.length, 6);
  assert.equal(visibleCount, 3);
  assert.equal(hiddenCount, 3);
  assert.deepEqual(
    evaluations.filter(e => e.visible).map(e => e.jobId),
    ['1', '2', '3'],
  );
});

test('filterJobs is strictly immutable and 100% reversible', () => {
  const jobs = Object.freeze([
    Object.freeze(makeJob({ id: 'a', title: 'Staff Software Engineer', secondaryLocations: Object.freeze(['Remote']) })),
    Object.freeze(makeJob({ id: 'b', title: 'Associate Product Manager', secondaryLocations: Object.freeze([]) })),
  ]);

  const filtered = filterJobs(jobs, { maxSeniority: 'entry' });
  assert.equal(filtered.evaluations.length, 2);
  assert.equal(filtered.visibleCount, 1);
  assert.equal(filtered.hiddenCount, 1);

  const restored = filterJobs(jobs, {});
  assert.equal(restored.evaluations.length, 2);
  assert.equal(restored.visibleCount, 2);
  assert.equal(restored.hiddenCount, 0);
});

// --- REV-001 Regression & Safety Tightening Tests ---

test('REV-001 MINOR: US / United States location alias matches "Remote - U.S." and "U.S. Remote"', () => {
  const remoteUS1 = makeJob({ location: 'Remote - U.S.', workplaceType: 'Remote', isRemote: true });
  const remoteUS2 = makeJob({ location: 'U.S. Remote', workplaceType: 'Remote', isRemote: true });
  const australia = makeJob({ location: 'Sydney, Australia', workplaceType: 'OnSite', isRemote: false });

  assert.equal(evaluateJobFilters(remoteUS1, { locationQuery: 'US' }).visible, true);
  assert.equal(evaluateJobFilters(remoteUS1, { locationQuery: 'United States' }).visible, true);
  assert.equal(evaluateJobFilters(remoteUS2, { locationQuery: 'US' }).visible, true);
  assert.equal(evaluateJobFilters(remoteUS2, { locationQuery: 'United States' }).visible, true);
  assert.equal(evaluateJobFilters(australia, { locationQuery: 'US' }).visible, false);
});

test('REV-001 safety: non-filterable neutral YOE >=3 does not infer mid/senior and stays visible under entryLevelOnly/maxSeniority', () => {
  const neutralJob = makeJob({
    title: 'Software Engineer',
    description: '3 years in SaaS',
  });
  const evaluation = evaluateJobFilters(neutralJob, {
    maxSeniority: 'entry',
    entryLevelOnly: true,
  });
  assert.equal(evaluation.experience.filterable, false);
  assert.equal(evaluation.seniority.level, 'unknown');
  assert.equal(evaluation.seniority.ruleId, 'SEN-UNKNOWN');
  assert.equal(evaluation.visible, true);
});

test('REV-001 safety: mentor/manage/coach/hire new grads descriptions are NOT marked isEntryLevelFriendly', () => {
  for (const description of [
    'You will mentor new grads and help grow our platform team.',
    'Manage new grads and junior engineers across core services.',
    'Coach recent grads on distributed systems best practices.',
    'Hire new grads and build our university recruiting pipeline.',
  ]) {
    const assessment = inferSeniority({ title: 'Software Engineer', description });
    assert.equal(assessment.isEntryLevelFriendly, false, `Should not be entry-level for: ${description}`);
    assert.equal(assessment.level, 'unknown', `Expected unknown for: ${description}`);
  }

  // Genuine entry-level description still matches SEN-DESC-ENTRY
  const genuine = inferSeniority({
    title: 'Software Engineer',
    description: 'Open to new grads! We pair you with an experienced mentor.',
  });
  assert.equal(genuine.level, 'entry');
  assert.equal(genuine.isEntryLevelFriendly, true);
  assert.equal(genuine.ruleId, 'SEN-DESC-ENTRY');
});
