import { extractExperience } from './experience.mjs';

export const SENIORITY_RULES_VERSION = '1.0.0';

export const SENIORITY_ORDER = Object.freeze({
  intern: 0,
  entry: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  manager: 5,
  director: 6,
  executive: 7,
});

const internTitlePattern = /\b(?:intern|internship|co-op|summer analyst|student researcher)\b/i;
const executiveTitlePattern = /\b(?:chief\s+[a-z]+\s+officer|c(?:[eotfimp]|is)o|vp|vice president|svp|evp|avp|associate vice president|head of|president|general manager)\b/i;
const directorTitlePattern = /\b(?:director|associate director|senior director|managing director)\b/i;
const managerTitlePattern = /\b(?:engineering manager|design manager|data science manager|analytics manager|security manager|sales manager|group product manager|gpm|people manager|hiring manager|engineering leader|team lead|tech lead manager|tlm|product manager,?\s*(?:lead|group)|manager,\s*[a-z]+\s+engineering|manager of)\b/i;
const staffTitlePattern = /\b(?:staff|principal|distinguished|fellow|l6|l7|ic5|ic6|founding\s+(?:staff|principal))\b/i;
const chiefOfStaffPattern = /\bchief\s+of\s+staff\b/i;
const architectPattern = /\barchitect\b/i;
const solutionsArchitectPattern = /\bsolutions?\s+architect\b/i;
const seniorTitlePattern = /\b(?:senior|sr|l5|ic4|iii|iv)\b/i;
const leadPattern = /\blead\b/i;
const leadGenerationPattern = /\blead\s+generation\b/i;
const entryTitlePattern = /\b(?:new grad(?:uate)?|university grad(?:uate)?|campus|early career|entry[- ]level|junior|jr|apm|associate product manager|associate software engineer|associate engineer|software engineer\s+i|engineer\s+i|swe\s+i|sde\s+i|pm\s+i|analyst\s+i|l3|ic1|ic2|graduate\s+(?:software\s+)?engineer|associate)\b/i;
const midTitlePattern = /\b(?:mid[- ]level|software engineer\s+ii|engineer\s+ii|swe\s+ii|sde\s+ii|l4|ic3)\b/i;
const descriptionEntryPatternGlobal = /\b(?:no more than [12] years?|0[-–—][12]\s+years?|(?:recent|new) grad(?:uate)?s?|early in your career|0\+?\s*years?)\b/gi;
const gradPhrasePattern = /\b(?:recent|new) grad(?:uate)?s?\b/i;
const mentorOrManageVerbPattern = /\b(?:mentor(?:ing)?|manag(?:e|ing)|coach(?:ing)?|hir(?:e|ing)|lead(?:ing)?|supervis(?:e|ing)|train(?:ing)?|guid(?:e|ing)|onboard(?:ing)?)\b/i;
const foundingTitlePattern = /\bfounding\b/i;

function findDescriptionEntrySignal(description) {
  if (!description) return null;
  for (const match of description.matchAll(descriptionEntryPatternGlobal)) {
    const phrase = match[0];
    if (gradPhrasePattern.test(phrase)) {
      const idx = match.index ?? 0;
      const beforeClause = description
        .slice(Math.max(0, idx - 60), idx)
        .split(/[.!?\n;]/)
        .pop() ?? '';
      if (mentorOrManageVerbPattern.test(beforeClause)) {
        continue;
      }
    }
    return phrase;
  }
  return null;
}

function makeAssessment({
  level,
  confidence,
  isEntryLevelFriendly = false,
  isIntern = false,
  entryLevelSignal = 'none',
  ruleId,
  evidence,
}) {
  return {
    level,
    rank: Object.hasOwn(SENIORITY_ORDER, level) ? SENIORITY_ORDER[level] : null,
    confidence,
    isEntryLevelFriendly,
    isIntern,
    entryLevelSignal,
    ruleId,
    ruleVersion: SENIORITY_RULES_VERSION,
    evidence: String(evidence ?? '').slice(0, 350),
  };
}

