import { extractExperience } from './experience.mjs';
import { SENIORITY_ORDER, inferSeniority } from './seniority.mjs';

export const FILTER_ENGINE_VERSION = '1.0.0';

export const ROLE_FAMILIES = Object.freeze([
  'engineering',
  'product',
  'design',
  'data_ml',
  'security',
  'gtm_sales',
  'operations',
  'people_legal_finance',
  'other',
]);

const hybridWordPattern = /\bhybrid\b/i;
const onsiteWordPattern = /\b(?:on-?site|in[- ]person|in[- ]office)\b/i;
const remoteWordPattern = /\bremote\b/i;

const designEngineerPattern = /\bdesign\s+engineer\b/i;
const solutionsEngineerPattern = /\bsolutions?\s+engineer\b/i;
const engineeringDeptPattern = /\bengineering\b/i;

const coreEngineeringTitlePattern = /\b(?:software|backend|frontend|full-?stack|ios|android|mobile|infrastructure|devops|sre|platform|systems|firmware|qa|test)\s+(?:engineer|developer)\b|\b(?:swe|sde|devops|sre)\b/i;

const roleFamilyPatterns = [
  {
    family: 'security',
    suffix: 'SECURITY',
    pattern: /\b(?:security|appsec|infosec|cyber|grc|threat|soc|trust\s*&\s*safety)\b/i,
  },
  {
    family: 'data_ml',
    suffix: 'DATA-ML',
    pattern: /\b(?:machine learning|ml engineer|ai researcher|data scientist|data engineer|analytics engineer|applied ai|research scientist|llm|artificial intelligence)\b/i,
  },
  {
    family: 'product',
    suffix: 'PRODUCT',
    pattern: /\b(?:product manager|product management|apm|product operations|product ops|product strategy|group product manager|gpm)\b/i,
  },
  {
    family: 'design',
    suffix: 'DESIGN',
    pattern: /\b(?:designer|ux|ui\/ux|product design|brand design|visual design|interaction design)\b/i,
  },
  {
    family: 'engineering',
    suffix: 'ENGINEERING',
    pattern: coreEngineeringTitlePattern,
  },
  {
    family: 'gtm_sales',
    suffix: 'GTM-SALES',
    pattern: /\b(?:sales|account executive|bdr|sdr|solutions?\s+architect|customer success|marketing|growth|partnerships|revenue|field marketing|pre-?sales)\b/i,
  },
  {
    family: 'people_legal_finance',
    suffix: 'PEOPLE-LEGAL-FINANCE',
    pattern: /\b(?:recruiting|recruiter|talent|people|hr|human resources|legal|counsel|attorney|finance|accounting|accountant|controller|payroll|tax)\b/i,
  },
  {
    family: 'operations',
    suffix: 'OPERATIONS',
    pattern: /\b(?:operations|bizops|strategy\s*&\s*operations|supply chain|workplace|chief of staff)\b/i,
  },
  {
    family: 'engineering',
    suffix: 'ENGINEERING',
    pattern: /\b(?:software|engineer|developer|backend|frontend|full-?stack|ios|android|mobile|infrastructure|platform|systems|firmware|qa)\b/i,
  },
];

const locationAliases = new Map([
  ['sf', { boundary: /\bsf\b/i, substrings: ['san francisco'] }],
  ['san francisco', { boundary: /\bsf\b/i, substrings: ['san francisco'] }],
  ['nyc', { boundary: /\bnyc\b/i, substrings: ['new york'] }],
  ['new york', { boundary: /\bnyc\b/i, substrings: ['new york'] }],
  ['la', { boundary: /\bla\b/i, substrings: ['los angeles'] }],
  ['los angeles', { boundary: /\bla\b/i, substrings: ['los angeles'] }],
  ['us', { boundary: /\b(?:us|usa|u\.s\.a)\b|\bu\.s\.(?!\w)/i, substrings: ['united states'] }],
  ['united states', { boundary: /\b(?:us|usa|u\.s\.a)\b|\bu\.s\.(?!\w)/i, substrings: ['united states'] }],
]);

function makeWorkMode(mode, ruleId, evidence) {
  return {
    mode,
    ruleId,
    ruleVersion: FILTER_ENGINE_VERSION,
    evidence: String(evidence ?? ''),
  };
}

