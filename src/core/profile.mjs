import { ROLE_FAMILIES } from './filters.mjs';
import { normalizeSkill } from './skills-taxonomy.mjs';

export const PROFILE_SCHEMA_VERSION = 1;
export const PROFILE_STORAGE_KEY = 'ashbyFilterProfileV1';
export const PREFERENCES_STORAGE_KEY = 'ashbyFilterPrefsV1';
export const LEGACY_MAX_YEARS_KEY = 'ashbyFilterMaxYears';
export const MAX_PROFILE_STORAGE_BYTES = 512 * 1024;

const VALID_WORK_CATEGORIES = new Set(['full_time', 'internship', 'part_time', 'research']);
const VALID_ROLE_FAMILIES = new Set(ROLE_FAMILIES);
const VALID_BULLET_SECTIONS = new Set(['experience', 'projects']);

const MONTH_MAP = new Map([
  ['jan', 0], ['january', 0],
  ['feb', 1], ['february', 1],
  ['mar', 2], ['march', 2],
  ['apr', 3], ['april', 3],
  ['may', 4],
  ['jun', 5], ['june', 5],
  ['jul', 6], ['july', 6],
  ['aug', 7], ['august', 7],
  ['sep', 8], ['sept', 8], ['september', 8],
  ['oct', 9], ['october', 9],
  ['nov', 10], ['november', 10],
  ['dec', 11], ['december', 11],
]);

function cleanString(value, maxLength = 300) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function dedupeStrings(values, { normalizeAsSkill = false, maxItems = 120, maxLength = 120 } = {}) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const item of values) {
    if (out.length >= maxItems) break;
    const raw = cleanString(item, maxLength);
    if (!raw) continue;
    const normalized = normalizeAsSkill ? normalizeSkill(raw) : raw;
    const key = normalized.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

export function parseMonthIndex(dateStr, nowDate = new Date()) {
  if (typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  if (/^(?:present|current|now|ongoing)$/i.test(trimmed)) {
    return nowDate.getUTCFullYear() * 12 + nowDate.getUTCMonth();
  }

  // ISO YYYY-MM or YYYY-MM-DD
  const iso = trimmed.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]) - 1;
    if (year >= 1970 && year <= 2100 && month >= 0 && month <= 11) {
      return year * 12 + month;
    }
  }

  // "Aug 2025" / "August 2025" / "Aug. 2025"
  const monthYear = trimmed.match(/^([A-Za-z]+)\.?\s+(\d{4})$/);
  if (monthYear) {
    const month = MONTH_MAP.get(monthYear[1].toLowerCase());
    const year = Number(monthYear[2]);
    if (month !== undefined && year >= 1970 && year <= 2100) {
      return year * 12 + month;
    }
  }

  // "08/2025"
  const slash = trimmed.match(/^(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const month = Number(slash[1]) - 1;
    const year = Number(slash[2]);
    if (year >= 1970 && year <= 2100 && month >= 0 && month <= 11) {
      return year * 12 + month;
    }
  }

  // Plain year "2025"
  const yearOnly = trimmed.match(/^(\d{4})$/);
  if (yearOnly) {
    const year = Number(yearOnly[1]);
    if (year >= 1970 && year <= 2100) {
      return year * 12;
    }
  }

  return null;
}

