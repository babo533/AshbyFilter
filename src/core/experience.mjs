export const EXPERIENCE_PARSER_VERSION = '2.0.0';

const MAX_PLAUSIBLE_YOE = 30;
const EVIDENCE_MAX_LENGTH = 350;

const yearCount = /\b\d{1,3}(?:\s*[-–—]\s*\d{1,3}|\+)?\s*[- ]?\s*(?:years?|yrs?)(?!-old\b)\b/i;
const yearCountGlobal = /\b(\d{1,3})(?:\s*[-–—]\s*(\d{1,3})|\+)?\s*[- ]?\s*(?:years?|yrs?)(?!-old\b)\b/gi;

const leadInPrefix = /^(?:[A-Za-z][A-Za-z0-9 &/'-]{1,45}:\s+)/;
const leadIntro = '(?:(?:you\\s+)?(?:have|bring|possess)\\s+|we\\s+require\\s+|with\\s+|must\\s+have\\s+|requires?\\s+)?';
const approxGroup = '(around|roughly|approximately|about|ideally)\\s+';
const minBoundGroup = '(at least|a minimum of|minimum of|minimum)\\s+';
const numGroup = "(\\d{1,2})(\\+|\\s*[-–—]\\s*(\\d{1,2}))?\\s*[- ]?\\s*(?:years?|yrs?)(?!-old\\b)['’]?";
const modifierGroup = "(?:[a-z0-9][a-z0-9/&+'-]*(?:\\.[a-z0-9]+)*,?\\s+){0,8}";
const domainVerbGroup = '(?:in|as an?|working (?:in|with|on|as)|building|developing|designing|leading|managing|selling|operating|shipping|architecting)\\b';

const experiencePatternA = new RegExp(
  `^${leadIntro}(?:${approxGroup})?(?:${minBoundGroup})?${numGroup}\\s+(?:of\\s+)?${modifierGroup}experience\\b(.*)$`,
  'i',
);

const experiencePatternB = new RegExp(
  `^${leadIntro}(?:${approxGroup})?(?:${minBoundGroup})?${numGroup}\\s+(?:of\\s+)?${domainVerbGroup}(.*)$`,
  'i',
);

const nonRequirementPattern = /\b(?:our company has|we have been|founded \d+ years|after \d+ years|every \d+ years|years? ago|in the (?:last|past) \d+ years|over the (?:last|past) \d+ years|within \d+ years|paid (?:sabbatical|month off|leave) after)\b/i;
const upperCapPattern = /\b(?:up to|no more than|less than|fewer than|under|without|at most|maximum of)\s+\d{1,2}\b/i;

const preferredWording = /\b(?:preferred|preferably|nice to have|nice-to-have|bonus(?: points)?|ideally|desired|a plus|helpful|optional)\b/i;
const requiredWording = /\b(?:required|minimum|at least|must have|or more)\b/i;
const hardReqMarker = /\b(?:required|must have|minimum|we require|requires)\b/i;
const barePreferenceTag = /^\s*(?:preferred|preferably|optional|a plus|is a plus|nice to have|nice-to-have|desired|helpful|bonus(?:\s+points)?)\s*\)?\.?\s*$/i;

const contextHeading = /^(?:[A-Z][A-Z\s&’'/-]{2,70}:?|[^.!?]{3,75}:)$/;
const optionalSection = /\b(?:preferred|nice to have|nice-to-haves?|bonus(?: points)?|ideal(?:ly)?|majority|desired)\b/i;
const requiredSection = /^(?:requirements|(?:required|minimum|basic|essential)\s+(?:requirements|qualifications|experience|skills)|must[ -]haves?)\s*:?$/i;

const nonYearWaiverPattern = /\b(?:waiv\w*|substitut\w*)\b/i;
const nonYearEquivalentQualPattern = /\bequivalent\s+(?:[a-z]+\s+){0,3}(?:experience|education|degree|combination|qualifications?|training|background)\b/i;
const nonYearAlternativeQualPattern = /\balternative(?:ly)?\s+(?:[a-z]+\s+){0,2}(?:qualifications?|experience|requirements?|paths?|credentials?|background|degree|education)\b/i;
const nonYearQualContext = /\b(?:experience|requirements?|qualifications?|degree|education)\b/i;
const standaloneAlternativeTarget = /\b(?:degree|bachelor'?s?|master'?s?|b\.?s\.?|m\.?s\.?|mba|ph\.?d\.?|doctorate|experience|qualifications?|education|equivalent|combination|background)\b/i;

const waiverKeywords = /\b(?:depending on|alternatively|alternatives?|waived|substitut\w*)\b/i;
const orDegreeAlternative = /\bor\s+(?:a\s+|an\s+)?(?:relevant\s+|related\s+|advanced\s+|graduate\s+)?(?:degree|bachelor'?s?|master'?s?|b\.?s\.?|m\.?s\.?|mba|ph\.?d\.?|doctorate)\b/i;
const orNumberAlternative = /\bor\s+(?:\d{1,2}\+?\s*(?:years?|yrs?)|(?:at least|minimum)\s+\d{1,2})\b/i;
const degreePairOrAlternative = /\b(?:bs|b\.s\.|ba|b\.a\.|bachelor'?s?)\b[^.]{0,40}\bor\b[^.]{0,40}\b(?:ms|m\.s\.|master'?s?|ph\.?d\.?|doctorate)\b/i;
const equivalentWaiverContext = /\b(?:education|degree|combination|project|practical|training|qualifications?)\b/i;
const equivalentExperiencePhrase = /\bequivalent\s+(?:[a-z]+\s+){0,3}(?:experience|years?|background)\b/i;
const safeEquivalentRoleList = /\b(?:as|in)\s+an?\s+[^.]{1,120}\bor\s+equivalent(?:\s+role)?\b/i;

const abbreviationEnding = /(?:^|\s)(?:sr|jr|dr|mr|ms|mrs|vs|etc|e\.g|i\.e|b\.s|m\.s|b\.a|m\.a|ph\.d|u\.s)\.$/i;

function normalizeLine(rawLine) {
  return rawLine
    .trim()
    .replace(/^[-•*▪◦‣]\s+/, '')
    .replace(/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+\s*/u, '')
    .replace(/^[-•*▪◦‣]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentences(line) {
  const rawParts = line.split(/(?<=[.!?])\s+/);
  const sentences = [];
  for (const part of rawParts) {
    if (sentences.length > 0 && abbreviationEnding.test(sentences[sentences.length - 1])) {
      sentences[sentences.length - 1] = `${sentences[sentences.length - 1]} ${part}`;
    } else {
      sentences.push(part);
    }
  }
  return sentences;
}

function extractYearTokens(line) {
  const tokens = [];
  for (const match of line.matchAll(yearCountGlobal)) {
    const min = Number(match[1]);
    const max = match[2] === undefined ? null : Number(match[2]);
    tokens.push({ min, max, index: match.index ?? 0, text: match[0] });
  }
  return tokens;
}

function plausibleYearTokens(text) {
  return extractYearTokens(text).filter(
    token => token.min <= MAX_PLAUSIBLE_YOE && (token.max === null || token.max <= MAX_PLAUSIBLE_YOE),
  );
}

function sentenceContainingYear(line) {
  const sentences = splitSentences(line);
  return (
    sentences.find(
      sentence => !nonRequirementPattern.test(sentence) && plausibleYearTokens(sentence).length > 0,
    ) ??
    sentences.find(sentence => plausibleYearTokens(sentence).length > 0) ??
    sentences.find(sentence => yearCount.test(sentence)) ??
    line
  );
}

function hasNonYearAlternativeQualification(line, hasPriorMatch, lastLineMatched) {
  if (nonYearQualContext.test(line) && nonYearWaiverPattern.test(line)) return true;
  if (nonYearEquivalentQualPattern.test(line) || nonYearAlternativeQualPattern.test(line)) return true;
  if (hasPriorMatch && /^(?:or|alternatively)\b/i.test(line)) {
    if (lastLineMatched || standaloneAlternativeTarget.test(line)) return true;
  }
  return false;
}

function hasAlternativeQualification(line, hasPriorMatch, lastLineMatched) {
  if (hasPriorMatch && /^(?:or|alternatively)\b/i.test(line)) {
    if (lastLineMatched || standaloneAlternativeTarget.test(line)) return true;
  }
  if (waiverKeywords.test(line)) return true;
  if (orDegreeAlternative.test(line) || orNumberAlternative.test(line) || degreePairOrAlternative.test(line)) {
    return true;
  }
  if (/\bequivalent\b/i.test(line)) {
    if (
      equivalentWaiverContext.test(line) ||
      equivalentExperiencePhrase.test(line) ||
      !safeEquivalentRoleList.test(line)
    ) {
      return true;
    }
  }
  return false;
}

function withMetadata(result) {
  return {
    ...result,
    ruleVersion: EXPERIENCE_PARSER_VERSION,
    parserVersion: EXPERIENCE_PARSER_VERSION,
  };
}

export function extractExperience(description) {
  let context = 'neutral';
  const matches = [];
  let lastLineMatched = false;
  let unclear = false;
  let unclearRuleId = null;
  let unclearEvidence = null;

  const markUnclear = (ruleId, evidence) => {
    unclear = true;
    if (!unclearRuleId || unclearRuleId === 'EXP-REVIEW-UNPARSED') {
      unclearRuleId = ruleId;
      unclearEvidence = evidence ? evidence.slice(0, EVIDENCE_MAX_LENGTH) : null;
    }
  };

  const lines = String(description ?? '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = normalizeLine(rawLine);
    if (!line) continue;

    const prevLineMatched = lastLineMatched;
    lastLineMatched = false;

    if (!yearCount.test(line)) {
      const optionalHeading = line.length <= 180 && line.endsWith(':') && optionalSection.test(line);
      if (optionalHeading || requiredSection.test(line) || contextHeading.test(line)) {
        if (optionalSection.test(line)) context = 'preferred';
        else if (requiredSection.test(line)) context = 'required';
        else if (context !== 'preferred') context = 'neutral';
      }
      if (hasNonYearAlternativeQualification(line, matches.length > 0, prevLineMatched)) {
        markUnclear('EXP-REVIEW-ALTERNATIVE', line);
      }
      continue;
    }

    // 1. Select candidate sentences containing plausible human YOE (<=30) and excluding benefit/company-age noise.
    const sentences = splitSentences(line);
    const candidateSentences = sentences.filter(
      sentence => !nonRequirementPattern.test(sentence) && plausibleYearTokens(sentence).length > 0,
    );
    if (candidateSentences.length === 0) continue;

    // 2. Upper-cap / anti-requirement lines never filter as minimums.
    if (candidateSentences.some(sentence => upperCapPattern.test(sentence))) {
      if (/\bexperience\b/i.test(line)) markUnclear('EXP-REVIEW-UNPARSED', line);
      continue;
    }

    // 3. Contextual alternative qualification check (Fix #1).
    if (hasAlternativeQualification(line, matches.length > 0, prevLineMatched)) {
      markUnclear('EXP-REVIEW-ALTERNATIVE', line);
      continue;
    }

    // 4. Multiple distinct year thresholds on a single line -> conservative review.
    const totalPlausibleTokens = candidateSentences.reduce(
      (sum, sentence) => sum + plausibleYearTokens(sentence).length,
      0,
    );
    if (totalPlausibleTokens > 1) {
      markUnclear('EXP-REVIEW-MULTI-CLAUSE', line);
      continue;
    }

    // 5. Scope parsing to the sentence containing the plausible year expression and strip optional lead-in prefix.
    const matchedSentence = sentenceContainingYear(line);
    const prefixMatch = leadInPrefix.exec(matchedSentence);
    const clause = prefixMatch ? matchedSentence.slice(prefixMatch[0].length) : matchedSentence;

    let match = experiencePatternA.exec(clause);
    let isDomainPattern = false;
    if (!match) {
      match = experiencePatternB.exec(clause);
      isDomainPattern = Boolean(match);
    }

    if (!match) {
      if (/\bexperience\b/i.test(matchedSentence)) markUnclear('EXP-REVIEW-UNPARSED', line);
      continue;
    }

    const approxToken = match[1];
    const minBound = match[2];
    const minimum = Number(match[3]);
    const rangeOrPlus = match[4];
    const maximum = match[5] === undefined ? null : Number(match[5]);

    if (minimum > MAX_PLAUSIBLE_YOE || (maximum !== null && maximum > MAX_PLAUSIBLE_YOE)) {
      continue;
    }
    if (maximum !== null && maximum < minimum) {
      markUnclear('EXP-REVIEW-CONFLICT', line);
      continue;
    }

    const yearInSentence = yearCount.exec(matchedSentence);
    const beforeYear = yearInSentence ? matchedSentence.slice(0, yearInSentence.index) : '';
    const afterYear = yearInSentence
      ? matchedSentence.slice(yearInSentence.index + yearInSentence[0].length)
      : '';

    const isApprox = Boolean(approxToken);
    const inlinePreferred = preferredWording.test(matchedSentence);
    const preferredInBeforeYear = preferredWording.test(beforeYear);
    const afterYearParts = afterYear.split(/[;,(]/);
    const primaryClauseAfterYear = afterYearParts[0] ?? '';
    const secondaryClauseAfterYear = afterYearParts.slice(1).join(',');
    const preferredQualifiesExperience =
      preferredInBeforeYear ||
      preferredWording.test(primaryClauseAfterYear) ||
      (secondaryClauseAfterYear.length > 0 && barePreferenceTag.test(secondaryClauseAfterYear));
    const hardReqOverridesSecondaryPreference =
      !preferredQualifiesExperience && hardReqMarker.test(beforeYear);

    const explicit = /\b(?:required|must have)\b/i.test(matchedSentence) || /^we require\b/i.test(clause);
    const statedMinimum = Boolean(minBound || rangeOrPlus || requiredWording.test(afterYear));
    const openEnded =
      maximum === null &&
      (rangeOrPlus === '+' || Boolean(minBound) || /\bor more\b/i.test(afterYear));

    let kind;
    let ruleId;
    let filterable;
    if (isApprox) {
      kind = 'preferred';
      ruleId = 'EXP-PREFERRED-APPROX';
      filterable = false;
    } else if (context === 'preferred') {
      kind = 'preferred';
      ruleId = 'EXP-PREFERRED-SECTION';
      filterable = false;
    } else if (inlinePreferred && !hardReqOverridesSecondaryPreference) {
      kind = 'preferred';
      ruleId = 'EXP-PREFERRED-INLINE';
      filterable = false;
    } else {
      kind = 'stated';
      ruleId = isDomainPattern
        ? 'EXP-STATED-DOMAIN'
        : maximum !== null
          ? 'EXP-STATED-RANGE'
          : 'EXP-STATED-MIN';
      filterable = explicit || statedMinimum || context === 'required';
    }

    matches.push(withMetadata({
      kind,
      minimum,
      maximum,
      openEnded,
      evidence: line.slice(0, EVIDENCE_MAX_LENGTH),
      filterable,
      ruleId,
    }));
    lastLineMatched = true;
  }

  if (unclear) {
    return withMetadata({
      kind: 'review',
      filterable: false,
      ruleId: unclearRuleId ?? 'EXP-REVIEW-UNPARSED',
      ...(unclearEvidence ? { evidence: unclearEvidence } : {}),
    });
  }

  const requirements = matches.filter(match => match.kind === 'stated');
  if (requirements.length === 1) return requirements[0];
  if (requirements.length > 1) {
    const first = requirements[0];
    const allIdentical = requirements.every(
      item =>
        item.minimum === first.minimum &&
        item.maximum === first.maximum &&
        item.openEnded === first.openEnded,
    );
    if (allIdentical) {
      return requirements.find(item => item.filterable) ?? first;
    }
    return withMetadata({
      kind: 'review',
      filterable: false,
      ruleId: 'EXP-REVIEW-CONFLICT',
      evidence: first.evidence,
    });
  }

  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    const first = matches[0];
    const allSameMin = matches.every(item => item.minimum === first.minimum);
    if (allSameMin) return first;
    return withMetadata({
      kind: 'review',
      filterable: false,
      ruleId: 'EXP-REVIEW-CONFLICT',
      evidence: first.evidence,
    });
  }

  return withMetadata({
    kind: 'unspecified',
    filterable: false,
    ruleId: 'EXP-UNSPECIFIED',
  });
}

export function assessExperience(description, limit) {
  const result = extractExperience(description);
  return {
    ...result,
    hidden:
      result.filterable &&
      typeof limit === 'number' &&
      Number.isFinite(limit) &&
      limit >= 0 &&
      result.minimum > limit,
  };
}
