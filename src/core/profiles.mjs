import { matchJobLocation, matchRoleTargets, normalizeProfile } from './skills.mjs';

export const MAX_PROFILES = 5;
export const MAX_TRIAGE_ITEMS = 400;
export const MAX_INDEX_BOARDS = 80;
export const MAX_INDEX_ROLES_PER_BOARD = 45;

export const STORAGE_KEYS = {
  profiles: 'ashbyFilterProfiles',
  legacyProfile: 'ashbyFilterProfile',
  maxYears: 'ashbyFilterMaxYears',
  hideUnlisted: 'ashbyFilterHideUnlisted',
  showDetail: 'ashbyFilterShowDetail',
  sortMode: 'ashbyFilterSortMode',
  matchedOnly: 'ashbyFilterMatchedOnly',
  trends: 'ashbyFilterMarketTrends',
  triage: 'ashbyFilterTriage',
  boardIndex: 'ashbyFilterBoardIndex',
};

function sanitizeProfileName(raw, fallback = 'Main Profile') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 32);
  return cleaned || fallback;
}

function sanitizeResumeLabel(raw) {
  if (typeof raw !== 'string') return null;
  const base = raw.split(/[\\/]/).pop() || '';
  const cleaned = base.replace(/\s+/g, ' ').trim().slice(0, 48);
  return cleaned || null;
}

export function clampMaxYears(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const int = Math.round(num);
  if (int < 0) return 0;
  if (int > 99) return 99;
  return int;
}

export function makeProfileId(seed = '') {
  const slug = String(seed)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  const rand = Math.random().toString(36).slice(2, 7);
  return (slug || 'profile') + '-' + rand;
}

export function normalizeProfileEntry(raw, fallbackName = 'Main Profile', fallbackId = 'default') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const core = normalizeProfile(src);
  const id =
    typeof src.id === 'string' && /^[a-z0-9_-]{1,36}$/i.test(src.id.trim())
      ? src.id.trim()
      : fallbackId;
  const name = sanitizeProfileName(src.name, fallbackName);
  const maxYears = clampMaxYears(
    src.maxYears !== undefined ? src.maxYears : src.professionalYears,
  );
  return {
    id,
    name,
    maxYears,
    professionalYears: core.professionalYears,
    skills: core.skills,
    projectTags: core.projectTags,
    targetRoles: core.targetRoles,
    preferredLocations: core.preferredLocations,
    workMode: core.workMode,
    resumeLabel: sanitizeResumeLabel(src.resumeLabel),
    updatedAt: core.updatedAt,
  };
}

export function normalizeProfilesState(rawState, legacyProfile = null, legacyMaxYears = null) {
  const list = [];
  const seenIds = new Set();

  if (rawState && typeof rawState === 'object' && Array.isArray(rawState.profiles) && rawState.profiles.length) {
    for (let i = 0; i < rawState.profiles.length && list.length < MAX_PROFILES; i++) {
      const entry = normalizeProfileEntry(
        rawState.profiles[i],
        i === 0 ? 'Main Profile' : `Resume ${i + 1}`,
        i === 0 ? 'default' : `track-${i + 1}`,
      );
      if (seenIds.has(entry.id)) {
        entry.id = makeProfileId(entry.name);
      }
      seenIds.add(entry.id);
      list.push(entry);
    }
  } else {
    const legacyNormalized = normalizeProfile(legacyProfile);
    const hasLegacy =
      legacyNormalized.skills.length > 0 ||
      legacyNormalized.projectTags.length > 0 ||
      legacyNormalized.targetRoles.length > 0 ||
      legacyNormalized.preferredLocations.length > 0 ||
      legacyMaxYears !== null && legacyMaxYears !== undefined;
    list.push(
      normalizeProfileEntry(
        {
          id: 'default',
          name: 'Main Profile',
          maxYears: clampMaxYears(legacyMaxYears ?? legacyNormalized.professionalYears),
          professionalYears: legacyNormalized.professionalYears,
          skills: legacyNormalized.skills,
          projectTags: legacyNormalized.projectTags,
          targetRoles: legacyNormalized.targetRoles,
          preferredLocations: legacyNormalized.preferredLocations,
          workMode: legacyNormalized.workMode,
          updatedAt: hasLegacy ? legacyNormalized.updatedAt || new Date().toISOString() : null,
        },
        'Main Profile',
        'default',
      ),
    );
  }

  let activeProfileId =
    typeof rawState?.activeProfileId === 'string' && list.some(p => p.id === rawState.activeProfileId)
      ? rawState.activeProfileId
      : list[0].id;

  return {
    version: 2,
    activeProfileId,
    profiles: list,
  };
}