export function normalizeWorkMode(job) {
  const workplaceType = typeof job?.workplaceType === 'string' ? job.workplaceType : null;
  const isRemote = typeof job?.isRemote === 'boolean' ? job.isRemote : null;
  const location = typeof job?.location === 'string' ? job.location.trim() : '';
  const secondaryLocations = Array.isArray(job?.secondaryLocations)
    ? job.secondaryLocations.filter(item => typeof item === 'string' && item.trim().length > 0)
    : [];

  if (workplaceType === 'Remote' || isRemote === true) {
    return makeWorkMode(
      'remote',
      'WM-EXPLICIT-REMOTE',
      workplaceType === 'Remote' ? 'workplaceType=Remote' : 'isRemote=true',
    );
  }
  if (workplaceType === 'Hybrid' || hybridWordPattern.test(location)) {
    return makeWorkMode(
      'hybrid',
      'WM-HYBRID',
      workplaceType === 'Hybrid' ? 'workplaceType=Hybrid' : location,
    );
  }
  if (workplaceType === 'OnSite' || onsiteWordPattern.test(location)) {
    return makeWorkMode(
      'onsite',
      'WM-ONSITE',
      workplaceType === 'OnSite' ? 'workplaceType=OnSite' : location,
    );
  }
  if (remoteWordPattern.test(location)) {
    return makeWorkMode('remote', 'WM-LOCATION-REMOTE', location);
  }
  const remoteSecondary = secondaryLocations.find(loc => remoteWordPattern.test(loc));
  if (remoteSecondary) {
    return makeWorkMode('remote', 'WM-LOCATION-REMOTE', remoteSecondary);
  }
  if (isRemote === false && location.length > 0) {
    return makeWorkMode('onsite', 'WM-ISREMOTE-FALSE', `isRemote=false (${location})`);
  }
  return makeWorkMode('unknown', 'WM-UNKNOWN', 'No work mode signal');
}

function makeRoleFamily(family, ruleId, evidence) {
  return {
    family,
    ruleId,
    ruleVersion: FILTER_ENGINE_VERSION,
    evidence: String(evidence ?? ''),
  };
}

export function classifyRoleFamily(job) {
  const title = typeof job?.title === 'string' ? job.title.trim() : '';
  const department = typeof job?.department === 'string' ? job.department.trim() : '';
  const team = typeof job?.team === 'string' ? job.team.trim() : '';
  const deptTeam = [department, team].filter(Boolean).join(' / ');

  if (designEngineerPattern.test(title)) {
    if (engineeringDeptPattern.test(deptTeam)) {
      return makeRoleFamily('engineering', 'RF-TITLE-ENGINEERING', `${title} (${deptTeam})`);
    }
    return makeRoleFamily('design', 'RF-TITLE-DESIGN', title);
  }

  if (solutionsEngineerPattern.test(title)) {
    if (engineeringDeptPattern.test(deptTeam)) {
      return makeRoleFamily('engineering', 'RF-TITLE-ENGINEERING', `${title} (${deptTeam})`);
    }
    return makeRoleFamily('gtm_sales', 'RF-TITLE-GTM-SALES', title);
  }

  for (const rule of roleFamilyPatterns) {
    if (rule.pattern.test(title)) {
      return makeRoleFamily(rule.family, `RF-TITLE-${rule.suffix}`, title);
    }
  }

  if (deptTeam) {
    for (const rule of roleFamilyPatterns) {
      if (rule.pattern.test(deptTeam)) {
        return makeRoleFamily(rule.family, `RF-DEPT-${rule.suffix}`, deptTeam);
      }
    }
  }

  return makeRoleFamily('other', 'RF-OTHER', title || deptTeam || 'Unclassified');
}

function locationMatchesTerm(locations, term, workMode) {
  if (term === 'remote' && workMode.mode === 'remote') return true;
  const alias = locationAliases.get(term);
  for (const loc of locations) {
    const lower = loc.toLowerCase();
    if (alias) {
      if (alias.boundary.test(loc)) return true;
      if (alias.substrings.some(sub => lower.includes(sub))) return true;
    } else if (lower.includes(term)) {
      return true;
    }
  }
  return false;
}

