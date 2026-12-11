import { extractExperience } from './core/experience.mjs';
import {
  SKILL_CATALOG,
  extractJobKeywords,
  matchJobToProfile,
  normalizeProfile,
} from './core/skills.mjs';
import { fetchListedJobs, routeFromUrl } from './providers/ashby.mjs';

const PROFILE_KEY = 'ashbyFilterProfile';
const TRENDS_KEY = 'ashbyFilterMarketTrends';

const cache = new Map();
const pending = new Map();
const cacheDuration = 5 * 60 * 1000;
const maximumBoards = 20;
const MAX_TREND_BOARDS = 10;
const MAX_TREND_TERMS = 40;

const CANONICAL_BY_KEY = new Map(SKILL_CATALOG.map(entry => [entry.name.toLowerCase(), entry.name]));
const CATEGORY_BY_KEY = new Map(SKILL_CATALOG.map(entry => [entry.name.toLowerCase(), entry.category]));

let trendWriteChain = Promise.resolve();

function summarizeProfile(profile) {
  const distinct = new Set();
  for (const s of profile.skills) distinct.add(s.toLowerCase());
  for (const p of profile.projectTags) distinct.add(p.toLowerCase());
  return {
    hasProfile: distinct.size > 0,
    skillCount: profile.skills.length,
    projectCount: profile.projectTags.length,
    totalTags: distinct.size,
    professionalYears: profile.professionalYears,
  };
}

function scheduleTrendUpdate(boardKey, jobs) {
  const jobCount = jobs.length;
  const counts = new Map();
  for (const job of jobs) {
    for (const kw of job.jdKeywords) {
      counts.set(kw.name, (counts.get(kw.name) ?? 0) + 1);
    }
  }
  const boardTerms = {};
  for (const [name, count] of [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60)) {
    boardTerms[name] = count;
  }

  trendWriteChain = trendWriteChain
    .then(async () => {
      const stored = await chrome.storage.local.get(TRENDS_KEY);
      const prev = stored?.[TRENDS_KEY];
      const prevBoards = prev && typeof prev.boards === 'object' && prev.boards !== null ? { ...prev.boards } : {};
      delete prevBoards[boardKey];
      prevBoards[boardKey] = { jobCount, terms: boardTerms };

      const boardKeys = Object.keys(prevBoards);
      while (boardKeys.length > MAX_TREND_BOARDS) {
        const oldest = boardKeys.shift();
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
        .map(([name, count]) => ({
          name,
          category: CATEGORY_BY_KEY.get(name.toLowerCase()) ?? 'Other',
          count,
        }));

      await chrome.storage.local.set({
        [TRENDS_KEY]: {
          updatedAt: new Date().toISOString(),
          boardCount: Object.keys(prevBoards).length,
          totalJobsAnalyzed,
          boards: prevBoards,
          topTerms,
        },
      });
    })
    .catch(() => {});
}

function boardExperience(board) {
  const key = board.toLowerCase();
  const cached = cache.get(key);
  if (cached?.expires > Date.now()) return Promise.resolve(cached.jobs);
  if (pending.has(key)) return pending.get(key);

  const request = fetchListedJobs(board)
    .then(listings => {
      const jobs = listings.map(job => ({
        id: job.id,
        description: job.description,
        experience: extractExperience(job.description),
        jdKeywords: extractJobKeywords(job.description),
      }));
      cache.delete(key);
      cache.set(key, { jobs, expires: Date.now() + cacheDuration });
      if (cache.size > maximumBoards) cache.delete(cache.keys().next().value);
      scheduleTrendUpdate(key, jobs);
      return jobs;
    })
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

function serializeJob(job, profile, hasProfile) {
  return {
    id: job.id,
    ...job.experience,
    match: hasProfile ? matchJobToProfile(job.description, profile, job.jdKeywords) : null,
  };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0) {
    return;
  }

  if (message?.type === 'ashbyfilter:open-profile') {
    chrome.runtime.openOptionsPage(() => {
      respond({ ok: !chrome.runtime.lastError });
    });
    return true;
  }

  const route = routeFromUrl(sender.url);
  if (!route) {
    respond({ ok: false });
    return;
  }

  if (message?.type === 'ashbyfilter:add-skill') {
    const rawSkill = typeof message.skill === 'string' ? message.skill.trim().replace(/\s+/g, ' ').slice(0, 48) : '';
    if (!rawSkill || /@/.test(rawSkill) || /^https?:\/\//i.test(rawSkill)) {
      respond({ ok: false });
      return;
    }
    const canonical = CANONICAL_BY_KEY.get(rawSkill.toLowerCase()) ?? rawSkill;
    chrome.storage.local.get(PROFILE_KEY).then(
      stored => {
        const current = normalizeProfile(stored?.[PROFILE_KEY]);
        const existingLower = new Set([
          ...current.skills.map(s => s.toLowerCase()),
          ...current.projectTags.map(p => p.toLowerCase()),
        ]);
        if (existingLower.has(canonical.toLowerCase())) {
          respond({ ok: true, added: false, profileSummary: summarizeProfile(current) });
          return;
        }
        const next = normalizeProfile({
          ...current,
          updatedAt: new Date().toISOString(),
          skills: [...current.skills, canonical],
        });
        return chrome.storage.local.set({ [PROFILE_KEY]: next }).then(() => {
          respond({ ok: true, added: true, skill: canonical, profileSummary: summarizeProfile(next) });
        });
      },
      () => respond({ ok: false }),
    );
    return true;
  }

  if (message?.type !== 'ashbyfilter:get-experience') {
    return;
  }

  Promise.all([boardExperience(route.board), chrome.storage.local.get(PROFILE_KEY)]).then(
    ([jobs, stored]) => {
      const profile = normalizeProfile(stored?.[PROFILE_KEY]);
      const profileSummary = summarizeProfile(profile);
      const hasProfile = profileSummary.hasProfile;

      if (route.kind === 'job') {
        const match = jobs.find(job => job.id === route.jobId);
        respond({
          ok: true,
          route,
          hasProfile,
          profileSummary,
          jobs: match ? [serializeJob(match, profile, hasProfile)] : [],
        });
        return;
      }

      respond({
        ok: true,
        route,
        hasProfile,
        profileSummary,
        jobs: jobs.map(job => serializeJob(job, profile, hasProfile)),
      });
    },
    () => respond({ ok: false }),
  );
  return true;
});