export function getActiveProfile(profilesState) {
  const state = normalizeProfilesState(profilesState);
  return state.profiles.find(p => p.id === state.activeProfileId) ?? state.profiles[0];
}

export function summarizeProfileEntry(profile) {
  const distinct = new Set();
  for (const s of profile.skills) distinct.add(s.toLowerCase());
  for (const p of profile.projectTags) distinct.add(p.toLowerCase());
  const targetRoles = Array.isArray(profile.targetRoles) ? profile.targetRoles : [];
  const preferredLocations = Array.isArray(profile.preferredLocations) ? profile.preferredLocations : [];
  return {
    id: profile.id,
    name: profile.name,
    maxYears: profile.maxYears,
    hasProfile: distinct.size > 0 || targetRoles.length > 0,
    skillCount: profile.skills.length,
    projectCount: profile.projectTags.length,
    totalTags: distinct.size,
    targetRoles,
    preferredLocations,
    workMode: profile.workMode || 'any',
    resumeLabel: profile.resumeLabel ?? null,
  };
}

export function summarizeProfilesState(profilesState) {
  const state = normalizeProfilesState(profilesState);
  const active = getActiveProfile(state);
  const activeSummary = summarizeProfileEntry(active);
  return {
    activeProfileId: state.activeProfileId,
    activeProfile: activeSummary,
    hasProfile: activeSummary.hasProfile,
    totalTags: activeSummary.totalTags,
    skillCount: activeSummary.skillCount,
    projectCount: activeSummary.projectCount,
    targetRoles: activeSummary.targetRoles,
    preferredLocations: activeSummary.preferredLocations,
    workMode: activeSummary.workMode,
    maxYears: active.maxYears,
    profiles: state.profiles.map(summarizeProfileEntry),
  };
}

export function scoreProfileFit(profile, job) {
  const skillSet = new Set((profile.skills || []).map(s => String(s).toLowerCase()));
  const projectSet = new Set((profile.projectTags || []).map(p => String(p).toLowerCase()));
  const kws = Array.isArray(job?.jdKeywords)
    ? job.jdKeywords.map(k => (typeof k === 'string' ? k : k?.name)).filter(Boolean)
    : [];

  const matchedSkills = [];
  const matchedProjects = [];
  const seen = new Set();
  for (const kw of kws) {
    const low = kw.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    if (skillSet.has(low)) matchedSkills.push(kw);
    else if (projectSet.has(low)) matchedProjects.push(kw);
  }
  const score = matchedSkills.length + matchedProjects.length;
  const jdKeywordCount = kws.length;
  const jdCoveragePct = jdKeywordCount ? Math.round((score / jdKeywordCount) * 100) : 0;

  const roleCheck = matchRoleTargets(job?.title || '', job?.department || '', profile.targetRoles || []);
  const hasLocPrefs =
    (Array.isArray(profile.preferredLocations) && profile.preferredLocations.length > 0) ||
    (profile.workMode && profile.workMode !== 'any');
  const locCheck = hasLocPrefs
    ? matchJobLocation(job?.location || '', profile.preferredLocations || [], {
        secondaryLocations: job?.secondaryLocations || [],
        isRemote: Boolean(job?.isRemote),
        workplaceType: job?.workplaceType || '',
        workMode: profile.workMode || 'any',
      })
    : { passes: true, locationMatched: true, matchedLocations: [] };

  const exp = job?.experience;
  const overLimit = Boolean(
    profile.maxYears !== null &&
      exp?.filterable &&
      typeof exp.minimum === 'number' &&
      exp.minimum > profile.maxYears,
  );
  const eligible = !overLimit;
  const hasAnySignal = score > 0 || roleCheck.roleMatched;
  const locBoost = hasLocPrefs && locCheck.passes ? 80 : 0;
  const compositeScore = eligible && hasAnySignal
    ? (roleCheck.roleMatched ? 300 : 0) + locBoost + score * 100 + jdCoveragePct
    : 0;

  return {
    eligible,
    overLimit,
    score,
    jdKeywordCount,
    jdCoveragePct,
    roleMatched: roleCheck.roleMatched,
    matchedRoles: roleCheck.matchedRoles,
    locationPasses: locCheck.passes,
    matchedSkills,
    matchedProjects,
    compositeScore,
  };
}