export function evaluateJobFilters(job, criteria = {}) {
  const safeJob = job && typeof job === 'object' ? job : {};
  const safeCriteria = criteria && typeof criteria === 'object' ? criteria : {};
  const includeUnknownMetadata = safeCriteria.includeUnknownMetadata !== false;

  const experience = extractExperience(safeJob.description ?? '');
  const seniority = inferSeniority(safeJob, experience);
  const roleFamily = classifyRoleFamily(safeJob);
  const workMode = normalizeWorkMode(safeJob);
  const employmentType = typeof safeJob.employmentType === 'string' ? safeJob.employmentType : null;

  const hiddenBy = [];

  // 1. Max YOE (FLT-YOE-MAX)
  if (
    safeCriteria.maxYears != null &&
    typeof safeCriteria.maxYears === 'number' &&
    Number.isFinite(safeCriteria.maxYears) &&
    safeCriteria.maxYears >= 0 &&
    experience.filterable === true &&
    experience.minimum > safeCriteria.maxYears
  ) {
    hiddenBy.push({
      dimension: 'experience',
      ruleId: 'FLT-YOE-MAX',
      ruleVersion: FILTER_ENGINE_VERSION,
      reasonCode: 'YOE_EXCEEDS_MAX',
      evidence: experience.evidence || `Requires ${experience.minimum}+ years (max ${safeCriteria.maxYears})`,
    });
  }

  // 2. Max Seniority (FLT-SEN-MAX)
  if (
    typeof safeCriteria.maxSeniority === 'string' &&
    Object.hasOwn(SENIORITY_ORDER, safeCriteria.maxSeniority) &&
    seniority.rank !== null &&
    seniority.rank > SENIORITY_ORDER[safeCriteria.maxSeniority]
  ) {
    hiddenBy.push({
      dimension: 'seniority',
      ruleId: 'FLT-SEN-MAX',
      ruleVersion: FILTER_ENGINE_VERSION,
      reasonCode: 'SENIORITY_EXCEEDS_MAX',
      evidence: `Inferred ${seniority.level} (${seniority.ruleId}) exceeds max ${safeCriteria.maxSeniority}`,
    });
  }

  // 3. Work Mode (FLT-WORKMODE)
  if (Array.isArray(safeCriteria.workModes) && safeCriteria.workModes.length > 0) {
    const allowedModes = new Set(
      safeCriteria.workModes
        .filter(item => typeof item === 'string')
        .map(item => item.trim().toLowerCase()),
    );
    if (allowedModes.size > 0) {
      if (workMode.mode === 'unknown') {
        if (!includeUnknownMetadata) {
          hiddenBy.push({
            dimension: 'workMode',
            ruleId: 'FLT-WORKMODE',
            ruleVersion: FILTER_ENGINE_VERSION,
            reasonCode: 'WORKMODE_UNKNOWN',
            evidence: 'Work mode is unknown and includeUnknownMetadata is false',
          });
        }
      } else if (!allowedModes.has(workMode.mode)) {
        hiddenBy.push({
          dimension: 'workMode',
          ruleId: 'FLT-WORKMODE',
          ruleVersion: FILTER_ENGINE_VERSION,
          reasonCode: 'WORKMODE_MISMATCH',
          evidence: `Work mode '${workMode.mode}' not in [${[...allowedModes].join(', ')}]`,
        });
      }
    }
  }

  // 4. Location Query (FLT-LOCATION)
  if (typeof safeCriteria.locationQuery === 'string' && safeCriteria.locationQuery.trim().length > 0) {
    const terms = safeCriteria.locationQuery
      .split(/[,;]/)
      .map(term => term.trim().toLowerCase())
      .filter(Boolean);
    if (terms.length > 0) {
      const locations = [];
      if (typeof safeJob.location === 'string' && safeJob.location.trim()) {
        locations.push(safeJob.location.trim());
      }
      if (Array.isArray(safeJob.secondaryLocations)) {
        for (const loc of safeJob.secondaryLocations) {
          if (typeof loc === 'string' && loc.trim()) locations.push(loc.trim());
        }
      }

      if (locations.length === 0 && !(terms.includes('remote') && workMode.mode === 'remote')) {
        if (!includeUnknownMetadata) {
          hiddenBy.push({
            dimension: 'location',
            ruleId: 'FLT-LOCATION',
            ruleVersion: FILTER_ENGINE_VERSION,
            reasonCode: 'LOCATION_UNKNOWN',
            evidence: 'Location is missing and includeUnknownMetadata is false',
          });
        }
      } else if (!terms.some(term => locationMatchesTerm(locations, term, workMode))) {
        hiddenBy.push({
          dimension: 'location',
          ruleId: 'FLT-LOCATION',
          ruleVersion: FILTER_ENGINE_VERSION,
          reasonCode: 'LOCATION_MISMATCH',
          evidence: `Locations [${locations.join('; ')}] did not match '${safeCriteria.locationQuery.trim()}'`,
        });
      }
    }
  }

  // 5. Employment Type (FLT-EMPTYPE)
  if (Array.isArray(safeCriteria.employmentTypes) && safeCriteria.employmentTypes.length > 0) {
    const allowedTypes = new Set(safeCriteria.employmentTypes.filter(item => typeof item === 'string'));
    if (allowedTypes.size > 0) {
      if (employmentType === null) {
        if (!includeUnknownMetadata) {
          hiddenBy.push({
            dimension: 'employmentType',
            ruleId: 'FLT-EMPTYPE',
            ruleVersion: FILTER_ENGINE_VERSION,
            reasonCode: 'EMPTYPE_UNKNOWN',
            evidence: 'Employment type is unknown and includeUnknownMetadata is false',
          });
        }
      } else if (!allowedTypes.has(employmentType)) {
        hiddenBy.push({
          dimension: 'employmentType',
          ruleId: 'FLT-EMPTYPE',
          ruleVersion: FILTER_ENGINE_VERSION,
          reasonCode: 'EMPTYPE_MISMATCH',
          evidence: `Employment type '${employmentType}' not in [${[...allowedTypes].join(', ')}]`,
        });
      }
    }
  }

  // 6. Role Family (FLT-ROLEFAMILY)
  if (Array.isArray(safeCriteria.roleFamilies) && safeCriteria.roleFamilies.length > 0) {
    const allowedFamilies = new Set(safeCriteria.roleFamilies.filter(item => typeof item === 'string'));
    if (allowedFamilies.size > 0 && !allowedFamilies.has(roleFamily.family)) {
      hiddenBy.push({
        dimension: 'roleFamily',
        ruleId: 'FLT-ROLEFAMILY',
        ruleVersion: FILTER_ENGINE_VERSION,
        reasonCode: 'ROLEFAMILY_MISMATCH',
        evidence: `Role family '${roleFamily.family}' (${roleFamily.ruleId}) not in [${[...allowedFamilies].join(', ')}]`,
      });
    }
  }

  // 7. Entry-Level Preset (FLT-ENTRY-ONLY)
  if (safeCriteria.entryLevelOnly === true) {
    if (seniority.isIntern) {
      hiddenBy.push({
        dimension: 'entryLevel',
        ruleId: 'FLT-ENTRY-ONLY',
        ruleVersion: FILTER_ENGINE_VERSION,
        reasonCode: 'ENTRY_ONLY_EXCLUDES_INTERN',
        evidence: `Role classified as intern (${seniority.ruleId})`,
      });
    } else if (seniority.rank !== null && seniority.rank > SENIORITY_ORDER.entry) {
      hiddenBy.push({
        dimension: 'entryLevel',
        ruleId: 'FLT-ENTRY-ONLY',
        ruleVersion: FILTER_ENGINE_VERSION,
        reasonCode: 'ENTRY_ONLY_SENIORITY_TOO_HIGH',
        evidence: `Inferred seniority '${seniority.level}' (${seniority.ruleId}) exceeds entry level`,
      });
    } else if (experience.filterable === true && experience.minimum > 2) {
      hiddenBy.push({
        dimension: 'entryLevel',
        ruleId: 'FLT-ENTRY-ONLY',
        ruleVersion: FILTER_ENGINE_VERSION,
        reasonCode: 'ENTRY_ONLY_YOE_TOO_HIGH',
        evidence: experience.evidence || `Requires ${experience.minimum}+ years (entry-level preset max 2)`,
      });
    }
  }

  const hidden = hiddenBy.length > 0;
  return {
    jobId: typeof safeJob.id === 'string' ? safeJob.id : '',
    visible: !hidden,
    hidden,
    hiddenBy,
    experience,
    seniority,
    roleFamily,
    workMode,
    employmentType,
  };
}

export function filterJobs(jobs, criteria = {}) {
  const list = Array.isArray(jobs) ? jobs : [];
  const evaluations = list.map(job => evaluateJobFilters(job, criteria));
  let visibleCount = 0;
  let hiddenCount = 0;
  for (const evaluation of evaluations) {
    if (evaluation.hidden) hiddenCount += 1;
    else visibleCount += 1;
  }
  return { evaluations, visibleCount, hiddenCount };
}
