import { evaluateJobFilters } from './filters.mjs';
import { SENIORITY_ORDER } from './seniority.mjs';
import { extractCanonicalSkills, matchesSkillTerm, normalizeSkill } from './skills-taxonomy.mjs';

export const MATCHER_VERSION = '1.0.0';

const ADJACENT_ROLE_FAMILIES = Object.freeze({
  engineering: new Set(['data_ml', 'security', 'design']),
  product: new Set(['design', 'gtm_sales', 'operations', 'data_ml']),
  design: new Set(['product', 'engineering']),
  data_ml: new Set(['engineering', 'product']),
  security: new Set(['engineering']),
  gtm_sales: new Set(['product', 'operations']),
  operations: new Set(['product', 'gtm_sales']),
  people_legal_finance: new Set(['operations']),
  other: new Set(),
});

const TRACK_TITLE_SIGNALS = Object.freeze({
  product: /\b(?:product manager|associate product manager|apm|product ops|product operations|product owner|product analyst)\b/i,
  engineering: /\b(?:software engineer|full[- ]?stack|backend|frontend|mobile|ios|android|systems engineer|platform engineer|developer|swe|sde)\b/i,
  data_ml: /\b(?:machine learning|ml engineer|data scientist|data engineer|ai engineer|applied ai|research scientist)\b/i,
  security: /\b(?:security engineer|appsec|infosec|cybersecurity|trust\s*&\s*safety)\b/i,
  design: /\b(?:product designer|ux designer|ui\/ux|design engineer)\b/i,
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(text, keyword) {
  if (!text || !keyword) return false;
  const rx = new RegExp(`(?<![a-z0-9_])${escapeRegex(keyword.trim())}(?![a-z0-9_])`, 'i');
  return rx.test(text);
}

function scoreExperienceFit(experience, seniority, confirmedYears) {
  const safeYears = typeof confirmedYears === 'number' && Number.isFinite(confirmedYears) && confirmedYears >= 0
    ? confirmedYears
    : 0;

  if (
    seniority.isEntryLevelFriendly ||
    (experience.kind === 'stated' && typeof experience.minimum === 'number' && experience.minimum <= safeYears + 1)
  ) {
    return {
      score: 15,
      status: 'strong',
      rationale: seniority.isEntryLevelFriendly
        ? `Early-career friendly (${seniority.ruleId}) aligned with ${safeYears} confirmed full-time yrs`
        : `Requires ${experience.minimum}+ yrs (within confirmed ${safeYears} full-time yrs + 1)`,
    };
  }

  if (
    (experience.filterable && typeof experience.minimum === 'number' && experience.minimum > safeYears + 2) ||
    (seniority.rank !== null &&
      seniority.rank >= SENIORITY_ORDER.senior &&
      !(experience.kind === 'stated' && typeof experience.minimum === 'number' && experience.minimum <= safeYears + 2))
  ) {
    return {
      score: 0,
      status: 'above_limit',
      rationale: experience.filterable && experience.minimum > safeYears + 2
        ? `Requires ${experience.minimum}+ yrs vs ${safeYears} confirmed full-time yrs`
        : `Inferred seniority '${seniority.level}' exceeds ${safeYears} confirmed full-time yrs`,
    };
  }

  const isStretchByYoe =
    experience.kind === 'stated' &&
    typeof experience.minimum === 'number' &&
    experience.minimum > safeYears + 1 &&
    experience.minimum <= safeYears + 2;
  if (isStretchByYoe || (seniority.level === 'mid' && safeYears <= 1)) {
    return {
      score: 5,
      status: 'stretch',
      rationale: isStretchByYoe
        ? `Stretch role: requires ${experience.minimum}+ yrs vs ${safeYears} confirmed full-time yrs`
        : `Mid-level stretch for ${safeYears} confirmed full-time yrs`,
    };
  }

  return {
    score: 10,
    status: 'unspecified',
    rationale: `YOE ${experience.kind}; seniority '${seniority.level}' kept open for review`,
  };
}

function scoreSingleTrack(job, track, confirmedYears, evaluation, jobKnownSkills) {
  const title = typeof job?.title === 'string' ? job.title : '';
  const description = typeof job?.description === 'string' ? job.description : '';
  const fullText = `${title}\n${description}`;
  const jobRoleFamily = evaluation.roleFamily.family;

  // 1. Skill Score (0..45)
  const approvedSkills = Array.isArray(track.approvedSkills) ? track.approvedSkills : [];
  const matchedSkills = [];
  const matchedSkillKeys = new Set();
  let weightedMatches = 0;

  for (const rawSkill of approvedSkills) {
    const canonical = normalizeSkill(rawSkill);
    const key = canonical.toLowerCase();
    if (!key || matchedSkillKeys.has(key)) continue;

    const inTitle = matchesSkillTerm(title, canonical);
    const inDesc = !inTitle && matchesSkillTerm(description, canonical);
    if (inTitle || inDesc) {
      matchedSkillKeys.add(key);
      matchedSkills.push(canonical);
      weightedMatches += inTitle ? 1.5 : 1.0;
    }
  }

  const skillDenom = Math.max(4, Math.min(12, jobKnownSkills.length));
  const skillScore = Math.round(45 * Math.min(1, weightedMatches / skillDenom));

  // 2. Project Score (0..20) — surfaces relevant roles WITHOUT changing professional tenure
  const projectTags = Array.isArray(track.projectTags) ? track.projectTags : [];
  const projects = Array.isArray(track.projects) ? track.projects : [];
  const tagToProject = new Map();

  for (const proj of projects) {
    const projName = proj?.name || 'Project';
    for (const tech of proj?.techStack ?? []) {
      const canonical = normalizeSkill(tech);
      const key = canonical.toLowerCase();
      if (key && !tagToProject.has(key)) {
        tagToProject.set(key, { tag: canonical, projectName: projName });
      }
    }
  }
  for (const rawTag of projectTags) {
    const canonical = normalizeSkill(rawTag);
    const key = canonical.toLowerCase();
    if (key && !tagToProject.has(key)) {
      const matchingProj = projects.find(p =>
        (p.techStack ?? []).some(t => normalizeSkill(t).toLowerCase() === key),
      );
      tagToProject.set(key, {
        tag: canonical,
        projectName: matchingProj?.name ?? 'Projects',
      });
    }
  }

  const matchedProjects = [];
  for (const { tag, projectName } of tagToProject.values()) {
    if (matchesSkillTerm(fullText, tag)) {
      matchedProjects.push({ tag, projectName });
    }
  }
  const projectScore = Math.min(20, matchedProjects.length * 6);

  // 3. Role-Family & Domain Alignment Score (0..20)
  const targetRoleFamilies = Array.isArray(track.targetRoleFamilies) ? track.targetRoleFamilies : [];
  const domainKeywords = Array.isArray(track.domainKeywords) ? track.domainKeywords : [];
  const directMatch = targetRoleFamilies.includes(jobRoleFamily);

  let roleFamilyScore = 0;
  if (directMatch) {
    roleFamilyScore = 16;
    const domainHit = domainKeywords.some(kw => matchesKeyword(fullText, kw));
    const titleSignalHit = targetRoleFamilies.some(f => TRACK_TITLE_SIGNALS[f]?.test(title));
    if (domainHit || titleSignalHit) {
      roleFamilyScore = 20;
    }
  } else {
    const isAdjacent = targetRoleFamilies.some(target => ADJACENT_ROLE_FAMILIES[target]?.has(jobRoleFamily));
    if (isAdjacent) {
      roleFamilyScore = 8;
    }
  }

  // 4. Experience Fit Score (0..15)
  const expFit = scoreExperienceFit(evaluation.experience, evaluation.seniority, confirmedYears);
  const experienceFitScore = expFit.score;

  // Informational gaps (never hides the role)
  const trackKnownKeys = new Set([
    ...approvedSkills.map(s => normalizeSkill(s).toLowerCase()),
    ...projectTags.map(s => normalizeSkill(s).toLowerCase()),
  ]);
  const gaps = jobKnownSkills
    .filter(skill => !trackKnownKeys.has(skill.toLowerCase()))
    .slice(0, 6);

  const score = Math.min(100, Math.max(0, skillScore + projectScore + roleFamilyScore + experienceFitScore));

  return {
    trackId: track.id,
    trackLabel: track.label || track.id.toUpperCase(),
    score,
    breakdown: {
      skillScore,
      projectScore,
      roleFamilyScore,
      experienceFitScore,
    },
    matchedSkills,
    matchedProjects,
    roleAlignment: {
      matched: directMatch,
      jobRoleFamily,
      trackTargets: [...targetRoleFamilies],
    },
    experienceFit: {
      status: expFit.status,
      rationale: expFit.rationale,
    },
    gaps,
  };
}

export function scoreJobForProfile(job, profile, evaluation) {
  const safeJob = job && typeof job === 'object' ? job : {};
  const evalResult = evaluation ?? evaluateJobFilters(safeJob);
  const confirmedYears = profile?.professionalExperience?.confirmedYears ?? 0;
  const defaultTrackId = typeof profile?.defaultTrackId === 'string' ? profile.defaultTrackId : '';
  const trackList = profile?.tracks && typeof profile.tracks === 'object'
    ? Object.values(profile.tracks).filter(Boolean)
    : [];

  if (trackList.length === 0) {
    return {
      jobId: typeof safeJob.id === 'string' ? safeJob.id : '',
      matcherVersion: MATCHER_VERSION,
      recommendedTrackId: '',
      recommendedTrackLabel: '',
      recommendedScore: 0,
      recommendationRationale: 'No resume tracks configured.',
      perTrack: {},
    };
  }

  const jobText = `${safeJob.title ?? ''}\n${safeJob.description ?? ''}`;
  const jobKnownSkills = extractCanonicalSkills(jobText);

  const perTrack = {};
  const trackScores = [];
  for (const track of trackList) {
    const trackScore = scoreSingleTrack(safeJob, track, confirmedYears, evalResult, jobKnownSkills);
    perTrack[trackScore.trackId] = trackScore;
    trackScores.push(trackScore);
  }

  // Deterministic tie-break: higher score -> defaultTrackId -> alphabetical trackId
  trackScores.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aDefault = a.trackId === defaultTrackId ? 1 : 0;
    const bDefault = b.trackId === defaultTrackId ? 1 : 0;
    if (bDefault !== aDefault) return bDefault - aDefault;
    return a.trackId.localeCompare(b.trackId);
  });

  const best = trackScores[0];
  const runnerUp = trackScores[1] ?? null;
  const parts = [`${best.trackLabel} scored ${best.score}/100`];
  if (runnerUp) {
    parts.push(`(+${best.score - runnerUp.score} over ${runnerUp.trackLabel})`);
  }
  if (best.roleAlignment.matched) {
    parts.push(`aligned with ${best.roleAlignment.jobRoleFamily}`);
  }
  if (best.matchedSkills.length > 0) {
    parts.push(`${best.matchedSkills.length} matched skill${best.matchedSkills.length === 1 ? '' : 's'}`);
  }
  if (best.matchedProjects.length > 0) {
    parts.push(`${best.matchedProjects.length} project tag${best.matchedProjects.length === 1 ? '' : 's'}`);
  }

  return {
    jobId: typeof safeJob.id === 'string' ? safeJob.id : '',
    matcherVersion: MATCHER_VERSION,
    recommendedTrackId: best.trackId,
    recommendedTrackLabel: best.trackLabel,
    recommendedScore: best.score,
    recommendationRationale: parts.join(' — '),
    perTrack,
  };
}

export function sortJobsByMatch(items) {
  const list = Array.isArray(items) ? items.slice() : [];
  return list.sort((a, b) => {
    const scoreA = typeof a?.match?.recommendedScore === 'number' ? a.match.recommendedScore : -1;
    const scoreB = typeof b?.match?.recommendedScore === 'number' ? b.match.recommendedScore : -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const idxA = typeof a?.boardIndex === 'number' ? a.boardIndex : 0;
    const idxB = typeof b?.boardIndex === 'number' ? b.boardIndex : 0;
    return idxA - idxB;
  });
}
