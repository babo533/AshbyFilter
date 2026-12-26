import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createBackgroundController, sanitizeFilterPreferences } from '../src/background.mjs';
import {
  LEGACY_MAX_YEARS_KEY,
  PREFERENCES_STORAGE_KEY,
  PROFILE_STORAGE_KEY,
} from '../src/core/profile.mjs';

const RUNTIME_ID = 'test-extension-id';
const EXT_ORIGIN = `chrome-extension://${RUNTIME_ID}`;
const UUID_1 = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';
const UUID_2 = '1805cb44-ab61-409b-8409-8d9067032d40';

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (data.has(k)) out[k] = structuredClone(data.get(k));
      }
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        data.set(k, structuredClone(v));
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) data.delete(k);
    },
  };
}

function makeSampleJobs() {
  return [
    {
      schemaVersion: 1,
      id: UUID_1,
      provider: 'ashby',
      board: 'acme',
      title: 'New Grad Software Engineer <img src=x onerror=alert(1)>',
      location: 'Remote - US',
      secondaryLocations: [],
      isRemote: true,
      workplaceType: 'Remote',
      department: 'Engineering',
      team: 'Core',
      employmentType: 'FullTime',
      publishedAt: '2026-01-10T00:00:00Z',
      jobUrl: `https://jobs.ashbyhq.com/acme/${UUID_1}`,
      applyUrl: `https://jobs.ashbyhq.com/acme/${UUID_1}/application`,
      description: '0-2 years of experience with TypeScript, React, Node.js, and PostgreSQL.',
    },
    {
      schemaVersion: 1,
      id: UUID_2,
      provider: 'ashby',
      board: 'acme',
      title: 'Staff Infrastructure Engineer',
      location: 'San Francisco, CA',
      secondaryLocations: [],
      isRemote: false,
      workplaceType: 'OnSite',
      department: 'Engineering',
      team: 'Infra',
      employmentType: 'FullTime',
      publishedAt: '2026-01-10T00:00:00Z',
      jobUrl: `https://jobs.ashbyhq.com/acme/${UUID_2}`,
      applyUrl: `https://jobs.ashbyhq.com/acme/${UUID_2}/application`,
      description: 'Requirements:\n- 8+ years of systems engineering experience in Rust or Go.',
    },
  ];
}

function makeSyntheticProfile() {
  return {
    schemaVersion: 1,
    defaultTrackId: 'swe',
    professionalExperience: { confirmedYears: 0 },
    tracks: {
      swe: {
        id: 'swe',
        label: 'SWE',
        targetRoleFamilies: ['engineering'],
        approvedSkills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL'],
        projectTags: ['LLMs'],
        domainKeywords: ['saas'],
        workHistory: [],
        projects: [{ id: 'p1', name: 'SecretSyntheticProject', techStack: ['LLMs'], dates: '2025' }],
        bulletBank: [
          {
            id: 'swe-exp-01',
            trackId: 'swe',
            section: 'experience',
            organization: 'Demo Co',
            roleOrProject: 'Engineer',
            dates: '2025',
            rawText: 'Built TypeScript and PostgreSQL APIs handling 5,000+ daily requests.',
            latexSource: null,
            latexMacro: '\\item',
            verifiedNumbers: ['5,000+'],
            verifiedEntities: ['TypeScript', 'PostgreSQL'],
            skills: ['TypeScript', 'PostgreSQL'],
          },
        ],
      },
    },
  };
}

const contentSender = {
  id: RUNTIME_ID,
  origin: 'https://jobs.ashbyhq.com',
  url: 'https://jobs.ashbyhq.com/acme',
  tab: { id: 10 },
  frameId: 0,
};

const trustedSender = {
  id: RUNTIME_ID,
  origin: EXT_ORIGIN,
  url: `${EXT_ORIGIN}/src/ui/profile.html`,
  tab: { id: 11 },
  frameId: 0,
};

const foreignSender = {
  id: 'other-extension-id',
  origin: 'chrome-extension://other-extension-id',
  url: 'chrome-extension://other-extension-id/evil.html',
};