export function findBestProfileForJob(profilesState, job) {
  const state = normalizeProfilesState(profilesState);
  if (state.profiles.length < 2) return null;
  const active = getActiveProfile(state);
  const activeFit = scoreProfileFit(active, job);

  let bestAlt = null;
  for (const candidate of state.profiles) {
    if (candidate.id === active.id) continue;
    const hasConfigured =
      candidate.skills.length > 0 ||
      candidate.projectTags.length > 0 ||
      (candidate.targetRoles?.length ?? 0) > 0;
    if (!hasConfigured) continue;
    const fit = scoreProfileFit(candidate, job);
    if (!fit.eligible || fit.compositeScore === 0) continue;

    const clearlyBetter =
      (!activeFit.eligible && fit.eligible && (fit.score >= 2 || fit.roleMatched)) ||
      (fit.roleMatched && !activeFit.roleMatched && fit.score >= activeFit.score) ||
      (fit.score >= activeFit.score + 2 && fit.compositeScore >= activeFit.compositeScore + 150);

    if (clearlyBetter && (!bestAlt || fit.compositeScore > bestAlt.compositeScore)) {
      bestAlt = {
        profileId: candidate.id,
        profileName: candidate.name,
        score: fit.score,
        jdKeywordCount: fit.jdKeywordCount,
        jdCoveragePct: fit.jdCoveragePct,
        roleMatched: fit.roleMatched,
        matchedRoles: fit.matchedRoles,
        compositeScore: fit.compositeScore,
      };
    }
  }
  return bestAlt;
}

export function selectIndexedRolesForProfiles(jobs, profilesState, maxRoles = MAX_INDEX_ROLES_PER_BOARD) {
  if (!Array.isArray(jobs) || !jobs.length) return [];
  const state = normalizeProfilesState(profilesState);
  const configured = state.profiles.filter(
    p => p.skills.length > 0 || p.projectTags.length > 0 || (p.targetRoles?.length ?? 0) > 0,
  );
  const selected = [];
  const seenIds = new Set();

  const pushJob = job => {
    if (!job || seenIds.has(job.id) || selected.length >= maxRoles) return false;
    seenIds.add(job.id);
    selected.push(job);
    return true;
  };

  if (configured.length > 0) {
    const perSlotQuota = Math.max(18, Math.floor(maxRoles / configured.length));
    for (const slot of configured) {
      const ranked = jobs
        .map(job => ({ job, fit: scoreProfileFit(slot, job) }))
        .filter(item => item.fit.compositeScore > 0)
        .sort((a, b) => b.fit.compositeScore - a.fit.compositeScore || a.job.title.localeCompare(b.job.title));
      let taken = 0;
      for (const item of ranked) {
        if (taken >= perSlotQuota || selected.length >= maxRoles) break;
        if (pushJob(item.job)) taken++;
      }
    }
  }

  // Fill remaining slots with keyword-rich diverse roles across departments
  if (selected.length < maxRoles) {
    const fallback = [...jobs].sort(
      (a, b) => (b.jdKeywords?.length ?? 0) - (a.jdKeywords?.length ?? 0) || a.title.localeCompare(b.title),
    );
    for (const job of fallback) {
      if (selected.length >= maxRoles) break;
      pushJob(job);
    }
  }

  return selected;
}

export function jobTriageKey(board, jobId) {
  return `${String(board || '').toLowerCase()}:${String(jobId || '').toLowerCase()}`;
}

const VALID_TRIAGE_STATUSES = new Set(['saved', 'applied', 'dismissed']);