function mergeIntervalsMonths(intervals) {
  if (intervals.length === 0) return 0;
  const sorted = intervals
    .slice()
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [sorted[0].slice()];
  for (let i = 1; i < sorted.length; i += 1) {
    const [start, end] = sorted[i];
    const last = merged[merged.length - 1];
    if (start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  let total = 0;
  for (const [start, end] of merged) {
    total += Math.max(0, end - start);
  }
  return total;
}

export function computeEntryDurationMonths(startDate, endDate, nowDate = new Date()) {
  const start = parseMonthIndex(startDate, nowDate);
  const end = parseMonthIndex(endDate, nowDate);
  if (start === null || end === null || end < start) return 0;
  return Math.max(1, end - start);
}

/**
 * Computes tenure strictly separating full-time roles from internships and projects.
 * Overlapping full-time roles are merged so concurrent jobs are never double-counted.
 * Internships and projects NEVER inflate full-time tenure or confirmedYears.
 */
export function computeTenureSummary(workHistory = [], projects = [], nowDate = new Date()) {
  const entries = Array.isArray(workHistory) ? workHistory : [];
  const fullTimeIntervals = [];
  let fullTimeFallbackMonths = 0;
  const internshipIntervals = [];
  let internshipFallbackMonths = 0;

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const category = VALID_WORK_CATEGORIES.has(entry.category) ? entry.category : 'full_time';
    const start = parseMonthIndex(entry.startDate, nowDate);
    const end = parseMonthIndex(entry.endDate, nowDate);
    const hasValidRange = start !== null && end !== null && end >= start;
    const explicitMonths =
      typeof entry.durationMonths === 'number' && Number.isFinite(entry.durationMonths) && entry.durationMonths >= 0
        ? Math.round(entry.durationMonths)
        : 0;

    if (category === 'full_time') {
      if (hasValidRange) {
        fullTimeIntervals.push([start, Math.max(start + 1, end)]);
      } else {
        fullTimeFallbackMonths += explicitMonths;
      }
    } else if (category === 'internship') {
      if (hasValidRange) {
        internshipIntervals.push([start, Math.max(start + 1, end)]);
      } else {
        internshipFallbackMonths += explicitMonths;
      }
    }
  }

  const computedFullTimeMonths = mergeIntervalsMonths(fullTimeIntervals) + fullTimeFallbackMonths;
  const internshipMonths = mergeIntervalsMonths(internshipIntervals) + internshipFallbackMonths;
  const projectCount = Array.isArray(projects) ? projects.length : 0;
  const suggestedFullTimeYears = Math.min(50, Math.floor(computedFullTimeMonths / 12));

  return {
    computedFullTimeMonths,
    internshipMonths,
    projectCount,
    suggestedFullTimeYears,
  };
}

function sanitizeWorkHistoryEntry(entry, index) {
  const category = VALID_WORK_CATEGORIES.has(entry?.category) ? entry.category : 'full_time';
  const startDate = cleanString(entry?.startDate, 40);
  const endDate = cleanString(entry?.endDate, 40);
  const computedDuration = computeEntryDurationMonths(startDate, endDate);
  const rawDuration =
    typeof entry?.durationMonths === 'number' && Number.isFinite(entry.durationMonths) && entry.durationMonths >= 0
      ? Math.round(entry.durationMonths)
      : computedDuration;

  return {
    id: cleanString(entry?.id, 60) || `work-${index + 1}`,
    organization: cleanString(entry?.organization, 120),
    role: cleanString(entry?.role, 120),
    category,
    startDate,
    endDate,
    durationMonths: Math.min(600, rawDuration),
    location: cleanString(entry?.location, 100),
  };
}

function sanitizeProjectEntry(entry, index) {
  return {
    id: cleanString(entry?.id, 60) || `proj-${index + 1}`,
    name: cleanString(entry?.name, 140),
    techStack: dedupeStrings(entry?.techStack, { normalizeAsSkill: true, maxItems: 30 }),
    dates: cleanString(entry?.dates, 60),
  };
}

function sanitizeBulletEntry(entry, trackId, index) {
  const section = VALID_BULLET_SECTIONS.has(entry?.section) ? entry.section : 'experience';
  return {
    id: cleanString(entry?.id, 80) || `${trackId}-${section === 'projects' ? 'proj' : 'exp'}-${String(index + 1).padStart(2, '0')}`,
    trackId,
    section,
    organization: cleanString(entry?.organization, 120),
    roleOrProject: cleanString(entry?.roleOrProject, 140),
    dates: cleanString(entry?.dates, 60),
    rawText: cleanString(entry?.rawText, 600),
    latexSource: typeof entry?.latexSource === 'string' && entry.latexSource.trim()
      ? entry.latexSource.trim().slice(0, 1200)
      : null,
    latexMacro: cleanString(entry?.latexMacro, 40) || '\\item',
    verifiedNumbers: dedupeStrings(entry?.verifiedNumbers, { maxItems: 30, maxLength: 40 }),
    verifiedEntities: dedupeStrings(entry?.verifiedEntities, { maxItems: 50, maxLength: 80 }),
    skills: dedupeStrings(entry?.skills, { normalizeAsSkill: true, maxItems: 30 }),
  };
}

function sanitizeEducationEntry(entry, index) {
  return {
    id: cleanString(entry?.id, 60) || `edu-${index + 1}`,
    institution: cleanString(entry?.institution, 140),
    degree: cleanString(entry?.degree, 120),
    field: cleanString(entry?.field, 120),
    graduationDate: cleanString(entry?.graduationDate, 40),
    gpa: typeof entry?.gpa === 'string' && entry.gpa.trim() ? entry.gpa.trim().slice(0, 20) : null,
  };
}

function normalizeTrackId(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'default';
}

function sanitizeTrack(rawTrack, fallbackId) {
  const id = normalizeTrackId(rawTrack?.id ?? fallbackId);
  const label = cleanString(rawTrack?.label, 60) || id.toUpperCase();
  const targetRoleFamilies = Array.isArray(rawTrack?.targetRoleFamilies)
    ? [...new Set(rawTrack.targetRoleFamilies.filter(f => VALID_ROLE_FAMILIES.has(f)))]
    : [];
  const workHistory = Array.isArray(rawTrack?.workHistory)
    ? rawTrack.workHistory.slice(0, 40).map((e, i) => sanitizeWorkHistoryEntry(e, i))
    : [];
  const projects = Array.isArray(rawTrack?.projects)
    ? rawTrack.projects.slice(0, 40).map((e, i) => sanitizeProjectEntry(e, i))
    : [];
  const bulletBank = Array.isArray(rawTrack?.bulletBank)
    ? rawTrack.bulletBank
        .slice(0, 120)
        .map((e, i) => sanitizeBulletEntry(e, id, i))
        .filter(b => b.rawText.length > 0)
    : [];

  return {
    id,
    label,
    targetRoleFamilies,
    approvedSkills: dedupeStrings(rawTrack?.approvedSkills, { normalizeAsSkill: true, maxItems: 120 }),
    projectTags: dedupeStrings(rawTrack?.projectTags, { normalizeAsSkill: true, maxItems: 80 }),
    domainKeywords: dedupeStrings(rawTrack?.domainKeywords, { maxItems: 60 }).map(s => s.toLowerCase()),
    workHistory,
    projects,
    bulletBank,
  };
}

export function createEmptyProfile() {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    defaultTrackId: 'swe',
    professionalExperience: {
      confirmedYears: 0,
      computedFullTimeMonths: 0,
      internshipMonths: 0,
      projectCount: 0,
    },
    education: [],
    tracks: {},
  };
}

