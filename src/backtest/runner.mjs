import fs from 'node:fs/promises';
import path from 'node:path';
import { evaluateJobFilters, filterJobs } from '../core/filters.mjs';
import { scoreJobForProfile, sortJobsByMatch } from '../core/matcher.mjs';
import { buildApplyPrepBrief, tailorBulletsForJob } from '../core/overleaf.mjs';
import { createEmptyProfile, sanitizeProfileForStorage } from '../core/profile.mjs';
import { importResumeInput } from '../core/resume-import.mjs';
import {
  discoverFromCuratedSeeds,
  discoverFromHnAlgolia,
  discoverFromUserInputs,
  discoverFromYcHiring,
  mergeCandidates,
} from '../discovery/sources.mjs';
import {
  isRecordFresh,
  loadRegistry,
  rankBoards,
  saveRegistry,
  upsertBoardRecords,
} from '../discovery/registry.mjs';
import { validateBoardsBatch } from '../discovery/validator.mjs';
import { compareLegacyVsV2, evaluateAuditComparison } from './audit.mjs';

export async function loadProfileFromResumeSpecs(resumeSpecs = [], confirmedYearsOverride = null) {
  const tracks = {};
  const education = [];
  const warnings = [];

  for (const spec of resumeSpecs) {
    const trackId = String(spec.trackId ?? 'default').trim().toLowerCase();
    const label = spec.label || trackId.toUpperCase();
    const filePath = spec.filePath;
    if (!filePath) continue;

    const ext = path.extname(filePath).toLowerCase();
    let res;
    if (ext === '.pdf') {
      const bytes = await fs.readFile(filePath);
      res = await importResumeInput({ kind: 'pdf', bytes }, { trackId, label });
    } else if (ext === '.tex') {
      const text = await fs.readFile(filePath, 'utf8');
      res = await importResumeInput({ kind: 'tex', text }, { trackId, label });
    } else {
      const text = await fs.readFile(filePath, 'utf8');
      res = await importResumeInput({ kind: 'text', text }, { trackId, label });
    }

    if (!res.ok || !res.draft) {
      warnings.push(`Failed to import resume for track '${trackId}' (${filePath}): ${res.reason ?? 'unknown'}`);
      continue;
    }

    const d = res.draft;
    tracks[d.trackId] = {
      id: d.trackId,
      label: d.label,
      targetRoleFamilies: d.suggestedRoleFamilies,
      approvedSkills: d.suggestedSkills,
      projectTags: d.suggestedProjectTags,
      domainKeywords: d.suggestedDomainKeywords,
      workHistory: d.workHistory,
      projects: d.projects,
      bulletBank: d.bulletBank,
    };
    if (education.length === 0 && Array.isArray(d.education)) {
      education.push(...d.education);
    }
  }

  if (Object.keys(tracks).length === 0) {
    return { profile: createEmptyProfile(), warnings };
  }

  const trackIds = Object.keys(tracks);
  const profile = sanitizeProfileForStorage({
    schemaVersion: 1,
    defaultTrackId: trackIds.includes('swe') ? 'swe' : trackIds[0],
    professionalExperience:
      typeof confirmedYearsOverride === 'number' && Number.isFinite(confirmedYearsOverride)
        ? { confirmedYears: confirmedYearsOverride }
        : {},
    education,
    tracks,
  });

  return { profile, warnings };
}