export function inferSeniority(job, experience) {
  const title = typeof job?.title === 'string' ? job.title.trim() : '';
  const employmentType = typeof job?.employmentType === 'string' ? job.employmentType.trim() : null;
  const description = typeof job?.description === 'string' ? job.description : '';

  // 1. Intern (tracked separately from full-time entry-level)
  if (employmentType === 'Intern' || internTitlePattern.test(title)) {
    return makeAssessment({
      level: 'intern',
      confidence: 'high',
      isEntryLevelFriendly: false,
      isIntern: true,
      entryLevelSignal: 'none',
      ruleId: 'SEN-TITLE-INTERN',
      evidence: employmentType === 'Intern' && !internTitlePattern.test(title)
        ? `employmentType=Intern (${title || 'untitled'})`
        : title,
    });
  }

  // 2. Executive
  if (executiveTitlePattern.test(title)) {
    return makeAssessment({
      level: 'executive',
      confidence: 'high',
      ruleId: 'SEN-TITLE-EXEC',
      evidence: title,
    });
  }

  // 3. Director (precedes Entry so "Associate Director" is never misclassified)
  if (directorTitlePattern.test(title)) {
    return makeAssessment({
      level: 'director',
      confidence: 'high',
      ruleId: 'SEN-TITLE-DIRECTOR',
      evidence: title,
    });
  }

  // 4. Manager (excludes IC titles like Product Manager / Account Manager)
  if (managerTitlePattern.test(title)) {
    return makeAssessment({
      level: 'manager',
      confidence: 'high',
      ruleId: 'SEN-TITLE-MANAGER',
      evidence: title,
    });
  }

  // 5. Staff / Principal / Distinguished / Architect (excludes Chief of Staff and plain Solutions Architect)
  const isStaffToken = staffTitlePattern.test(title) && !chiefOfStaffPattern.test(title);
  const isNonSolutionsArchitect = architectPattern.test(title) && !solutionsArchitectPattern.test(title);
  if (isStaffToken || isNonSolutionsArchitect) {
    return makeAssessment({
      level: 'staff',
      confidence: 'high',
      ruleId: 'SEN-TITLE-STAFF',
      evidence: title,
    });
  }

  // 6. Senior / Lead (excludes "Lead Generation")
  const isLeadToken = leadPattern.test(title) && !leadGenerationPattern.test(title);
  if (seniorTitlePattern.test(title) || isLeadToken) {
    return makeAssessment({
      level: 'senior',
      confidence: 'high',
      ruleId: 'SEN-TITLE-SENIOR',
      evidence: title,
    });
  }

  // 7. Explicit Entry-Level / Early-Career (runs after rules 2-6 so compound titles are safe)
  if (entryTitlePattern.test(title)) {
    return makeAssessment({
      level: 'entry',
      confidence: 'high',
      isEntryLevelFriendly: true,
      entryLevelSignal: 'explicit',
      ruleId: 'SEN-TITLE-ENTRY',
      evidence: title,
    });
  }

  // 8. Mid-Level Explicit Title
  if (midTitlePattern.test(title)) {
    return makeAssessment({
      level: 'mid',
      confidence: 'high',
      ruleId: 'SEN-TITLE-MID',
      evidence: title,
    });
  }

  // 9. Description / Experience Fallback
  const exp = experience !== undefined ? experience : (description ? extractExperience(description) : null);
  if (exp?.kind === 'stated' && typeof exp.minimum === 'number' && Number.isFinite(exp.minimum)) {
    if (exp.minimum <= 2) {
      return makeAssessment({
        level: 'entry',
        confidence: 'medium',
        isEntryLevelFriendly: true,
        entryLevelSignal: 'explicit',
        ruleId: 'SEN-YOE-ENTRY',
        evidence: exp.evidence || `${exp.minimum}+ years required`,
      });
    }
    if (exp.filterable === true) {
      if (exp.minimum <= 4) {
        return makeAssessment({
          level: 'mid',
          confidence: 'medium',
          ruleId: 'SEN-YOE-MID',
          evidence: exp.evidence || `${exp.minimum}+ years required`,
        });
      }
      if (exp.minimum <= 7) {
        return makeAssessment({
          level: 'senior',
          confidence: 'medium',
          ruleId: 'SEN-YOE-SENIOR',
          evidence: exp.evidence || `${exp.minimum}+ years required`,
        });
      }
      return makeAssessment({
        level: 'staff',
        confidence: 'medium',
        ruleId: 'SEN-YOE-STAFF',
        evidence: exp.evidence || `${exp.minimum}+ years required`,
      });
    }
  }

  const descEntryPhrase = findDescriptionEntrySignal(description);
  if (descEntryPhrase) {
    return makeAssessment({
      level: 'entry',
      confidence: 'medium',
      isEntryLevelFriendly: true,
      entryLevelSignal: 'explicit',
      ruleId: 'SEN-DESC-ENTRY',
      evidence: descEntryPhrase,
    });
  }

  if (foundingTitlePattern.test(title)) {
    return makeAssessment({
      level: 'unknown',
      confidence: 'low',
      isEntryLevelFriendly: false,
      entryLevelSignal: 'likely',
      ruleId: 'SEN-FOUNDING-AMBIGUOUS',
      evidence: title,
    });
  }

  return makeAssessment({
    level: 'unknown',
    confidence: 'low',
    ruleId: 'SEN-UNKNOWN',
    evidence: title || 'No seniority signal',
  });
}
