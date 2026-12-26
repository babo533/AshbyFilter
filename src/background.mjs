import { extractExperience } from './core/experience.mjs';
import { ROLE_FAMILIES, evaluateJobFilters } from './core/filters.mjs';
import { scoreJobForProfile } from './core/matcher.mjs';
import { buildApplyPrepBrief, tailorBulletsForJob } from './core/overleaf.mjs';
import {
  LEGACY_MAX_YEARS_KEY,
  PREFERENCES_STORAGE_KEY,
  PROFILE_STORAGE_KEY,
  migrateProfile,
  sanitizeProfileForStorage,
} from './core/profile.mjs';
import { SENIORITY_ORDER } from './core/seniority.mjs';
import { boardFromUrl, fetchListedJobs, normalizeBoardSlug } from './providers/ashby.mjs';

const CACHE_DURATION_MS = 5 * 60 * 1000;
const MAXIMUM_BOARDS = 20;
const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_WORK_MODES = new Set(['remote', 'hybrid', 'onsite']);
const VALID_EMPLOYMENT_TYPES = new Set(['FullTime', 'PartTime', 'Intern', 'Contract', 'Temporary']);
const VALID_ROLE_FAMILIES = new Set(ROLE_FAMILIES);

export function sanitizeFilterPreferences(raw) {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const maxYears =
    typeof safe.maxYears === 'number' && Number.isInteger(safe.maxYears) && safe.maxYears >= 0 && safe.maxYears <= 99
      ? safe.maxYears
      : null;
  const maxSeniority =
    typeof safe.maxSeniority === 'string' && Object.hasOwn(SENIORITY_ORDER, safe.maxSeniority)
      ? safe.maxSeniority
      : null;
  const workModes = Array.isArray(safe.workModes)
    ? [...new Set(safe.workModes.filter(m => typeof m === 'string' && VALID_WORK_MODES.has(m)))]
    : [];
  const locationQuery = typeof safe.locationQuery === 'string' ? safe.locationQuery.trim().slice(0, 120) : '';
  const employmentTypes = Array.isArray(safe.employmentTypes)
    ? [...new Set(safe.employmentTypes.filter(t => typeof t === 'string' && VALID_EMPLOYMENT_TYPES.has(t)))]
    : [];
  const roleFamilies = Array.isArray(safe.roleFamilies)
    ? [...new Set(safe.roleFamilies.filter(f => typeof f === 'string' && VALID_ROLE_FAMILIES.has(f)))]
    : [];
  const entryLevelOnly = safe.entryLevelOnly === true;
  const sortByBestMatch = safe.sortByBestMatch === true;

  return {
    maxYears,
    maxSeniority,
    workModes,
    locationQuery,
    employmentTypes,
    roleFamilies,
    entryLevelOnly,
    sortByBestMatch,
  };
}

