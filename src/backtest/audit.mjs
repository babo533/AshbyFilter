import { assessExperience, extractExperience } from '../core/experience.mjs';
import { assessExperienceLegacy, extractExperienceLegacy } from './legacy-experience.mjs';

export const AUDIT_ACCURACY_TARGET = 0.9;
export const AUDIT_FALSE_HIDE_LIMIT = 0.02;

function emptyDistribution() {
  return {
    total: 0,
    stated: 0,
    statedFilterable: 0,
    preferred: 0,
    review: 0,
    unspecified: 0,
  };
}

function recordInDistribution(dist, res) {
  dist.total += 1;
  if (res.kind === 'stated') {
    dist.stated += 1;
    if (res.filterable) dist.statedFilterable += 1;
  } else if (res.kind === 'preferred') {
    dist.preferred += 1;
  } else if (res.kind === 'review') {
    dist.review += 1;
  } else {
    dist.unspecified += 1;
  }
}

export function compareLegacyVsV2(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  const legacy = emptyDistribution();
  const upgraded = emptyDistribution();
  let reviewToStatedCount = 0;
  let reviewToPreferredOrUnspecifiedCount = 0;
  let statedToReviewCount = 0;
  const sampleImprovements = [];

  for (const job of list) {
    const desc = typeof job?.description === 'string' ? job.description : '';
    const v1 = extractExperienceLegacy(desc);
    const v2 = extractExperience(desc);

    recordInDistribution(legacy, v1);
    recordInDistribution(upgraded, v2);

    if (v1.kind === 'review' && v2.kind === 'stated' && v2.filterable) {
      reviewToStatedCount += 1;
      if (sampleImprovements.length < 10) {
        sampleImprovements.push({
          board: job.board ?? '',
          title: job.title ?? '',
          v1Kind: v1.kind,
          v2Kind: v2.kind,
          v2Minimum: v2.minimum,
          v2RuleId: v2.ruleId,
          evidence: v2.evidence ?? '',
        });
      }
    } else if (v1.kind === 'review' && (v2.kind === 'preferred' || v2.kind === 'unspecified')) {
      reviewToPreferredOrUnspecifiedCount += 1;
    } else if (v1.kind === 'stated' && v2.kind === 'review') {
      statedToReviewCount += 1;
    }
  }

  const falseReviewReductionCount = Math.max(0, legacy.review - upgraded.review);
  const falseReviewReductionRate = legacy.review > 0 ? falseReviewReductionCount / legacy.review : 0;

  return {
    totalJobs: list.length,
    legacy,
    upgraded,
    deltas: {
      statedDelta: upgraded.stated - legacy.stated,
      statedFilterableDelta: upgraded.statedFilterable - legacy.statedFilterable,
      reviewDelta: upgraded.review - legacy.review,
      reviewToStatedCount,
      reviewToPreferredOrUnspecifiedCount,
      statedToReviewCount,
      falseReviewReductionCount,
      falseReviewReductionRate,
    },
    sampleImprovements,
  };
}

export function evaluateAuditCorpus(cases, options = {}) {
  const list = Array.isArray(cases) ? cases : [];
  const limit = typeof options.limit === 'number' && Number.isFinite(options.limit) ? options.limit : 2;
  const assessor = typeof options.assessFn === 'function' ? options.assessFn : assessExperience;

  let explicitMinimumTotal = 0;
  let explicitMinimumCorrect = 0;
  let suitableTotal = 0;
  const falseHides = [];
  const explicitMisses = [];

  for (const item of list) {
    const assessment = assessor(item.description ?? '', limit);

    if (item.expectedKind === 'stated' && typeof item.expectedMinimum === 'number') {
      explicitMinimumTotal += 1;
      const isCorrect =
        assessment.kind === 'stated' &&
        assessment.minimum === item.expectedMinimum &&
        assessment.filterable === true;
      if (isCorrect) {
        explicitMinimumCorrect += 1;
      } else {
        explicitMisses.push({
          id: item.id,
          board: item.board,
          title: item.title,
          expectedMinimum: item.expectedMinimum,
          parsedKind: assessment.kind,
          parsedMinimum: assessment.minimum ?? null,
          filterable: assessment.filterable,
          ruleId: assessment.ruleId ?? 'LEGACY',
          evidence: assessment.evidence ?? '',
        });
      }
    }

    if (item.suitableAtLimit2 === true) {
      suitableTotal += 1;
      if (assessment.hidden === true) {
        falseHides.push({
          id: item.id,
          board: item.board,
          title: item.title,
          parsedMinimum: assessment.minimum ?? -1,
          ruleId: assessment.ruleId ?? 'LEGACY',
          evidence: assessment.evidence ?? '',
          notes: item.notes,
        });
      }
    }
  }

  const explicitMinimumAccuracy =
    explicitMinimumTotal > 0 ? explicitMinimumCorrect / explicitMinimumTotal : 1;
  const falseHideRate = suitableTotal > 0 ? falseHides.length / suitableTotal : 0;

  return {
    totalLabeled: list.length,
    explicitMinimumTotal,
    explicitMinimumCorrect,
    explicitMinimumAccuracy,
    suitableTotal,
    falseHideCount: falseHides.length,
    falseHideRate,
    falseHides,
    explicitMisses,
    passesTargets:
      explicitMinimumAccuracy >= AUDIT_ACCURACY_TARGET &&
      falseHideRate < AUDIT_FALSE_HIDE_LIMIT,
  };
}

export function evaluateAuditComparison(cases, options = {}) {
  const v1 = evaluateAuditCorpus(cases, { ...options, assessFn: assessExperienceLegacy });
  const v2 = evaluateAuditCorpus(cases, { ...options, assessFn: assessExperience });
  return { v1, v2 };
}
