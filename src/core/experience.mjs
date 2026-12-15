export const EXPERIENCE_RULE_VERSION = '2.2.0';

const WORD_NUMBERS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};

const WORD_NUM_PATTERN = Object.keys(WORD_NUMBERS).join('|');
const WORD_NUM_PAREN = new RegExp(
  `\\b(${WORD_NUM_PATTERN})\\s*\\(\\s*(\\d{1,2})\\s*\\)(\\+?)\\s*(?=(?:[-–— ]|or\\s+more\\s+)?(?:years?|yrs?)\\b)`,
  'gi',
);
const WORD_NUM_PHRASE = new RegExp(
  `\\b((?:at least|a minimum of|minimum(?: of)?|over|more than|less than|fewer than|under|up to|no more than|at most|around|approximately)\\s+)(${WORD_NUM_PATTERN})(\\+?)(?=\\s*[-–— ]?\\s*(?:years?|yrs?)\\b)`,
  'gi',
);
const WORD_NUM_OR_MORE = new RegExp(
  `\\b(${WORD_NUM_PATTERN})\\s+(or\\s+more\\s+(?:years?|yrs?)\\b)`,
  'gi',
);
const WORD_NUM_EXPERIENCE = new RegExp(
  `\\b(${WORD_NUM_PATTERN})(\\+?)\\s+(years?|yrs?)\\s+(?=(?:of\\s+)?(?:(?:[a-z0-9/+&'"-]+\\s+){0,4}experience\\b))`,
  'gi',
);

const ANY_YEAR_MENTION = new RegExp(
  `\\b(?:\\d{1,2}|${WORD_NUM_PATTERN})\\s*(?:\\(\\s*\\d{1,2}\\s*\\))?\\s*(?:\\+|[-–—]\\s*\\d{1,2}\\+?|\\s+to\\s+\\d{1,2}\\+?)?\\s*[- ]?\\s*(?:years?|yrs?)\\b`,
  'i',
);

const NUMERIC_YEAR_TOKEN = /(\+?)(\d{1,2})(?:\s*(\+)|\s*(?:[-–—]|to)\s*(\d{1,2})(\s*\+)?)?\s*[- ]?\s*(?:years?|yrs?)(?:['’]s?|['’])?/gi;