function summarizeBoardFromJobs(boardMeta, jobs) {
  let entryLevelJobCount = 0;
  let internJobCount = 0;
  let remoteCount = 0;
  const roleFamilyCounts = {};
  const sampleEntryLevelTitles = [];

  for (const job of jobs) {
    const evalRes = evaluateJobFilters(job);
    if (evalRes.seniority.isEntryLevelFriendly) {
      entryLevelJobCount += 1;
      if (sampleEntryLevelTitles.length < 5 && job.title) sampleEntryLevelTitles.push(job.title);
    }
    if (evalRes.seniority.isIntern) internJobCount += 1;
    if (evalRes.workMode.mode === 'remote') remoteCount += 1;
    const fam = evalRes.roleFamily.family;
    roleFamilyCounts[fam] = (roleFamilyCounts[fam] ?? 0) + 1;
  }

  return {
    slug: boardMeta.slug,
    companyName: boardMeta.companyName ?? null,
    website: boardMeta.website ?? null,
    discoverySources: boardMeta.discoverySources ?? ['offline_fixture'],
    status: jobs.length > 0 ? 'active' : 'empty',
    jobCount: jobs.length,
    entryLevelJobCount,
    internJobCount,
    remoteCount,
    roleFamilyCounts,
    sampleEntryLevelTitles,
    lastCheckedAt: new Date().toISOString(),
  };
}

