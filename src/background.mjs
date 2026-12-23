import { ASHBY_BOARD_NAME_BY_KEY } from './core/boards.mjs';
import { extractExperience } from './core/experience.mjs';
import {
  MAX_INDEX_BOARDS,
  MAX_INDEX_ROLES_PER_BOARD,
  STORAGE_KEYS,
  clampMaxYears,
  findBestProfileForJob,
  getActiveProfile,
  jobTriageKey,
  normalizeProfileEntry,
  normalizeProfilesState,
  normalizeTriageMap,
  selectIndexedRolesForProfiles,
  summarizeProfilesState,
} from './core/profiles.mjs';
import {
  SKILL_CATALOG,
  categoryToDomain,
  extractJobKeywords,
  matchJobToProfile,
} from './core/skills.mjs';
import { getProvider, routeFromAnyUrl } from './providers/registry.mjs';

const STUDIO_TAB_KEY = 'ashbyFilterStudioTab';

const cache = new Map();
const pending = new Map();
const cacheDuration = 5 * 60 * 1000;
const maximumBoards = 80;
const MAX_TREND_BOARDS = 80;
const MAX_TREND_TERMS = 60;

const CANONICAL_BY_KEY = new Map(SKILL_CATALOG.map(entry => [entry.name.toLowerCase(), entry.name]));
const CATEGORY_BY_KEY = new Map(SKILL_CATALOG.map(entry => [entry.name.toLowerCase(), entry.category]));

let storageWriteChain = Promise.resolve();

async function loadProfilesState() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.profiles,
    STORAGE_KEYS.legacyProfile,
    STORAGE_KEYS.maxYears,
  ]);
  return normalizeProfilesState(
    stored?.[STORAGE_KEYS.profiles],
    stored?.[STORAGE_KEYS.legacyProfile],
    stored?.[STORAGE_KEYS.maxYears],
  );
}

async function persistProfilesState(nextState) {
  const clean = normalizeProfilesState(nextState);
  const active = getActiveProfile(clean);
  const payload = {
    [STORAGE_KEYS.profiles]: clean,
    [STORAGE_KEYS.legacyProfile]: {
      version: 1,
      updatedAt: active.updatedAt,
      professionalYears: active.professionalYears,
      skills: active.skills,
      projectTags: active.projectTags,
      targetRoles: active.targetRoles,
      preferredLocations: active.preferredLocations,
      workMode: active.workMode,
    },
  };
  if (active.maxYears === null) {
    await chrome.storage.local.set(payload);
    await chrome.storage.local.remove(STORAGE_KEYS.maxYears);
  } else {
    payload[STORAGE_KEYS.maxYears] = active.maxYears;
    await chrome.storage.local.set(payload);
  }
  return clean;
}