export function normalizeTriageEntry(raw, fallbackKey = '') {
  if (!raw || typeof raw !== 'object') return null;
  const status = VALID_TRIAGE_STATUSES.has(raw.status) ? raw.status : null;
  const viewedAt = typeof raw.viewedAt === 'string' ? raw.viewedAt : null;
  if (!status && !viewedAt) return null;

  const metaSrc = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
  const [keyBoard = '', keyJobId = ''] = String(fallbackKey).split(':');
  const board = String(metaSrc.board || keyBoard).slice(0, 100);
  const jobId = String(metaSrc.jobId || keyJobId).toLowerCase().slice(0, 64);
  if (!board || !jobId) return null;

  const url =
    typeof metaSrc.url === 'string' && /^https:\/\/jobs\.ashbyhq\.com\//i.test(metaSrc.url)
      ? metaSrc.url.slice(0, 300)
      : `https://jobs.ashbyhq.com/${encodeURIComponent(board)}/${encodeURIComponent(jobId)}`;

  return {
    status,
    viewedAt,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : null,
    appliedAt: typeof raw.appliedAt === 'string' ? raw.appliedAt : null,
    dismissedAt: typeof raw.dismissedAt === 'string' ? raw.dismissedAt : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : viewedAt || new Date().toISOString(),
    note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 280) : '',
    meta: {
      board,
      jobId,
      title: typeof metaSrc.title === 'string' ? metaSrc.title.replace(/\s+/g, ' ').trim().slice(0, 140) : '',
      location: typeof metaSrc.location === 'string' ? metaSrc.location.replace(/\s+/g, ' ').trim().slice(0, 90) : '',
      department: typeof metaSrc.department === 'string' ? metaSrc.department.replace(/\s+/g, ' ').trim().slice(0, 64) : '',
      url,
      yoeText: typeof metaSrc.yoeText === 'string' ? metaSrc.yoeText.slice(0, 32) : '',
      matchScore: Number.isFinite(Number(metaSrc.matchScore)) ? Number(metaSrc.matchScore) : 0,
      jdKeywordCount: Number.isFinite(Number(metaSrc.jdKeywordCount)) ? Number(metaSrc.jdKeywordCount) : 0,
    },
  };
}

export function normalizeTriageMap(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const entries = [];
  for (const [key, val] of Object.entries(raw)) {
    const clean = normalizeTriageEntry(val, key);
    if (clean) entries.push([jobTriageKey(clean.meta.board, clean.meta.jobId), clean]);
  }
  entries.sort((a, b) => {
    const aPriority = a[1].status === 'saved' || a[1].status === 'applied' ? 1 : 0;
    const bPriority = b[1].status === 'saved' || b[1].status === 'applied' ? 1 : 0;
    if (aPriority !== bPriority) return bPriority - aPriority;
    return String(b[1].updatedAt || '').localeCompare(String(a[1].updatedAt || ''));
  });
  const out = {};
  for (const [key, clean] of entries.slice(0, MAX_TRIAGE_ITEMS)) {
    out[key] = clean;
  }
  return out;
}

function escapeCsvCell(value) {
  let str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
  if (/[",]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export function triageToCsv(triageMap) {
  const clean = normalizeTriageMap(triageMap);
  const rows = [
    ['Status', 'Company', 'Role Title', 'Department', 'Location', 'YOE', 'JD Match', 'Updated', 'Note', 'URL'],
  ];
  for (const entry of Object.values(clean)) {
    if (!entry.status) continue;
    const matchStr = entry.meta.jdKeywordCount
      ? `${entry.meta.matchScore}/${entry.meta.jdKeywordCount} JD`
      : entry.meta.matchScore
        ? `${entry.meta.matchScore} match`
        : '';
    rows.push([
      entry.status,
      entry.meta.board,
      entry.meta.title,
      entry.meta.department,
      entry.meta.location,
      entry.meta.yoeText,
      matchStr,
      (entry.appliedAt || entry.savedAt || entry.updatedAt || '').slice(0, 10),
      entry.note,
      entry.meta.url,
    ]);
  }
  return rows.map(row => row.map(escapeCsvCell).join(',')).join('\n');
}