export async function runBacktest(options = {}) {
  const mode = options.mode === 'live' ? 'live' : 'offline';
  const topN = typeof options.top === 'number' && options.top > 0 ? Math.floor(options.top) : 15;
  const fetchImpl = options.fetchImpl ?? fetch;
  const warnings = [];

  // 1. Load audit corpus (>= 100 labeled postings)
  let auditCases = Array.isArray(options.auditCases) ? options.auditCases : [];
  if (auditCases.length === 0 && options.auditCorpusPath) {
    const rawAudit = await fs.readFile(options.auditCorpusPath, 'utf8');
    const parsedAudit = JSON.parse(rawAudit);
    auditCases = Array.isArray(parsedAudit) ? parsedAudit : parsedAudit?.cases ?? [];
  }
  const audit = evaluateAuditComparison(auditCases, { limit: 2 });

  // 2. Load candidate profile (CLI resumes or offline fixture profile)
  let profile = options.profile ? sanitizeProfileForStorage(options.profile) : null;
  if (!profile && Array.isArray(options.resumeSpecs) && options.resumeSpecs.length > 0) {
    const loaded = await loadProfileFromResumeSpecs(options.resumeSpecs, options.confirmedYears);
    profile = loaded.profile;
    warnings.push(...loaded.warnings);
  }

  // 3. Gather boards + normalized jobs (offline fixture vs live discovery/boards)
  let allJobs = [];
  let boardRecords = [];

  if (mode === 'offline') {
    const fixture = options.offlineFixture
      ? options.offlineFixture
      : options.offlineFixturePath
        ? JSON.parse(await fs.readFile(options.offlineFixturePath, 'utf8'))
        : { boards: [], profile: null };

    if (!profile && fixture.profile) {
      profile = sanitizeProfileForStorage(fixture.profile);
    }

    const fixtureBoards = Array.isArray(fixture.boards) ? fixture.boards : [];
    for (const b of fixtureBoards) {
      const jobs = Array.isArray(b.jobs) ? b.jobs : [];
      allJobs.push(...jobs);
      boardRecords.push(summarizeBoardFromJobs(b, jobs));
    }
  } else {
    const registryPath = options.registryPath || '.ashbyfilter/board-registry.json';
    const maxBoards = typeof options.maxBoards === 'number' && options.maxBoards > 0 ? Math.floor(options.maxBoards) : 40;
    const concurrency = typeof options.concurrency === 'number' && options.concurrency > 0 ? Math.min(10, Math.floor(options.concurrency)) : 6;
    const onWarning = msg => warnings.push(msg);

    let registry = await loadRegistry(registryPath);
    let candidateList = [];

    if (Array.isArray(options.boards) && options.boards.length > 0) {
      candidateList = mergeCandidates([discoverFromUserInputs(options.boards)]);
    } else {
      const lists = [
        await discoverFromHnAlgolia({ fetchImpl, maxPages: options.hnPages ?? 3, onWarning }),
        await discoverFromYcHiring({ fetchImpl, maxCompanies: options.maxYc ?? 150, onWarning }),
        discoverFromCuratedSeeds(),
      ];
      candidateList = mergeCandidates(lists);
    }

    // Probe uncached/stale candidates (or force refresh for requested explicit boards)
    const toProbe = candidateList.filter(c => options.force || !isRecordFresh(registry.boards[c.slug]));
    const probedBatches = await validateBoardsBatch(toProbe.slice(0, Math.max(maxBoards * 3, 60)), {
      fetchImpl,
      concurrency,
      minDelayMs: options.minDelayMs ?? 100,
      includeJobs: true,
    });

    const jobsBySlug = new Map();
    for (const item of probedBatches) {
      if (item.record.status === 'active' && Array.isArray(item.jobs)) {
        jobsBySlug.set(item.record.slug, item.jobs);
      }
    }

    registry = upsertBoardRecords(registry, probedBatches.map(p => p.record));
    await saveRegistry(registryPath, registry);

    // Select top active boards ranked by entry-level availability (scoped to explicit --boards when provided)
    const explicitBoardSlugs =
      Array.isArray(options.boards) && options.boards.length > 0
        ? new Set(candidateList.map(c => c.slug))
        : null;
    const rankedActive = rankBoards(registry, {
      status: ['active'],
      minJobs: 1,
    });
    const selectedBoards = (
      explicitBoardSlugs
        ? rankedActive.filter(b => explicitBoardSlugs.has(b.slug))
        : rankedActive
    ).slice(0, maxBoards);

    // Fetch jobs ONLY for selected boards that were cached (not already fetched in probedBatches)
    const missingJobCandidates = selectedBoards
      .filter(b => !jobsBySlug.has(b.slug))
      .map(b => ({
        slug: b.slug,
        companyName: b.companyName,
        website: b.website,
        discoverySources: b.discoverySources,
        sourceMeta: b.sourceMeta,
      }));

    if (missingJobCandidates.length > 0) {
      const fetched = await validateBoardsBatch(missingJobCandidates, {
        fetchImpl,
        concurrency,
        minDelayMs: options.minDelayMs ?? 100,
        includeJobs: true,
      });
      for (const item of fetched) {
        if (Array.isArray(item.jobs)) {
          jobsBySlug.set(item.record.slug, item.jobs);
        }
      }
      registry = upsertBoardRecords(registry, fetched.map(f => f.record));
      await saveRegistry(registryPath, registry);
    }

    for (const b of selectedBoards) {
      const jobs = jobsBySlug.get(b.slug) ?? [];
      allJobs.push(...jobs);
      boardRecords.push(registry.boards[b.slug] ?? b);
    }
  }

  profile ??= createEmptyProfile();

  // Rank boards strictly by entry-level availability via registry ranker
  const tempRegistry = upsertBoardRecords(
    { schemaVersion: 1, updatedAt: new Date().toISOString(), boards: {} },
    boardRecords,
  );
  const discoveredBoards = rankBoards(tempRegistry, { status: ['active', 'empty'], minJobs: 0 });

  // 4. Before (v1) vs After (v2) parser distribution
  const parserComparison = compareLegacyVsV2(allJobs);

  // 5. Innate multi-dimensional filter evaluation
  const filterCriteria = options.filterCriteria ?? {
    maxYears: Math.max(2, profile.professionalExperience.confirmedYears),
    entryLevelOnly: options.entryLevelOnly === true,
    workModes: options.workModes ?? [],
    locationQuery: options.locationQuery ?? '',
    roleFamilies: options.roleFamilies ?? [],
  };

  const { evaluations, visibleCount, hiddenCount } = filterJobs(allJobs, filterCriteria);
  const hiddenByDimension = {};
  for (const ev of evaluations) {
    for (const reason of ev.hiddenBy) {
      hiddenByDimension[reason.dimension] = (hiddenByDimension[reason.dimension] ?? 0) + 1;
    }
  }

  // 6. Multi-track scoring & ranking
  const trackIds = Object.keys(profile.tracks);
  const scoredItems = allJobs.map((job, idx) => ({
    id: job.id,
    boardIndex: idx,
    job,
    evaluation: evaluations[idx],
    match: trackIds.length > 0 ? scoreJobForProfile(job, profile, evaluations[idx]) : null,
  }));

  const tracksReport = {};
  for (const trackId of trackIds) {
    const track = profile.tracks[trackId];
    const eligible = scoredItems.filter(item => item.evaluation.visible && item.match?.perTrack?.[trackId]);
    const sortedForTrack = eligible
      .slice()
      .sort(
        (a, b) =>
          (b.match.perTrack[trackId].score - a.match.perTrack[trackId].score) ||
          (a.boardIndex - b.boardIndex),
      );
    const recommendedCount = scoredItems.filter(
      item => item.evaluation.visible && item.match?.recommendedTrackId === trackId,
    ).length;

    tracksReport[trackId] = {
      trackId,
      label: track.label,
      recommendedCount,
      topRoles: sortedForTrack.slice(0, topN).map(item => {
        const ts = item.match.perTrack[trackId];
        return {
          id: item.job.id,
          board: item.job.board,
          title: item.job.title,
          location: item.job.location,
          workMode: item.evaluation.workMode.mode,
          score: ts.score,
          recommendedTrackId: item.match.recommendedTrackId,
          recommendedTrackLabel: item.match.recommendedTrackLabel,
          rationale: item.match.recommendationRationale,
          matchedSkills: ts.matchedSkills,
          matchedProjects: ts.matchedProjects,
          gaps: ts.gaps,
          applyUrl: item.job.applyUrl,
        };
      }),
    };
  }

  // 7. Grounded Overleaf bullet tailoring & verification on top shortlisted roles
  const topShortlist = sortJobsByMatch(scoredItems.filter(item => item.evaluation.visible && item.match)).slice(0, 6);
  let totalBullets = 0;
  let verifiedBullets = 0;
  let fallbackCount = 0;
  const samples = [];

  for (const item of topShortlist) {
    const recTrack = profile.tracks[item.match.recommendedTrackId];
    if (!recTrack || !Array.isArray(recTrack.bulletBank) || recTrack.bulletBank.length === 0) continue;
    const tailored = tailorBulletsForJob(item.job, recTrack, { maxBullets: 3 });
    for (const b of tailored) {
      totalBullets += 1;
      if (b.verification?.verified) verifiedBullets += 1;
      if (b.fallbackUsed) fallbackCount += 1;
    }
    const brief = buildApplyPrepBrief(item.job, item.match, tailored);
    samples.push({
      jobId: brief.job.id,
      board: brief.job.board,
      jobTitle: brief.job.title,
      applyUrl: brief.job.applyUrl,
      recommendedTrackId: brief.match.recommendedTrackId,
      recommendedTrackLabel: brief.match.recommendedTrackLabel,
      recommendedScore: brief.match.recommendedScore,
      overleafBlock: brief.overleafBlock,
      bulletCount: tailored.length,
    });
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode,
    boardCount: discoveredBoards.length,
    totalJobs: allJobs.length,
    warnings,
    profileSummary: {
      defaultTrackId: profile.defaultTrackId,
      trackIds,
      confirmedYears: profile.professionalExperience.confirmedYears,
      computedFullTimeMonths: profile.professionalExperience.computedFullTimeMonths,
      internshipMonths: profile.professionalExperience.internshipMonths,
      projectCount: profile.professionalExperience.projectCount,
    },
    parserComparison,
    audit,
    discoveredBoards,
    filterBreakdown: {
      criteria: filterCriteria,
      visibleCount,
      hiddenCount,
      hiddenByDimension,
    },
    tracks: tracksReport,
    overleafTailoring: {
      totalBullets,
      verifiedBullets,
      fallbackCount,
      groundingPassRate: totalBullets > 0 ? verifiedBullets / totalBullets : 1,
      samples,
    },
  };
}