export function sanitizeProfileForStorage(profile) {
  const safe = profile && typeof profile === 'object' ? profile : {};
  const rawTracks = safe.tracks && typeof safe.tracks === 'object' && !Array.isArray(safe.tracks)
    ? safe.tracks
    : {};

  const tracks = {};
  const allWorkHistory = [];
  const allProjects = [];
  const seenWorkKeys = new Set();
  const seenProjectKeys = new Set();

  for (const [key, value] of Object.entries(rawTracks)) {
    if (!value || typeof value !== 'object') continue;
    const track = sanitizeTrack(value, key);
    tracks[track.id] = track;

    for (const work of track.workHistory) {
      const dedupeKey = `${work.organization.toLowerCase()}|${work.role.toLowerCase()}|${work.category}|${work.startDate.toLowerCase()}|${work.endDate.toLowerCase()}`;
      if (!seenWorkKeys.has(dedupeKey)) {
        seenWorkKeys.add(dedupeKey);
        allWorkHistory.push(work);
      }
    }
    for (const proj of track.projects) {
      const dedupeKey = proj.name.toLowerCase();
      if (dedupeKey && !seenProjectKeys.has(dedupeKey)) {
        seenProjectKeys.add(dedupeKey);
        allProjects.push(proj);
      }
    }
  }

  const tenure = computeTenureSummary(allWorkHistory, allProjects);
  const rawConfirmed = safe.professionalExperience?.confirmedYears;
  const confirmedYears =
    typeof rawConfirmed === 'number' && Number.isFinite(rawConfirmed)
      ? Math.min(50, Math.max(0, Math.round(rawConfirmed * 10) / 10))
      : tenure.suggestedFullTimeYears;

  const trackIds = Object.keys(tracks);
  const requestedDefault = normalizeTrackId(safe.defaultTrackId);
  const defaultTrackId = trackIds.includes(requestedDefault)
    ? requestedDefault
    : trackIds[0] ?? 'swe';

  const education = Array.isArray(safe.education)
    ? safe.education.slice(0, 15).map((e, i) => sanitizeEducationEntry(e, i)).filter(e => e.institution || e.degree)
    : [];

  const sanitized = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    updatedAt: typeof safe.updatedAt === 'string' && Number.isFinite(Date.parse(safe.updatedAt))
      ? safe.updatedAt
      : new Date().toISOString(),
    defaultTrackId,
    professionalExperience: {
      confirmedYears,
      computedFullTimeMonths: tenure.computedFullTimeMonths,
      internshipMonths: tenure.internshipMonths,
      projectCount: tenure.projectCount,
    },
    education,
    tracks,
  };

  const serializedBytes = new TextEncoder().encode(JSON.stringify(sanitized)).byteLength;
  if (serializedBytes > MAX_PROFILE_STORAGE_BYTES) {
    throw new Error(`Serialized profile exceeds ${MAX_PROFILE_STORAGE_BYTES} bytes limit`);
  }

  return sanitized;
}