function scheduleBoardCachePersist(boardDisplay, boardKey, jobs, profilesState = null) {
  const resolvedDisplay = ASHBY_BOARD_NAME_BY_KEY.get(boardKey) || boardDisplay;
  const jobCount = jobs.length;
  const counts = new Map();
  for (const job of jobs) {
    for (const kw of job.jdKeywords) {
      counts.set(kw.name, (counts.get(kw.name) ?? 0) + 1);
    }
  }
  const boardTerms = {};
  for (const [name, count] of [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 80)) {
    boardTerms[name] = count;
  }

  storageWriteChain = storageWriteChain
    .then(async () => {
      const activeProfiles = profilesState ?? (await loadProfilesState());
      // Select union of top matching roles across ALL saved resume slots so switching slots in Studio shows tailored roles
      const indexedRoles = selectIndexedRolesForProfiles(jobs, activeProfiles, MAX_INDEX_ROLES_PER_BOARD).map(job => ({
        id: job.id,
        title: job.title,
        location: job.location,
        secondaryLocations: Array.isArray(job.secondaryLocations) ? job.secondaryLocations.slice(0, 5) : [],
        isRemote: Boolean(job.isRemote),
        workplaceType: job.workplaceType || '',
        department: job.department,
        employmentType: job.employmentType,
        url: job.jobUrl,
        experience: {
          kind: job.experience.kind,
          seniorityLabel: job.experience.seniorityLabel || null,
          minimum: job.experience.minimum,
          maximum: job.experience.maximum,
          openEnded: job.experience.openEnded,
          upperBoundOnly: job.experience.upperBoundOnly,
          filterable: job.experience.filterable,
          evidence: typeof job.experience.evidence === 'string' ? job.experience.evidence.slice(0, 180) : '',
        },
        jdKeywords: job.jdKeywords.slice(0, 20).map(k => k.name),
      }));

      const stored = await chrome.storage.local.get([
        STORAGE_KEYS.trends,
        STORAGE_KEYS.boardIndex,
      ]);

      // 1. Update Trends
      const prevTrends = stored?.[STORAGE_KEYS.trends];
      const prevBoards =
        prevTrends && typeof prevTrends.boards === 'object' && prevTrends.boards !== null
          ? { ...prevTrends.boards }
          : {};
      delete prevBoards[boardKey];
      prevBoards[boardKey] = { jobCount, terms: boardTerms };

      const trendKeys = Object.keys(prevBoards);
      while (trendKeys.length > MAX_TREND_BOARDS) {
        const oldest = trendKeys.shift();
        if (oldest) delete prevBoards[oldest];
      }

      const totals = new Map();
      let totalJobsAnalyzed = 0;
      for (const bKey of Object.keys(prevBoards)) {
        const bData = prevBoards[bKey];
        if (!bData || typeof bData !== 'object') continue;
        if (typeof bData.jobCount === 'number' && bData.jobCount > 0) {
          totalJobsAnalyzed += bData.jobCount;
        }
        const terms = bData.terms && typeof bData.terms === 'object' ? bData.terms : {};
        for (const [name, cnt] of Object.entries(terms)) {
          if (typeof cnt !== 'number' || cnt <= 0) continue;
          totals.set(name, (totals.get(name) ?? 0) + cnt);
        }
      }

      const topTerms = [...totals.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, MAX_TREND_TERMS)
        .map(([name, count]) => {
          const category = CATEGORY_BY_KEY.get(name.toLowerCase()) ?? 'Other';
          return {
            name,
            category,
            domain: categoryToDomain(category),
            count,
          };
        });

      // 2. Update Cross-Board Index
      const prevIndex = stored?.[STORAGE_KEYS.boardIndex];
      const indexBoards =
        prevIndex && typeof prevIndex.boards === 'object' && prevIndex.boards !== null
          ? { ...prevIndex.boards }
          : {};
      delete indexBoards[boardKey];
      indexBoards[boardKey] = {
        board: resolvedDisplay,
        boardKey,
        updatedAt: new Date().toISOString(),
        totalJobs: jobCount,
        roles: indexedRoles,
      };

      const idxKeys = Object.keys(indexBoards);
      while (idxKeys.length > MAX_INDEX_BOARDS) {
        const oldest = idxKeys.shift();
        if (oldest) delete indexBoards[oldest];
      }

      await chrome.storage.local.set({
        [STORAGE_KEYS.trends]: {
          updatedAt: new Date().toISOString(),
          boardCount: Object.keys(prevBoards).length,
          totalJobsAnalyzed,
          boards: prevBoards,
          topTerms,
        },
        [STORAGE_KEYS.boardIndex]: {
          updatedAt: new Date().toISOString(),
          boards: indexBoards,
        },
      });
    })
    .catch(() => {});
}

export function boardCacheKey(providerId, board) {
  return `${providerId}:${board.toLowerCase()}`;
}

export function resolveScanBoards(rawList, provider = getProvider('ashby'), maxBoards = MAX_INDEX_BOARDS) {
  if (!Array.isArray(rawList)) return [];
  const limit = Number.isInteger(maxBoards) && maxBoards > 0 ? maxBoards : MAX_INDEX_BOARDS;
  const seen = new Set();
  const boards = [];
  for (const entry of rawList) {
    if (boards.length >= limit) break;
    if (typeof entry !== 'string') continue;
    const raw = entry.trim();
    if (!raw) continue;
    const fromUrl = provider?.boardFromUrl(raw);
    const slug = fromUrl || (/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(raw) ? raw : '');
    if (!slug) continue;
    const key = slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    boards.push(slug);
  }
  return boards;
}