export function createBackgroundController({
  storage,
  fetchBoard = fetchListedJobs,
  openTab = async () => {},
  openOptions = async () => {},
  extensionOrigin = '',
  runtimeId = '',
  now = () => Date.now(),
} = {}) {
  const cache = new Map();
  const pending = new Map();

  function loadBoardListings(board) {
    const key = board.toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expires > now()) {
      return Promise.resolve(cached.listings);
    }
    if (pending.has(key)) return pending.get(key);

    const request = Promise.resolve(fetchBoard(board))
      .then(listings => {
        cache.delete(key);
        cache.set(key, { listings, expires: now() + CACHE_DURATION_MS });
        if (cache.size > MAXIMUM_BOARDS) cache.delete(cache.keys().next().value);
        return listings;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }

  async function readStoredPreferences() {
    const values = await storage.get([PREFERENCES_STORAGE_KEY, LEGACY_MAX_YEARS_KEY]);
    if (values && values[PREFERENCES_STORAGE_KEY] && typeof values[PREFERENCES_STORAGE_KEY] === 'object') {
      return sanitizeFilterPreferences(values[PREFERENCES_STORAGE_KEY]);
    }
    const legacyLimit = values?.[LEGACY_MAX_YEARS_KEY];
    return sanitizeFilterPreferences({
      maxYears: Number.isInteger(legacyLimit) && legacyLimit >= 0 && legacyLimit <= 99 ? legacyLimit : null,
    });
  }

  async function readStoredProfile() {
    const values = await storage.get([PROFILE_STORAGE_KEY]);
    const raw = values?.[PROFILE_STORAGE_KEY];
    if (!raw || typeof raw !== 'object') return null;
    try {
      return migrateProfile(raw);
    } catch {
      return null;
    }
  }

  function isTrustedExtensionSender(sender) {
    if (!sender || sender.id !== runtimeId || !extensionOrigin) return false;
    if (sender.origin !== extensionOrigin) return false;
    if (typeof sender.url === 'string' && !sender.url.startsWith(`${extensionOrigin}/`)) return false;
    return true;
  }

  function isContentScriptBoardSender(sender) {
    if (!sender || sender.id !== runtimeId) return false;
    if (!sender.tab || sender.frameId !== 0) return false;
    return Boolean(boardFromUrl(sender.url));
  }

  async function handleMessage(message, sender) {
    if (!message || typeof message.type !== 'string') return { ok: false, error: 'invalid_message' };
    if (!sender || sender.id !== runtimeId) return { ok: false, error: 'untrusted_sender' };

    // --- Content-script messages (public host page) ---
    if (message.type === 'ashbyfilter:get-experience') {
      if (!isContentScriptBoardSender(sender)) return { ok: false, error: 'untrusted_sender' };
      const board = boardFromUrl(sender.url);
      try {
        const listings = await loadBoardListings(board);
        const jobs = listings.map(job => ({ id: job.id, ...extractExperience(job.description) }));
        return { ok: true, jobs };
      } catch {
        return { ok: false };
      }
    }

    if (message.type === 'ashbyfilter:get-board-data') {
      if (!isContentScriptBoardSender(sender)) return { ok: false, error: 'untrusted_sender' };
      const board = boardFromUrl(sender.url);
      try {
        const [listings, storedPrefs, profile] = await Promise.all([
          loadBoardListings(board),
          readStoredPreferences(),
          readStoredProfile(),
        ]);
        const preferences = message.filters ? sanitizeFilterPreferences(message.filters) : storedPrefs;
        const hasProfile = Boolean(profile && Object.keys(profile.tracks ?? {}).length > 0);

        const jobs = listings.map(job => {
          const evaluation = evaluateJobFilters(job, preferences);
          let fitSummary = null;
          if (hasProfile) {
            const match = scoreJobForProfile(job, profile, evaluation);
            const recTrack = match.perTrack?.[match.recommendedTrackId];
            // Strictly aggregate-only fit summary: NEVER leak raw resume text, bullets, skills, or project names!
            fitSummary = {
              recommendedTrackId: match.recommendedTrackId,
              recommendedTrackLabel: match.recommendedTrackLabel,
              recommendedScore: match.recommendedScore,
              matchedSkillCount: recTrack?.matchedSkills?.length ?? 0,
              matchedProjectCount: recTrack?.matchedProjects?.length ?? 0,
            };
          }
          return {
            id: job.id,
            title: job.title,
            location: job.location,
            secondaryLocations: job.secondaryLocations,
            workMode: evaluation.workMode.mode,
            employmentType: evaluation.employmentType,
            roleFamily: evaluation.roleFamily.family,
            applyUrl: job.applyUrl,
            experience: evaluation.experience,
            seniority: evaluation.seniority,
            filterDecision: {
              visible: evaluation.visible,
              hidden: evaluation.hidden,
              hiddenBy: evaluation.hiddenBy,
            },
            fitSummary,
          };
        });

        return {
          ok: true,
          board: normalizeBoardSlug(board) ?? board.toLowerCase(),
          hasProfile,
          preferences,
          jobs,
        };
      } catch {
        return { ok: false };
      }
    }

    if (message.type === 'ashbyfilter:save-preferences') {
      if (!isContentScriptBoardSender(sender) && !isTrustedExtensionSender(sender)) {
        return { ok: false, error: 'untrusted_sender' };
      }
      const sanitized = sanitizeFilterPreferences(message.preferences);
      await storage.set({
        [PREFERENCES_STORAGE_KEY]: sanitized,
        [LEGACY_MAX_YEARS_KEY]: sanitized.maxYears,
      });
      return { ok: true, preferences: sanitized };
    }

    if (message.type === 'ashbyfilter:open-inspector') {
      if (!isContentScriptBoardSender(sender) && !isTrustedExtensionSender(sender)) {
        return { ok: false, error: 'untrusted_sender' };
      }
      const board = isContentScriptBoardSender(sender)
        ? normalizeBoardSlug(boardFromUrl(sender.url))
        : normalizeBoardSlug(message.board);
      const jobId = typeof message.jobId === 'string' ? message.jobId.trim().toLowerCase() : '';
      if (!board || !UUID_PATTERN.test(jobId)) {
        return { ok: false, error: 'invalid_job_reference' };
      }
      const inspectorUrl = `${extensionOrigin}/src/ui/inspector.html?board=${encodeURIComponent(board)}&jobId=${encodeURIComponent(jobId)}`;
      await openTab(inspectorUrl);
      return { ok: true, url: inspectorUrl };
    }

    if (message.type === 'ashbyfilter:open-profile') {
      if (!isContentScriptBoardSender(sender) && !isTrustedExtensionSender(sender)) {
        return { ok: false, error: 'untrusted_sender' };
      }
      await openOptions();
      return { ok: true };
    }

    // --- Trusted extension-page-only messages (STRICTLY REJECT content scripts) ---
    if (message.type === 'ashbyfilter:get-profile') {
      if (!isTrustedExtensionSender(sender)) return { ok: false, error: 'untrusted_sender' };
      const profile = await readStoredProfile();
      const preferences = await readStoredPreferences();
      return { ok: true, profile, preferences };
    }

    if (message.type === 'ashbyfilter:save-profile') {
      if (!isTrustedExtensionSender(sender)) return { ok: false, error: 'untrusted_sender' };
      try {
        const sanitized = sanitizeProfileForStorage(message.profile);
        await storage.set({ [PROFILE_STORAGE_KEY]: sanitized });
        return { ok: true, profile: sanitized };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'invalid_profile' };
      }
    }

    if (message.type === 'ashbyfilter:delete-profile') {
      if (!isTrustedExtensionSender(sender)) return { ok: false, error: 'untrusted_sender' };
      await storage.remove([PROFILE_STORAGE_KEY]);
      return { ok: true };
    }

    if (message.type === 'ashbyfilter:get-job-inspector') {
      if (!isTrustedExtensionSender(sender)) return { ok: false, error: 'untrusted_sender' };
      const board = normalizeBoardSlug(message.board);
      const jobId = typeof message.jobId === 'string' ? message.jobId.trim().toLowerCase() : '';
      if (!board || !UUID_PATTERN.test(jobId)) {
        return { ok: false, error: 'invalid_job_reference' };
      }

      try {
        const [listings, profile] = await Promise.all([
          loadBoardListings(board),
          readStoredProfile(),
        ]);
        const job = listings.find(item => item.id === jobId);
        if (!job) return { ok: false, error: 'job_not_found' };

        const evaluation = evaluateJobFilters(job);
        const hasProfile = Boolean(profile && Object.keys(profile.tracks ?? {}).length > 0);
        let matchResult = null;
        let tailoredBullets = [];
        let applyPrepBrief = null;

        if (hasProfile) {
          matchResult = scoreJobForProfile(job, profile, evaluation);
          const selectedTrackId =
            typeof message.trackId === 'string' && profile.tracks[message.trackId]
              ? message.trackId
              : matchResult.recommendedTrackId;
          const track = profile.tracks[selectedTrackId];
          if (track) {
            tailoredBullets = tailorBulletsForJob(job, track, { maxBullets: 6 });
          }
          applyPrepBrief = buildApplyPrepBrief(job, matchResult, tailoredBullets);
        }

        return {
          ok: true,
          job: {
            id: job.id,
            board: job.board,
            title: job.title,
            location: job.location,
            secondaryLocations: job.secondaryLocations,
            workMode: evaluation.workMode.mode,
            department: job.department,
            team: job.team,
            employmentType: job.employmentType,
            jobUrl: job.jobUrl,
            applyUrl: job.applyUrl,
          },
          experience: evaluation.experience,
          seniority: evaluation.seniority,
          roleFamily: evaluation.roleFamily,
          hasProfile,
          matchResult,
          tailoredBullets,
          applyPrepBrief,
        };
      } catch {
        return { ok: false, error: 'fetch_failed' };
      }
    }

    return { ok: false, error: 'unknown_message_type' };
  }

  return {
    handleMessage,
    clearCache: () => cache.clear(),
  };
}

// Chrome MV3 Service Worker wiring (guarded so Node tests can import createBackgroundController cleanly)
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.storage?.local?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch?.(() => {});

  const extensionOrigin = new URL(chrome.runtime.getURL('')).origin;
  const controller = createBackgroundController({
    storage: chrome.storage.local,
    fetchBoard: fetchListedJobs,
    openTab: url => chrome.tabs.create({ url }),
    openOptions: () => chrome.runtime.openOptionsPage(),
    extensionOrigin,
    runtimeId: chrome.runtime.id,
  });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (typeof message?.type !== 'string' || !message.type.startsWith('ashbyfilter:')) return;
    controller
      .handleMessage(message, sender)
      .then(result => respond(result))
      .catch(() => respond({ ok: false }));
    return true;
  });
}