const NON_REQUIREMENT_LINE = /\b(?:our (?:company|team|founders?|organization|firm|business|first hire)|we(?:'ve| have| were)?\s+(?:been|took|built|launched|grown|served|founded|existed)|founded\s+(?:in|\d+|over|nearly|more)|years?\s+ago|sabbatical|paid month off|vesting|cliff|401\s*\(?k\)?|parental leave|every\s+\d{1,2}\s+years?|after\s+\d{1,2}\s+years?|over the (?:past|last|next)\s+\d{1,2}\s+years?|in the (?:past|last|next)\s+\d{1,2}\s+years?|within\s+(?:the\s+next\s+)?\d{1,2}\s+years?|days?\s+(?:a|per)\s+week|hours?\s+(?:a|per)\s+week|fiscal year|years?\s+(?:from now|to go|remaining)|exercise window|from a \w+-year university)\b/i;

const IGNORE_SECTION = /^(?:about (?!the role\b|this role\b|the job\b|you\b|the position\b|the opportunity\b|the candidate\b|the team\b|(?:the\s+)?[a-z0-9 &'’.-]{1,32}\s+team\b)[a-z0-9][a-z0-9 &'’.-]{1,48}|who we are|who are we\??|about us|why (?:join\s+)?[a-z0-9 &'’.-]{1,48}|our (?:story|mission|values|culture|vision)|company overview|perks(?:\s*(?:&|and)\s*benefits)?|benefits(?:\s*(?:&|and)\s*perks)?|full-time employees.*?perks|compensation(?:\s+philosophy)?|total rewards|what we offer|equal opportunity(?:\s*(?:&|and)\s*accommodations)?|eeo|diversity(?:\s*(?:&|and)\s*inclusion)?|a note on ai|referral instructions|other notices|interview process|how we hire|how (?:and where )?we work)\s*:?$/i;

const OPTIONAL_INTRO = /^(?:if you (?:have|meet) (?:the )?majority|you don['’]t need to (?:meet|check|have) every|bonus(?:\s+points)?\s+if you|it['’]s a bonus if|nice[- ]to[- ]haves?\s*:?$|preferred(?:\s+qualifications|\s+skills|\s+experience)?\s*:?$|desired(?:\s+qualifications|\s+skills|\s+experience)?\s*:?$|even better(?: if you have|\.{3})?\s*:?$)/i;

const OPTIONAL_HEADING = /\b(?:preferred|nice[- ]to[- ]haves?|bonus(?:\s+points)?|good to have|extra credit|plus(?:es)?|desired|optional|even better)\b/i;

const REQUIRED_HEADING = /^(?:requirements|required(?:\s+(?:qualifications|skills|experience|background))?|minimum(?:\s+(?:qualifications|requirements))?(?:\s+for\s+(?:this\s+|the\s+)?(?:position|role|job))?|basic(?:\s+(?:qualifications|requirements))?|essential(?:\s+(?:qualifications|requirements))?|qualifications|key qualifications|core requirements|what you(?:'ll| will)? bring|what you have|what you(?:'ll| will)? need|what you(?:'ll| will) own|what we(?:'re| are) looking for|who you are|about you|your background(?:\s+looks something like this)?|your experience|must[ -]haves?|skills(?:\s*(?:&|and)\s*experience)?|skills you(?:'ll| will) need(?:\s+to bring)?|you might (?:thrive|be a good fit) in this role if(?:\s+you(?:\s+have)?)?|you(?:'ll| will) thrive(?: in this role)? if(?:\s+you(?:\s+have)?)?|you should apply if(?:\s+you(?:\s+have)?)?|how to be successful(?: in this role)?|our ideal candidate(?:\s+will have)?|ideal candidate(?:\s+will have)?|exceptional candidates have demonstrated|what are the critical competencies\??|what makes you a great fit)\s*:?$/i;

const NEUTRAL_HEADING = /^(?:about the role|about this role|about the job|about (?:the\s+)?[a-z0-9 &'.-]{1,32}\s+team|the role|your role|role overview|role mission|job summary|why this role\??|in this role,?\s*you will|as a [a-z0-9 /,&'-]{2,48} you will|what you(?:'ll| will) do|what you(?:'ll| will) accomplish|what does success look like\??|responsibilities|key responsibilities|what you(?:'ll| will) achieve|about the team|the team|overview)\s*:?$/i;

const SOFT_PREF_ONLY = /\b(?:preferred|preferably|ideally|nice to have|nice-to-have|bonus(?: points)?|desired|a plus|is a plus|helpful|optional)\b/i;

const UPPER_BOUND_PHRASE = /\b(?:less than|fewer than|under|up to|no more than|at most|maximum(?: of)?)\s+(\d{1,2})\s*[- ]?\s*(?:years?|yrs?)\b/i;

const STRONG_PREFIX = /\b(?:at least|a minimum of|minimum(?: of)?|min\.?|over|more than|requires?|requiring|must have)\b/i;

const ROLE_VERBS = '(?:building|developing|designing|shipping|managing|leading|selling|working|operating|architecting|deploying|owning|closing|supporting|implementing|writing|coding|engineering|scaling|delivering|growing|running|analyzing|recruiting|sourcing|practicing|counseling|auditing|consulting|driving|partnering|negotiating|creating|maintaining|testing|researching|producing|executing|acquiring|handling|overseeing|directing|coaching|mentoring|administering|integrating|troubleshooting|investing|trading|modeling|forecasting|planning|strategizing|fundraising|teaching|training|translating|evaluating|investigating|mitigating|securing|governing|complying|promoting|marketing|positioning|evangelizing|representing|advising|serving|exceeding)';

const DOMAIN_NOUNS = '(?:experience[sd]?|development|leadership|practice|background|track record|tenure|management|engineering|sales|pre-?sales|marketing|design|operations|finance|accounting|consulting|research|analysis|support|recruiting|investing|underwriting|architecture|security|product|compliance|legal|work|study|service|delivery|strategy|execution|teaching|training)';

const QUALIFYING_AFTER_YEARS = new RegExp(
  `^(?:\\s*\\([^)]{1,32}\\))?\\s*(?:of\\s+)?(?:(?:(?:[^.!?;\\n]|\\.(?=[a-z0-9])){0,180}?\\bexperience[sd]?\\b)|(?:(?:in|across|on|at)\\s+(?:a\\s+|an\\s+|the\\s+)?[a-z0-9"“”'’/+&-])|(?:as\\s+(?:a|an)\\s+[a-z0-9])|(?:and\\s+(?:a\\s+)?(?:proven\\s+|strong\\s+|demonstrated\\s+)?(?:track\\s+)?record\\b)|(?:(?:(?:directly|actively|hands[- ]on|independently|successfully|personally|primarily|specifically|predominantly)\\s+)?${ROLE_VERBS}\\b)|(?:(?:[a-z0-9/+&'",.-]+\\s+){0,7}${DOMAIN_NOUNS}\\b))`,
  'i',
);

const DEGREE_ALT = /\b(?:bs|b\.s\.|ba|b\.a\.|bachelor(?:'s|’s)?|ms|m\.s\.|ma|m\.a\.|master(?:'s|’s)?|phd|ph\.d\.|graduate degree|advanced degree)\b[^.\n]{0,80}\bor\b[^.\n]{0,80}\b(?:ms|m\.s\.|ma|m\.a\.|master(?:'s|’s)?|phd|ph\.d\.|bs|b\.s\.|graduate degree|advanced degree|equivalent)\b/i;

const EQUIV_EXPERIENCE = /\b(?:or\s+equivalent(?:\s+(?:practical|work|industry|project|relevant|combined|hands-on|professional|technical))?(?:\s+(?:experience|expertise))?(?!\s+(?:[a-z-]+\s+){0,3}(?:role|title|position|degree|diploma|certification|qualification|company|organization|industry|background|field)s?\b)|equivalent\s+(?:practical|work|industry|project|relevant|combined|hands-on|professional|technical)?\s*(?:experience|expertise)|with\s+exceptional\s+\w+\s+demonstrating\s+equivalent\s+expertise|\bin lieu of\b|\b(?:waiv\w*|substitut\w*)\b|\bdepending on (?:your )?(?:experience|level|background)\b)/i;

const EQUIV_NO_YEAR_LINE = /\b(?:equivalent\s+(?:[a-z-]+\s+){0,2}(?:experience|expertise|background|years?|qualifications?)|in lieu of|waiv\w*|substitut\w*)\b/i;

const DEGREE_ONLY_EQUIV = /^(?:(?:hold|have|possess|earn(?:ed)?|completed?|with)\s+)?(?:a\s+|an\s+)?(?:technical\s+background,?\s+typically\s+(?:a\s+|an\s+)?(?:engineering\s+)?)?(?:bachelor|master|undergraduate|graduate|relevant|advanced|engineering|bs\b|b\.s\.|ba\b|b\.a\.|ms\b|m\.s\.|ma\b|m\.a\.|mba\b|jd\b|j\.d\.|phd|ph\.d\.|associate|college|university|degree|diploma|professional\s+certification|certification|qualified\s+solicitor)\b/i;

const DEGREE_PAREN_AND_YEARS = /\b(?:degree|diploma|certification|qualification)\b[^.\n]{0,120}\(\s*or equivalent[^)]*\)\s*(?:and|with|\+)\s*(?:at least\s+|minimum(?:\s+of)?\s+)?\d{1,2}/i;

const DEGREE_FOREIGN_EQUIV_AND_YEARS = /\b(?:bachelor(?:'s|’s)?|master(?:'s|’s)?|bs\b|b\.s\.|ba\b|b\.a\.|ms\b|m\.s\.|phd|ph\.d\.|degree)\b[^.\n]{0,40}\bor\s+(?:foreign\s+)?(?:academic\s+|educational\s+)?equivalent\b[^.\n]{0,120}\b(?:and|with|\+)\s*(?:at least\s+|minimum(?:\s+of)?\s+)?\d{1,2}\s*\+?\s*(?:years?|yrs?)\b/i;

const MULTI_LEVEL_PREFIX = /^(?:junior|mid(?:-level)?|senior|staff|principal|lead|l[2-8]|level\s*\d)\b[^:–—-]{0,48}\s[-–—:]\s/i;

// Seniority fallback patterns (only used when NO numeric YOE is stated anywhere in the posting)
const EARLY_OR_MULTI_LEVEL_GUARD = /\b(?:intern(?:ship)?|new\s+grad|entry[- ]level|junior|jr\.?|early[- ]career|university\s+grad|apprentice|co-?op|associate)\b/i;
const MULTI_LEVEL_BODY_GUARD = /\b(?:junior\s+to\s+senior|early[- ]to[- ]senior|mid[- ]to[- ]senior|mid[- ]level\s+(?:or|to)\s+senior|all\s+levels|various\s+levels)\b/i;
const SENIORITY_ROLE_NOUNS = '(?:ic\\b|individual\\s+contributor|role|position|opportunity|engineer|scientist|researcher|designer|architect|manager|developer|lead|analyst|specialist|operator|marketer|counsel|recruiter|partner|product\\s+manager|pm\\b)';
const BODY_EXEC_ROLE = new RegExp(
  `(?:this\\s+(?:[a-z0-9/&',.-]+\\s+){0,6}(?:role|position|opportunity)\\s+is\\s+(?:for\\s+)?(?:a|an)\\s+(principal|distinguished|director|vice\\s+president|vp)\\b|(?:we(?:'re| are)\\s+)?(?:looking\\s+for|seeking|hiring)\\s+(?:a|an)\\s+(?:highly\\s+experienced,?\\s+)?(principal|distinguished)\\s+(?:[a-z0-9/&'-]+\\s+){0,3}${SENIORITY_ROLE_NOUNS}|\\bas\\s+(?:a|an)\\s+(principal|distinguished)\\s+(?:[a-z0-9/&'-]+\\s+){0,3}${SENIORITY_ROLE_NOUNS}|\\b(principal|distinguished)[- ]level\\s+${SENIORITY_ROLE_NOUNS})`,
  'i',
);
const BODY_STAFF_ROLE = new RegExp(
  `(?:this\\s+(?:[a-z0-9/&',.-]+\\s+){0,6}(?:role|position|opportunity)\\s+is\\s+(?:for\\s+)?(?:a|an)\\s+(staff)\\b|(?:we(?:'re| are)\\s+)?(?:looking\\s+for|seeking|hiring)\\s+(?:a|an)\\s+(?:highly\\s+experienced,?\\s+)?(staff)\\s+(?:[a-z0-9/&'-]+\\s+){0,3}${SENIORITY_ROLE_NOUNS}|\\bas\\s+(?:a|an)\\s+(staff)\\s+(?:[a-z0-9/&'-]+\\s+){0,3}${SENIORITY_ROLE_NOUNS}|\\b(staff)[- ]level\\s+${SENIORITY_ROLE_NOUNS})`,
  'i',
);
const BODY_SENIOR_ROLE = new RegExp(
  `(?:this\\s+(?:[a-z0-9/&',.-]+\\s+){0,6}(?:role|position|opportunity)\\s+is\\s+(?:for\\s+)?(?:a|an)\\s+(senior|sr\\.?)\\b|(?:we(?:'re| are)\\s+)?(?:looking\\s+for|seeking|hiring)\\s+(?:a|an)\\s+(?:highly\\s+experienced,?\\s+)?(senior|sr\\.?)\\s+(?:[a-z0-9/&'-]+\\s+){0,3}${SENIORITY_ROLE_NOUNS}|\\bas\\s+(?:a|an)\\s+(senior|sr\\.?)\\s+(?:[a-z0-9/&'-]+\\s+){0,3}${SENIORITY_ROLE_NOUNS}|\\b(senior)[- ]level\\s+${SENIORITY_ROLE_NOUNS})`,
  'i',
);

function normalizeLine(rawLine) {
  return rawLine
    .trim()
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^(?:[-•*▪◦●‣–—]|(?:\d{1,2}|[a-z])[.)])\s+/i, '')
    .replace(/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+\s*/u, '')
    .replace(/\s+/g, ' ');
}

function normalizeWordNumbers(line) {
  return line
    .replace(WORD_NUM_PAREN, (full, word, digits, plus) =>
      Number(digits) === WORD_NUMBERS[word.toLowerCase()] ? `${digits}${plus} ` : full,
    )
    .replace(WORD_NUM_PHRASE, (_, prefix, word, plus) => `${prefix}${WORD_NUMBERS[word.toLowerCase()]}${plus}`)
    .replace(WORD_NUM_OR_MORE, (_, word, tail) => `${WORD_NUMBERS[word.toLowerCase()]} ${tail}`)
    .replace(WORD_NUM_EXPERIENCE, (_, word, plus, unit) => `${WORD_NUMBERS[word.toLowerCase()]}${plus} ${unit} `);
}

function detectHeading(line) {
  if (!line || line.length > 140) return null;
  // Never swallow a qualification line that states numeric years as a section heading
  if (ANY_YEAR_MENTION.test(normalizeWordNumbers(line))) return null;
  if (OPTIONAL_INTRO.test(line)) return 'preferred';
  if (REQUIRED_HEADING.test(line)) return 'required';
  if (NEUTRAL_HEADING.test(line)) return 'neutral';
  if (IGNORE_SECTION.test(line)) return 'ignore';
  const endsColon = line.endsWith(':');
  const hasSentencePunct = /[.!?]/.test(line);
  const allCaps = line.length <= 65 && /^[A-Z0-9\s&/’'()-]+:?$/.test(line) && /[A-Z]{3}/.test(line);
  if ((endsColon && line.length <= 95) || (allCaps && !hasSentencePunct)) {
    if (OPTIONAL_HEADING.test(line) && !/\bideal candidate\b/i.test(line)) return 'preferred';
    if (REQUIRED_HEADING.test(line)) return 'required';
    if (NEUTRAL_HEADING.test(line)) return 'neutral';
    if (IGNORE_SECTION.test(line)) return 'ignore';
    return 'neutral';
  }
  return null;
}

function isPreferredClause(sentence, matchStart, matchEnd) {
  const before = sentence.slice(0, matchStart);
  const after = sentence.slice(matchEnd);

  // If the match sits inside a parenthetical with a soft preference word (e.g. "(5+ years preferred)" or "(preferably 7-10 years)")
  const lastOpenParen = before.lastIndexOf('(');
  const lastCloseParen = before.lastIndexOf(')');
  if (lastOpenParen > lastCloseParen) {
    const closeAfter = after.indexOf(')');
    if (closeAfter !== -1) {
      const parenChunk = sentence.slice(lastOpenParen, matchEnd + closeAfter + 1);
      if (SOFT_PREF_ONLY.test(parenChunk)) return true;
    }
  }

  const beforeNoParens = before.replace(/\([^)]*\)/g, ' ');
  const afterStripped = after.replace(/\([^)]*\)/g, ' ');
  const afterSameClause = afterStripped.split(/[,;]/)[0];
  const beforeClauses = beforeNoParens.split(/;/);
  const immediateBefore = beforeClauses[beforeClauses.length - 1];

  if (SOFT_PREF_ONLY.test(immediateBefore)) return true;
  if (SOFT_PREF_ONLY.test(afterSameClause)) return true;
  return false;
}

function splitSentences(line) {
  return line.split(/(?<=[a-z0-9)"”])\s*[.!?]+\s+(?=[A-Z0-9"“])/).map(s => s.trim()).filter(Boolean);
}

function parseSentence(sentence, context, rawLine) {
  const norm = normalizeWordNumbers(sentence);
  if (!ANY_YEAR_MENTION.test(norm)) return { kind: 'none' };
  if (NON_REQUIREMENT_LINE.test(norm)) return { kind: 'ignored' };

  const degreeWithMandatoryYears = DEGREE_PAREN_AND_YEARS.test(norm) || DEGREE_FOREIGN_EQUIV_AND_YEARS.test(norm);
  if (DEGREE_ALT.test(norm) && /\d{1,2}/.test(norm) && !degreeWithMandatoryYears) {
    return { kind: 'ambiguous', reason: 'Alternative qualifications', evidence: rawLine };
  }
  if (EQUIV_EXPERIENCE.test(norm) && !degreeWithMandatoryYears) {
    return { kind: 'ambiguous', reason: 'Alternative qualifications', evidence: rawLine };
  }

  const upperMatch = UPPER_BOUND_PHRASE.exec(norm);
  if (upperMatch) {
    const afterUpper = norm.slice(upperMatch.index + upperMatch[0].length);
    if (QUALIFYING_AFTER_YEARS.test(afterUpper) || /\bexperience\b/i.test(norm)) {
      const cap = Number(upperMatch[1]);
      return {
        kind: 'match',
        match: {
          kind: 'stated',
          minimum: 0,
          maximum: cap,
          openEnded: false,
          upperBoundOnly: true,
          filterable: false,
          evidence: rawLine.slice(0, 320),
        },
      };
    }
  }

  NUMERIC_YEAR_TOKEN.lastIndex = 0;
  const tokens = [];
  let m;
  while ((m = NUMERIC_YEAR_TOKEN.exec(norm)) !== null) {
    tokens.push({
      raw: m[0],
      index: m.index,
      end: m.index + m[0].length,
      min: Number(m[2]),
      plus1: Boolean(m[1] || m[3]),
      max: m[4] !== undefined ? Number(m[4]) : null,
      plus2: Boolean(m[5]),
    });
  }
  if (!tokens.length) return { kind: 'none' };

  for (const t of tokens) {
    if (t.max !== null && t.max < t.min) {
      return { kind: 'ambiguous', reason: 'Unclear year range', evidence: rawLine };
    }
  }

  if (tokens.length >= 2) {
    for (let i = 0; i < tokens.length - 1; i++) {
      const between = norm.slice(tokens[i].end, tokens[i + 1].index);
      if (/\bor\b/i.test(between) && !/\band\/or\b/i.test(between)) {
        const hasConjunctiveBridge =
          /\b(?:including|with at least|with a minimum|of which)\b/i.test(between) ||
          (/(?:,|;|\b)\s*(?:with|and|plus)(?:\s+(?:at\s+least|a\s+minimum(?:\s+of)?|minimum(?:\s+of)?))?\s*$/i.test(between) &&
            !/\bor\b[^,;]{0,60}\b(?:bachelor|master|phd|ph\.d\.|bs\b|b\.s\.|ms\b|m\.s\.|ba\b|b\.a\.|ma\b|m\.a\.|degree|diploma|equivalent)\b/i.test(between));
        if (!hasConjunctiveBridge) {
          return { kind: 'ambiguous', reason: 'Alternative qualifications', evidence: rawLine };
        }
      }
    }
  }

  const sentenceMatches = [];
  for (const t of tokens) {
    const before = norm.slice(0, t.index);
    const after = norm.slice(t.end);

    if (/\b(?:after|every|within|past|last|next|ago|from now|remaining)\s*$/i.test(before)) continue;
    if (/^\s*(?:ago|from now|remaining|later|thereafter|vesting|cliff|warranty|contract|horizon|roadmap|commitment)\b/i.test(after)) continue;

    // Parenthetical years with preference/quantifier inside parens at end of qualification bullet:
    // e.g. "Owned the full books of a Polish entity under the Accounting Act (preferably 7-10 years)"
    const parenWrapped =
      /\(\s*(?:at least|minimum(?: of)?|around|typically|approximately|preferably|ideally)?\s*$/i.test(before) &&
      /^\s*\)/.test(after) &&
      !/\b(?:company|founded|launched|ago|vesting|leave|sabbatical)\b/i.test(norm);

    const trailingQualification =
      /\bfor\s+(?:at least\s+|over\s+|more than\s+)?$/i.test(before) &&
      /^(?:you(?:'ve|'re| have)?|have|bring|possess|with)\b/i.test(norm) &&
      /\b(?:managed|built|led|developed|designed|sold|worked|owned|operated|supported|delivered|shipped|closing|role)\b/i.test(before);

    const matchesAfter = QUALIFYING_AFTER_YEARS.test(after);
    const matchesParenOrBefore =
      parenWrapped ||
      trailingQualification ||
      /\b(?:experience|experienced|track record|background|tenure)\b/i.test(before) ||
      (/\brole\b/i.test(before) && /^(?:have|bring|you\b)/i.test(norm)) ||
      /^\s*(?:of\s+)?(?:experience\b|yrs?\b)/i.test(after) ||
      (/\b(?:at least|a minimum of|minimum(?: of)?|min\.?)\s*$/i.test(before) && /\bexperience\b/i.test(norm)) ||
      (context === 'required' && /^\s*(?:of\s+)?(?:[a-z0-9/+&'"-]+\s+){0,4}experience\b/i.test(after));

    if (!matchesAfter && !matchesParenOrBefore) {
      if (/^\s*or\s+more\b/i.test(after) && /\b(?:experience|in\s+|as\s+|building|selling|working|managing|leading)\b/i.test(norm)) {
        // valid
      } else {
        continue;
      }
    }

    const preferred = context === 'preferred' || isPreferredClause(norm, t.index, t.end);
    const openEnded = t.plus1 || t.plus2 || STRONG_PREFIX.test(before.slice(-30)) || /^\s*or\s+more\b/i.test(after);
    const explicitRequired = /\b(?:required|must have)\b/i.test(norm) || /^we require\b/i.test(norm);
    const statedMinimum = openEnded || t.max !== null || /\b(?:or more|at least|minimum)\b/i.test(after);

    const evidenceText = (rawLine.length > 320 ? sentence : rawLine).slice(0, 320);
    sentenceMatches.push({
      kind: preferred ? 'preferred' : 'stated',
      minimum: t.min,
      maximum: t.max,
      openEnded,
      upperBoundOnly: false,
      filterable: !preferred && (explicitRequired || statedMinimum || context === 'required'),
      evidence: evidenceText,
    });
  }

  if (sentenceMatches.length) {
    const stated = sentenceMatches.filter(item => item.kind === 'stated');
    const pool = stated.length ? stated : sentenceMatches;
    let best = pool[0];
    for (const item of pool) {
      if (item.minimum > best.minimum || (item.minimum === best.minimum && item.filterable && !best.filterable)) {
        best = item;
      }
    }
    return { kind: 'match', match: best };
  }

  if (/\bexperience\b/i.test(norm)) {
    return { kind: 'unclear', evidence: rawLine.slice(0, 320) };
  }
  return { kind: 'none' };
}

function detectSeniorityFallback(title, activeLines) {
  const cleanTitle = String(title ?? '').trim().replace(/\s+/g, ' ');
  if (cleanTitle && EARLY_OR_MULTI_LEVEL_GUARD.test(cleanTitle)) return null;

  for (const line of activeLines) {
    if (MULTI_LEVEL_BODY_GUARD.test(line)) return null;
  }

  // 1. Explicit seniority in job title (use lowest qualifying tier for dual titles like "Senior / Staff")
  if (cleanTitle) {
    const titleNoBoard = cleanTitle.replace(/\bboard\s+of\s+directors\b/gi, '').replace(/\bchief\s+of\s+staff\b/gi, '');
    const titleHasSenior = /\b(?:senior|sr\.?)\b/i.test(titleNoBoard) && !/\b(?:senior\s+year|rising\s+senior)\b/i.test(titleNoBoard);
    const titleHasStaff = /\b(?:staff|head\s+of)\b/i.test(titleNoBoard);
    const titleExecMatch = titleNoBoard.match(/\b(principal|distinguished|fellow|director|vice\s+president|svp|evp|vp)\b/i);

    if (titleHasSenior) {
      return {
        label: titleHasStaff ? 'Senior / Staff' : 'Senior',
        minimum: 5,
        evidence: `Role title: ${cleanTitle}`.slice(0, 320),
      };
    }
    if (titleHasStaff) {
      const label = /\bhead\s+of\b/i.test(titleNoBoard) ? 'Head of' : 'Staff';
      return {
        label,
        minimum: 7,
        evidence: `Role title: ${cleanTitle}`.slice(0, 320),
      };
    }
    if (titleExecMatch) {
      const raw = titleExecMatch[1].toLowerCase();
      const label =
        raw === 'vp' || raw === 'svp' || raw === 'evp' || raw === 'vice president'
          ? 'VP'
          : raw === 'director'
            ? 'Director'
            : raw.charAt(0).toUpperCase() + raw.slice(1);
      return {
        label,
        minimum: 8,
        evidence: `Role title: ${cleanTitle}`.slice(0, 320),
      };
    }
  }

  // 2. Role-defining seniority stated directly in the job description (outside About Company / Benefits / EEO)
  let best = null;
  for (const line of activeLines) {
    if (EARLY_OR_MULTI_LEVEL_GUARD.test(line)) continue;
    for (const sentence of splitSentences(line)) {
      if (EARLY_OR_MULTI_LEVEL_GUARD.test(sentence)) continue;
      if (BODY_SENIOR_ROLE.test(sentence)) {
        return {
          label: 'Senior',
          minimum: 5,
          evidence: sentence.slice(0, 320),
        };
      }
      if (!best && BODY_STAFF_ROLE.test(sentence)) {
        best = {
          label: 'Staff',
          minimum: 7,
          evidence: sentence.slice(0, 320),
        };
      } else if (!best && BODY_EXEC_ROLE.test(sentence)) {
        const m = BODY_EXEC_ROLE.exec(sentence);
        const token = (m?.[1] || m?.[2] || m?.[3] || m?.[4] || 'Principal').toLowerCase();
        const label =
          token === 'vp' || token === 'vice president'
            ? 'VP'
            : token === 'director'
              ? 'Director'
              : token.charAt(0).toUpperCase() + token.slice(1);
        best = {
          label,
          minimum: 8,
          evidence: sentence.slice(0, 320),
        };
      }
    }
  }
  return best;
}

export function extractExperience(description, options = {}) {
  let context = 'neutral';
  const matches = [];
  const reviewEvidence = [];
  const activeLines = [];
  let alternativeReason = null;
  let hasMultiLevelLine = false;
  let lastLineHadMatch = false;

  const rawLines = String(description ?? '').split(/\r?\n/);
  for (const raw of rawLines) {
    const line = normalizeLine(raw);
    if (!line) continue;

    const heading = detectHeading(line);
    if (heading) {
      context = heading;
      lastLineHadMatch = false;
      continue;
    }

    if (context === 'ignore') {
      lastLineHadMatch = false;
      continue;
    }

    activeLines.push(line);

    if (
      lastLineHadMatch &&
      /^(?:or|alternatively)\b/i.test(line) &&
      /\b(?:degree|phd|master|bachelor|equivalent|experience|years?|qualification|accomplishment|track record)\b/i.test(line)
    ) {
      alternativeReason ??= 'Alternative qualifications';
      reviewEvidence.push(line.slice(0, 320));
      lastLineHadMatch = false;
      continue;
    }

    const normLine = normalizeWordNumbers(line);
    if (!ANY_YEAR_MENTION.test(normLine)) {
      if (
        matches.length > 0 &&
        /\b(?:experience|requirements?|qualifications?)\b/i.test(line) &&
        EQUIV_NO_YEAR_LINE.test(line) &&
        !DEGREE_PAREN_AND_YEARS.test(line) &&
        !DEGREE_FOREIGN_EQUIV_AND_YEARS.test(line) &&
        !DEGREE_ONLY_EQUIV.test(line)
      ) {
        alternativeReason ??= 'Alternative qualifications';
        reviewEvidence.push(line.slice(0, 320));
      }
      lastLineHadMatch = false;
      continue;
    }

    if (MULTI_LEVEL_PREFIX.test(line)) {
      hasMultiLevelLine = true;
    }

    const sentences = splitSentences(line);
    let lineParsed = false;
    for (const sentence of sentences) {
      const outcome = parseSentence(sentence, context, line);
      if (outcome.kind === 'match') {
        matches.push(outcome.match);
        lineParsed = true;
        break;
      }
      if (outcome.kind === 'ambiguous') {
        alternativeReason ??= outcome.reason;
        reviewEvidence.push(outcome.evidence.slice(0, 320));
        lineParsed = true;
        break;
      }
      if (outcome.kind === 'unclear') {
        reviewEvidence.push(outcome.evidence);
      }
    }
    lastLineHadMatch = lineParsed;
  }

  const dedupe = arr => [...new Set(arr)].slice(0, 3);

  if (alternativeReason) {
    const allEvidence = dedupe([...reviewEvidence, ...matches.map(m => m.evidence)]);
    return {
      ruleVersion: EXPERIENCE_RULE_VERSION,
      kind: 'review',
      minimum: null,
      maximum: null,
      openEnded: false,
      upperBoundOnly: false,
      filterable: false,
      evidence: allEvidence[0] ?? null,
      evidenceList: allEvidence,
      reviewReason: alternativeReason,
    };
  }

  const stated = matches.filter(m => m.kind === 'stated');
  const preferred = matches.filter(m => m.kind === 'preferred');

  if (stated.length > 0) {
    const hasUpper = stated.some(m => m.upperBoundOnly);
    const hasPositiveMin = stated.some(m => !m.upperBoundOnly && m.minimum > 0);
    if ((hasUpper && hasPositiveMin) || (hasMultiLevelLine && stated.length > 1)) {
      const allEvidence = dedupe(stated.map(m => m.evidence));
      return {
        ruleVersion: EXPERIENCE_RULE_VERSION,
        kind: 'review',
        minimum: null,
        maximum: null,
        openEnded: false,
        upperBoundOnly: false,
        filterable: false,
        evidence: allEvidence[0] ?? null,
        evidenceList: allEvidence,
        reviewReason: 'Multiple role levels',
      };
    }

    let primary = stated[0];
    for (const m of stated) {
      if (m.minimum > primary.minimum || (m.minimum === primary.minimum && m.filterable && !primary.filterable)) {
        primary = m;
      }
    }
    const evidenceList = dedupe([primary.evidence, ...stated.map(m => m.evidence)]);
    return {
      ruleVersion: EXPERIENCE_RULE_VERSION,
      kind: 'stated',
      minimum: primary.minimum,
      maximum: primary.maximum,
      openEnded: primary.openEnded,
      upperBoundOnly: primary.upperBoundOnly,
      filterable: primary.filterable,
      evidence: primary.evidence,
      evidenceList,
      reviewReason: null,
    };
  }

  if (preferred.length > 0) {
    let primary = preferred[0];
    for (const m of preferred) {
      if (m.minimum > primary.minimum) primary = m;
    }
    const evidenceList = dedupe([primary.evidence, ...preferred.map(m => m.evidence)]);
    return {
      ruleVersion: EXPERIENCE_RULE_VERSION,
      kind: 'preferred',
      minimum: primary.minimum,
      maximum: primary.maximum,
      openEnded: primary.openEnded,
      upperBoundOnly: primary.upperBoundOnly,
      filterable: false,
      evidence: primary.evidence,
      evidenceList,
      reviewReason: null,
    };
  }

  if (reviewEvidence.length > 0) {
    const evidenceList = dedupe(reviewEvidence);
    return {
      ruleVersion: EXPERIENCE_RULE_VERSION,
      kind: 'review',
      minimum: null,
      maximum: null,
      openEnded: false,
      upperBoundOnly: false,
      filterable: false,
      evidence: evidenceList[0] ?? null,
      evidenceList,
      reviewReason: 'Needs manual check',
    };
  }

  const seniorityHit = detectSeniorityFallback(options?.title, activeLines);
  if (seniorityHit) {
    return {
      ruleVersion: EXPERIENCE_RULE_VERSION,
      kind: 'seniority',
      seniorityLabel: seniorityHit.label,
      minimum: seniorityHit.minimum,
      maximum: null,
      openEnded: true,
      upperBoundOnly: false,
      filterable: true,
      evidence: seniorityHit.evidence,
      evidenceList: [seniorityHit.evidence],
      reviewReason: null,
    };
  }

  return {
    ruleVersion: EXPERIENCE_RULE_VERSION,
    kind: 'unspecified',
    minimum: null,
    maximum: null,
    openEnded: false,
    upperBoundOnly: false,
    filterable: false,
    evidence: null,
    evidenceList: [],
    reviewReason: null,
  };
}

export function assessExperience(description, limit, options = {}) {
  const result = extractExperience(description, options);
  return {
    ...result,
    hidden: Boolean(result.filterable && Number.isFinite(limit) && limit >= 0 && result.minimum > limit),
  };
}