export function boardExperience(
  board,
  {
    skipPersist = false,
    providerId = 'ashby',
    resolveProvider = getProvider,
    cacheMap = cache,
    pendingMap = pending,
  } = {},
) {
  const provider = resolveProvider(providerId);
  if (!provider || typeof provider.fetchListedJobs !== 'function') {
    return Promise.reject(new Error(`Unsupported ATS provider: ${providerId}`));
  }
  const boardKey = board.toLowerCase();
  const cacheKey = boardCacheKey(provider.id, board);
  const cached = cacheMap.get(cacheKey);
  if (cached?.expires > Date.now()) return Promise.resolve(cached.jobs);
  if (pendingMap.has(cacheKey)) return pendingMap.get(cacheKey);

  const request = Promise.resolve()
    .then(() => provider.fetchListedJobs(board))
    .then(listings => {
      const jobs = listings.map(job => ({
        id: job.id,
        title: job.title,
        location: job.location,
        secondaryLocations: job.secondaryLocations || [],
        isRemote: Boolean(job.isRemote),
        workplaceType: job.workplaceType || '',
        department: job.department,
        employmentType: job.employmentType,
        jobUrl: job.jobUrl,
        description: job.description,
        experience: extractExperience(job.description, { title: job.title }),
        jdKeywords: extractJobKeywords(job.description),
      }));
      cacheMap.delete(cacheKey);
      cacheMap.set(cacheKey, { jobs, expires: Date.now() + cacheDuration });
      if (cacheMap.size > maximumBoards) cacheMap.delete(cacheMap.keys().next().value);
      if (!skipPersist) scheduleBoardCachePersist(board, boardKey, jobs);
      return jobs;
    })
    .finally(() => pendingMap.delete(cacheKey));
  pendingMap.set(cacheKey, request);
  return request;
}

function serializeJob(job, activeProfile, hasProfile, profilesState = null) {
  const match = hasProfile
    ? matchJobToProfile(job.description, activeProfile, job.jdKeywords, {
        title: job.title,
        department: job.department,
      })
    : null;
  const bestAltProfile =
    profilesState && profilesState.profiles.length > 1
      ? findBestProfileForJob(profilesState, job)
      : null;
  return {
    id: job.id,
    title: job.title,
    location: job.location,
    secondaryLocations: job.secondaryLocations || [],
    isRemote: Boolean(job.isRemote),
    workplaceType: job.workplaceType || '',
    department: job.department,
    employmentType: job.employmentType,
    jobUrl: job.jobUrl,
    ...job.experience,
    match,
    bestAltProfile,
  };
}