export function validateProfile(profile) {
  const errors = [];
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return { valid: false, errors: ['Profile must be an object'] };
  }
  if (profile.schemaVersion !== PROFILE_SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion: ${profile.schemaVersion}`);
  }
  const exp = profile.professionalExperience;
  if (!exp || typeof exp !== 'object') {
    errors.push('Missing professionalExperience');
  } else {
    if (typeof exp.confirmedYears !== 'number' || !Number.isFinite(exp.confirmedYears) || exp.confirmedYears < 0 || exp.confirmedYears > 50) {
      errors.push('professionalExperience.confirmedYears must be a number in 0..50');
    }
    if (typeof exp.computedFullTimeMonths !== 'number' || !Number.isFinite(exp.computedFullTimeMonths) || exp.computedFullTimeMonths < 0) {
      errors.push('professionalExperience.computedFullTimeMonths must be a finite number >= 0');
    }
    if (typeof exp.internshipMonths !== 'number' || !Number.isFinite(exp.internshipMonths) || exp.internshipMonths < 0) {
      errors.push('professionalExperience.internshipMonths must be a finite number >= 0');
    }
  }
  if (!profile.tracks || typeof profile.tracks !== 'object' || Array.isArray(profile.tracks)) {
    errors.push('tracks must be a map object');
  } else {
    for (const [key, track] of Object.entries(profile.tracks)) {
      if (!track || typeof track !== 'object') {
        errors.push(`Track '${key}' must be an object`);
        continue;
      }
      if (!Array.isArray(track.approvedSkills)) errors.push(`Track '${key}' missing approvedSkills array`);
      if (!Array.isArray(track.projectTags)) errors.push(`Track '${key}' missing projectTags array`);
      if (!Array.isArray(track.targetRoleFamilies)) errors.push(`Track '${key}' missing targetRoleFamilies array`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function migrateProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyProfile();
  }
  // Future-proof migration hook: v0 or unversioned drafts migrate into v1 via sanitizeProfileForStorage
  return sanitizeProfileForStorage({
    ...raw,
    schemaVersion: PROFILE_SCHEMA_VERSION,
  });
}