test('Background controller enforces strict trusted-sender isolation on profile and inspector messages', async () => {
  const storage = createMemoryStorage();
  const openedTabs = [];
  const controller = createBackgroundController({
    storage,
    fetchBoard: async () => makeSampleJobs(),
    openTab: async url => { openedTabs.push(url); },
    extensionOrigin: EXT_ORIGIN,
    runtimeId: RUNTIME_ID,
  });

  // Content script MUST be rejected on profile and inspector data endpoints
  for (const type of [
    'ashbyfilter:get-profile',
    'ashbyfilter:save-profile',
    'ashbyfilter:delete-profile',
    'ashbyfilter:get-job-inspector',
  ]) {
    const res = await controller.handleMessage({ type, board: 'acme', jobId: UUID_1, profile: makeSyntheticProfile() }, contentSender);
    assert.equal(res.ok, false, `Content script must be rejected for ${type}`);
    assert.equal(res.error, 'untrusted_sender');
  }

  // Foreign extension MUST be rejected everywhere
  const foreignRes = await controller.handleMessage({ type: 'ashbyfilter:get-profile' }, foreignSender);
  assert.equal(foreignRes.ok, false);
  assert.equal(foreignRes.error, 'untrusted_sender');

  // Iframe sender (frameId !== 0) MUST be rejected on board data & open-inspector
  const iframeSender = { ...contentSender, frameId: 1 };
  const iframeBoardRes = await controller.handleMessage({ type: 'ashbyfilter:get-board-data' }, iframeSender);
  assert.equal(iframeBoardRes.ok, false);
  assert.equal(iframeBoardRes.error, 'untrusted_sender');
  const iframeInspectRes = await controller.handleMessage(
    { type: 'ashbyfilter:open-inspector', jobId: UUID_1 },
    iframeSender,
  );
  assert.equal(iframeInspectRes.ok, false);
  assert.equal(iframeInspectRes.error, 'untrusted_sender');

  // Trusted extension page CAN save, read, inspect, and delete profile
  const saved = await controller.handleMessage(
    { type: 'ashbyfilter:save-profile', profile: { ...makeSyntheticProfile(), email: 'strip@example.test' } },
    trustedSender,
  );
  assert.equal(saved.ok, true);
  assert.equal('email' in saved.profile, false, 'PII keys stripped on save');
  assert.equal(storage.data.has(PROFILE_STORAGE_KEY), true);

  const inspected = await controller.handleMessage(
    { type: 'ashbyfilter:get-job-inspector', board: 'acme', jobId: UUID_1 },
    trustedSender,
  );
  assert.equal(inspected.ok, true);
  assert.equal(inspected.hasProfile, true);
  assert.equal(inspected.matchResult.recommendedTrackId, 'swe');
  assert.equal(inspected.tailoredBullets.length, 1);
  assert.equal(inspected.tailoredBullets[0].verification.verified, true);
  assert.ok(inspected.applyPrepBrief.overleafBlock.includes('% Source: swe-exp-01'));

  // Content script opening inspector tab validates UUID and opens trusted extension URL
  const badOpen = await controller.handleMessage({ type: 'ashbyfilter:open-inspector', jobId: '../evil' }, contentSender);
  assert.equal(badOpen.ok, false);
  const goodOpen = await controller.handleMessage({ type: 'ashbyfilter:open-inspector', jobId: UUID_1 }, contentSender);
  assert.equal(goodOpen.ok, true);
  assert.equal(openedTabs[0], `${EXT_ORIGIN}/src/ui/inspector.html?board=acme&jobId=${UUID_1}`);

  // Delete Profile completely removes profile from storage
  const deleted = await controller.handleMessage({ type: 'ashbyfilter:delete-profile' }, trustedSender);
  assert.equal(deleted.ok, true);
  assert.equal(storage.data.has(PROFILE_STORAGE_KEY), false);
});