function sanitizeSkillInput(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 48);
  if (!cleaned || /@/.test(cleaned) || /^https?:\/\//i.test(cleaned)) return '';
  return CANONICAL_BY_KEY.get(cleaned.toLowerCase()) ?? cleaned;
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) {
    return;
  }

  if (message?.type === 'ashbyfilter:scan-boards') {
    const boards = resolveScanBoards(message.boards, getProvider('ashby'), MAX_INDEX_BOARDS);

    if (!boards.length) {
      respond({ ok: false, error: 'No valid Ashby board slugs provided.' });
      return;
    }

    loadProfilesState()
      .then(async profilesState => {
        const succeeded = [];
        const failed = [];
        let totalJobs = 0;

        await Promise.all(
          boards.map(async slug => {
            try {
              const jobs = await boardExperience(slug, { skipPersist: true, providerId: 'ashby' });
              if (jobs.length > 0) {
                scheduleBoardCachePersist(slug, slug.toLowerCase(), jobs, profilesState);
                succeeded.push({ board: slug, jobs: jobs.length });
                totalJobs += jobs.length;
              } else {
                failed.push({ board: slug, reason: 'No public listed roles' });
              }
            } catch {
              failed.push({ board: slug, reason: 'Board not found or unavailable' });
            }
          }),
        );

        await storageWriteChain;
        respond({ ok: succeeded.length > 0, succeeded, failed, totalJobs });
      })
      .catch(() => respond({ ok: false, error: 'Scan failed.' }));
    return true;
  }

  if (!sender.tab || sender.frameId !== 0) {
    return;
  }

  if (message?.type === 'ashbyfilter:open-profile') {
    const tab = typeof message.tab === 'string' && /^[a-z-]{2,24}$/.test(message.tab) ? message.tab : null;
    const finish = () => {
      chrome.runtime.openOptionsPage(() => {
        respond({ ok: !chrome.runtime.lastError });
      });
    };
    if (tab) {
      chrome.storage.local.set({ [STUDIO_TAB_KEY]: { tab, at: Date.now() } }).then(finish, finish);
    } else {
      finish();
    }
    return true;
  }

  const route = routeFromAnyUrl(sender.url);
  if (!route || route.providerId !== 'ashby') {
    respond({ ok: false });
    return;
  }

  if (message?.type === 'ashbyfilter:switch-profile') {
    const targetId = typeof message.profileId === 'string' ? message.profileId.trim() : '';
    loadProfilesState()
      .then(current => {
        if (!current.profiles.some(p => p.id === targetId)) {
          respond({ ok: false });
          return;
        }
        return persistProfilesState({ ...current, activeProfileId: targetId }).then(saved => {
          respond({ ok: true, profilesSummary: summarizeProfilesState(saved) });
        });
      })
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (message?.type === 'ashbyfilter:set-limit') {
    const nextLimit = clampMaxYears(message.limit);
    loadProfilesState()
      .then(current => {
        const nextProfiles = current.profiles.map(p =>
          p.id === current.activeProfileId
            ? normalizeProfileEntry({ ...p, maxYears: nextLimit, updatedAt: new Date().toISOString() }, p.name, p.id)
            : p,
        );
        return persistProfilesState({ ...current, profiles: nextProfiles }).then(saved => {
          respond({ ok: true, maxYears: nextLimit, profilesSummary: summarizeProfilesState(saved) });
        });
      })
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (message?.type === 'ashbyfilter:add-skill') {
    const canonical = sanitizeSkillInput(message.skill);
    if (!canonical) {
      respond({ ok: false });
      return;
    }
    loadProfilesState()
      .then(current => {
        const active = getActiveProfile(current);
        const existingLower = new Set([
          ...active.skills.map(s => s.toLowerCase()),
          ...active.projectTags.map(p => p.toLowerCase()),
        ]);
        if (existingLower.has(canonical.toLowerCase())) {
          respond({
            ok: true,
            added: false,
            skill: canonical,
            profileId: active.id,
            profileName: active.name,
            profilesSummary: summarizeProfilesState(current),
          });
          return;
        }
        const nextProfiles = current.profiles.map(p =>
          p.id === active.id
            ? normalizeProfileEntry(
                { ...p, skills: [...p.skills, canonical], updatedAt: new Date().toISOString() },
                p.name,
                p.id,
              )
            : p,
        );
        return persistProfilesState({ ...current, profiles: nextProfiles }).then(saved => {
          respond({
            ok: true,
            added: true,
            skill: canonical,
            profileId: active.id,
            profileName: active.name,
            profilesSummary: summarizeProfilesState(saved),
          });
        });
      })
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (message?.type === 'ashbyfilter:remove-skill') {
    const canonical = sanitizeSkillInput(message.skill);
    if (!canonical) {
      respond({ ok: false });
      return;
    }
    const targetProfileId = typeof message.profileId === 'string' ? message.profileId : null;
    loadProfilesState()
      .then(current => {
        const pid = targetProfileId && current.profiles.some(p => p.id === targetProfileId)
          ? targetProfileId
          : current.activeProfileId;
        const lower = canonical.toLowerCase();
        const nextProfiles = current.profiles.map(p =>
          p.id === pid
            ? normalizeProfileEntry(
                {
                  ...p,
                  skills: p.skills.filter(s => s.toLowerCase() !== lower),
                  projectTags: p.projectTags.filter(t => t.toLowerCase() !== lower),
                  updatedAt: new Date().toISOString(),
                },
                p.name,
                p.id,
              )
            : p,
        );
        return persistProfilesState({ ...current, profiles: nextProfiles }).then(saved => {
          respond({ ok: true, removed: true, skill: canonical, profilesSummary: summarizeProfilesState(saved) });
        });
      })
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (message?.type === 'ashbyfilter:set-triage') {
    const jobId = typeof message.jobId === 'string' ? message.jobId.toLowerCase() : '';
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(jobId)) {
      respond({ ok: false });
      return;
    }
    const key = jobTriageKey(route.board, jobId);
    const cachedBoard = cache.get(boardCacheKey(route.providerId, route.board))?.jobs ?? [];
    const cachedJob = cachedBoard.find(j => j.id === jobId);

    chrome.storage.local
      .get(STORAGE_KEYS.triage)
      .then(stored => {
        const map = normalizeTriageMap(stored?.[STORAGE_KEYS.triage]);
        const prev = map[key];
        const now = new Date().toISOString();

        let nextStatus = prev?.status ?? null;
        if (Object.hasOwn(message, 'status')) {
          nextStatus = ['saved', 'applied', 'dismissed'].includes(message.status) ? message.status : null;
        }
        const viewedAt = message.markViewed ? prev?.viewedAt || now : prev?.viewedAt || null;

        if (!nextStatus && !viewedAt) {
          delete map[key];
        } else {
          const incomingMeta = message.meta && typeof message.meta === 'object' ? message.meta : {};
          const prevMeta = prev?.meta ?? {};
          const nextEntry = {
            status: nextStatus,
            viewedAt,
            savedAt: nextStatus === 'saved' ? prev?.savedAt || now : prev?.savedAt || null,
            appliedAt: nextStatus === 'applied' ? prev?.appliedAt || now : prev?.appliedAt || null,
            dismissedAt: nextStatus === 'dismissed' ? now : null,
            updatedAt: now,
            note: typeof message.note === 'string' ? message.note.trim().slice(0, 280) : prev?.note || '',
            meta: {
              board: route.board,
              jobId,
              title: cachedJob?.title || incomingMeta.title || prevMeta.title || '',
              location: cachedJob?.location || incomingMeta.location || prevMeta.location || '',
              department: cachedJob?.department || incomingMeta.department || prevMeta.department || '',
              url: cachedJob?.jobUrl || incomingMeta.url || prevMeta.url || '',
              yoeText: incomingMeta.yoeText || prevMeta.yoeText || '',
              matchScore:
                typeof incomingMeta.matchScore === 'number'
                  ? incomingMeta.matchScore
                  : prevMeta.matchScore || 0,
              jdKeywordCount:
                typeof incomingMeta.jdKeywordCount === 'number'
                  ? incomingMeta.jdKeywordCount
                  : prevMeta.jdKeywordCount || 0,
            },
          };
          map[key] = nextEntry;
        }

        const normalized = normalizeTriageMap(map);
        return chrome.storage.local.set({ [STORAGE_KEYS.triage]: normalized }).then(() => {
          respond({ ok: true, key, entry: normalized[key] ?? null });
        });
      })
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (message?.type !== 'ashbyfilter:get-experience') {
    return;
  }

  Promise.all([boardExperience(route.board, { providerId: route.providerId }), loadProfilesState()]).then(
    ([jobs, profilesState]) => {
      const activeProfile = getActiveProfile(profilesState);
      const profilesSummary = summarizeProfilesState(profilesState);
      const hasProfile = profilesSummary.hasProfile;

      if (route.kind === 'job') {
        const match = jobs.find(job => job.id === route.jobId);
        respond({
          ok: true,
          route,
          hasProfile,
          profileSummary: profilesSummary.activeProfile,
          profilesSummary,
          activeMaxYears: activeProfile.maxYears,
          jobs: match ? [serializeJob(match, activeProfile, hasProfile, profilesState)] : [],
        });
        return;
      }

      respond({
        ok: true,
        route,
        hasProfile,
        profileSummary: profilesSummary.activeProfile,
        profilesSummary,
        activeMaxYears: activeProfile.maxYears,
        jobs: jobs.map(job => serializeJob(job, activeProfile, hasProfile, profilesState)),
      });
    },
    () => respond({ ok: false }),
  );
  return true;
});
}