test('get-board-data leaks ZERO private resume fields to content script, migrates legacy maxYears, and never transmits profile over fetch', async () => {
  const storage = createMemoryStorage({ [LEGACY_MAX_YEARS_KEY]: 2 });
  const fetchCalls = [];
  const controller = createBackgroundController({
    storage,
    fetchBoard: async board => {
      fetchCalls.push(board);
      return makeSampleJobs();
    },
    extensionOrigin: EXT_ORIGIN,
    runtimeId: RUNTIME_ID,
  });

  // Save profile via trusted sender
  await controller.handleMessage(
    { type: 'ashbyfilter:save-profile', profile: makeSyntheticProfile() },
    trustedSender,
  );

  // Content script requests board data
  const boardRes = await controller.handleMessage({ type: 'ashbyfilter:get-board-data' }, contentSender);
  assert.equal(boardRes.ok, true);
  assert.equal(boardRes.hasProfile, true);
  assert.equal(boardRes.preferences.maxYears, 2, 'Legacy ashbyFilterMaxYears migrated cleanly');
  assert.equal(boardRes.jobs.length, 2);
  assert.equal(boardRes.jobs[0].filterDecision.visible, true);
  assert.equal(boardRes.jobs[1].filterDecision.hidden, true);
  assert.equal(boardRes.jobs[0].fitSummary.recommendedTrackLabel, 'SWE');
  assert.ok(boardRes.jobs[0].fitSummary.recommendedScore > 50);

  // Ensure ZERO raw resume bullets, project names, or skill arrays leak to content script
  const serializedBoard = JSON.stringify(boardRes);
  assert.equal(serializedBoard.includes('SecretSyntheticProject'), false);
  assert.equal(serializedBoard.includes('Built TypeScript and PostgreSQL APIs'), false);
  assert.equal(serializedBoard.includes('bulletBank'), false);

  // Backward-compatible ashbyfilter:get-experience still works
  const legacyExp = await controller.handleMessage({ type: 'ashbyfilter:get-experience' }, contentSender);
  assert.equal(legacyExp.ok, true);
  assert.equal(legacyExp.jobs.length, 2);

  // Only board slug was ever passed to fetchBoard (zero profile egress)
  assert.deepEqual(fetchCalls, ['acme']);

  // Sanitize preferences rejects invalid values cleanly
  const cleanPrefs = sanitizeFilterPreferences({
    maxYears: -5,
    maxSeniority: 'godmode',
    workModes: ['remote', 'mars'],
    employmentTypes: ['FullTime', 'Alien'],
    roleFamilies: ['engineering', 'magic'],
  });
  assert.equal(cleanPrefs.maxYears, null);
  assert.equal(cleanPrefs.maxSeniority, null);
  assert.deepEqual(cleanPrefs.workModes, ['remote']);
  assert.deepEqual(cleanPrefs.employmentTypes, ['FullTime']);
  assert.deepEqual(cleanPrefs.roleFamilies, ['engineering']);

  // Save preferences persists under PREFERENCES_STORAGE_KEY
  await controller.handleMessage(
    { type: 'ashbyfilter:save-preferences', preferences: { maxYears: 3, workModes: ['remote'] } },
    contentSender,
  );
  assert.equal(storage.data.get(PREFERENCES_STORAGE_KEY).maxYears, 3);
});

test('Static MV3 security audit: minimal manifest permissions, TRUSTED_CONTEXTS, zero innerHTML/eval, and clean syntax on all JS/MJS files', async () => {
  const manifest = JSON.parse(await fs.readFile('manifest.json', 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.minimum_chrome_version, '102');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.host_permissions, ['https://api.ashbyhq.com/*']);
  assert.equal(manifest.action.default_popup, 'src/ui/popup.html');
  assert.equal(manifest.options_page, 'src/ui/profile.html');
  assert.equal('web_accessible_resources' in manifest, false);

  const bgSource = await fs.readFile('src/background.mjs', 'utf8');
  assert.ok(bgSource.includes("accessLevel: 'TRUSTED_CONTEXTS'"));

  const uiAndContentFiles = [
    'src/background.mjs',
    'src/content.js',
    'src/ui/popup.mjs',
    'src/ui/profile.mjs',
    'src/ui/inspector.mjs',
  ];

  const forbiddenDomSinks = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval)\b/;
  for (const file of uiAndContentFiles) {
    const content = await fs.readFile(file, 'utf8');
    assert.equal(forbiddenDomSinks.test(content), false, `Forbidden DOM/eval sink found in ${file}`);
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  }
});
