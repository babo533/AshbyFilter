import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPERIENCE_RULE_VERSION,
  assessExperience,
  extractExperience,
} from '../src/core/experience.mjs';

for (const [description, hidden] of [
  ['At least 4 years of professional experience required', true],
  ['2–4 years of experience', false],
  ['4 years of experience preferred', false],
  ['BS and 5 years or MS and 2 years', false],
  ['Our company has 12 years of experience.', false],
  ['5 years of experience required\nEquivalent project experience accepted over 2 years', false],
  ['', false],
]) {
  test(description || 'Missing requirement', () => {
    assert.equal(assessExperience(description, 2).hidden, hidden);
  });
}

test('EXPERIENCE_RULE_VERSION is exported and attached to results', () => {
  assert.equal(typeof EXPERIENCE_RULE_VERSION, 'string');
  const result = extractExperience('5+ years of experience');
  assert.equal(result.ruleVersion, EXPERIENCE_RULE_VERSION);
});

test('A range filters on the lower bound', () => {
  const result = assessExperience('3–5 years of professional experience', 2);
  assert.equal(result.minimum, 3);
  assert.equal(result.maximum, 5);
  assert.equal(result.hidden, true);
});

test('A plain number can be required under a requirements heading', () => {
  assert.equal(assessExperience('Minimum Qualifications\n- 4 years of professional experience', 2).hidden, true);
});

test('A preference heading takes precedence over the numeric threshold', () => {
  const result = assessExperience('Preferred qualifications:\n- 4+ years of experience in sales', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.hidden, false);
});

test('A list of optional qualifications can contain a specific number of years', () => {
  const result = assessExperience('If you have the majority of these skills, you could be a strong candidate:\n- 5+ years of experience', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.hidden, false);
});

test('An emoji and a specialization can qualify a stated minimum', () => {
  const result = extractExperience('- 🤝 You have 5+ years of full-cycle closing experience');
  assert.equal(result.minimum, 5);
  assert.equal(result.filterable, true);
});

test('Conjunctive required bullets take the highest minimum without summing', () => {
  const result = assessExperience('5+ years of relevant experience\n2+ years of management experience', 1);
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 5);
  assert.equal(result.filterable, true);
  assert.equal(result.hidden, true);
  assert.equal(result.evidenceList.length, 2);
});

test('Ramp-style conjunctive bullets pick max floor cleanly', () => {
  const result = assessExperience(
    'What You Need\n- Minimum 5 years of experience building software\n- Minimum 3 years of experience building in AWS',
    4,
  );
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 5);
  assert.equal(result.hidden, true);
  assert.equal(result.evidenceList.length, 2);
});

test('Multi-level sibling comparisons stay visible for review', () => {
  const result = assessExperience(
    '- Junior Design Engineer - You should have no more than 2 years of industry experience.\n- Design Engineer - You have 2+ years of continuous experience.',
    1,
  );
  assert.equal(result.kind, 'review');
  assert.equal(result.filterable, false);
  assert.equal(result.reviewReason, 'Multiple role levels');
  assert.equal(result.hidden, false);
  assert.equal(result.evidenceList.length, 2);
});

test('An alternative qualification on the following line keeps the role visible', () => {
  const result = assessExperience('5+ years of experience required\nOr a relevant graduate degree.', 2);
  assert.equal(result.kind, 'review');
  assert.equal(result.hidden, false);
  assert.ok(result.evidenceList.length >= 1);
});

test('Conjunction "or" inside skills, roles, or domains does not disable filtering', () => {
  for (const line of [
    '- 5+ years of experience in Python or Go',
    '- 3+ years in Solutions Engineering, Pre-Sales, or similar role',
    '- 4+ years of professional software engineering experience building backend or distributed systems.',
    '- 5+ years of B2B SaaS or fintech experience',
  ]) {
    const res = assessExperience(line, 2);
    assert.equal(res.kind, 'stated', line);
    assert.equal(res.filterable, true, line);
    assert.equal(res.hidden, true, line);
  }
});

test('Common real-world lead-ins, spacing, and range formats extract cleanly', () => {
  const cases = [
    ['- Have 4+ years of professional software engineering experience.', 4, null, true],
    ['- Bring 7+ years of customer‑facing technical delivery leadership.', 7, null, true],
    ['- Minimum 5 years of experience building software', 5, null, true],
    ['- Typically 6+ years of professional software engineering experience', 6, null, true],
    ['- Around 2+ years of experience designing for web, marketing, or brand.', 2, null, true],
    ['- 5–7+ years of experience selling SaaS', 5, 7, true],
    ['- 5 + years outbound B2B sales experience', 5, null, true],
    ["- 4+ years' post-qualification legal experience", 4, null, true],
    ['- 2 to 10+ years of experience in software engineering or research.', 2, 10, true],
    ['- 8+ years (post-BS/MS) of backend-focused software engineering experience', 8, null, true],
  ];
  for (const [text, min, max, openEnded] of cases) {
    const res = extractExperience(text);
    assert.equal(res.kind, 'stated', text);
    assert.equal(res.minimum, min, text);
    assert.equal(res.maximum, max, text);
    assert.equal(res.openEnded, openEnded, text);
    assert.equal(res.filterable, true, text);
  }
});

test('Activity and role phrasings without literal "experience" parse cleanly', () => {
  const cases = [
    ['- 5+ years in a quota-carrying sales role', 5],
    ['- 7+ years building applications on the Salesforce Platform.', 7],
    ['- 6+ years of full-stack development building reliable systems.', 6],
    ['- 3-6 years directly managing sales programs in SaaS', 3],
    ['- You’ve directly managed sellers for at least 3+ years.', 3],
    ['- 12+ years of creative leadership at a top agency', 12],
    ['- 3+ years on the investment team at a buyout fund', 3],
    ['- Have 5+ years across infrastructure engineering and SRE', 5],
    ['- Have had a closing and quota-carrying role 2+ years', 2],
  ];
  for (const [text, min] of cases) {
    const res = extractExperience(text);
    assert.equal(res.kind, 'stated', text);
    assert.equal(res.minimum, min, text);
    assert.equal(res.filterable, true, text);
  }
});

test('Spelled-out numbers work for requirements and ignore narrative prose', () => {
  const req = extractExperience('- Strong track record of customer success experience in B2B SaaS (at least five years)');
  assert.equal(req.kind, 'stated');
  assert.equal(req.minimum, 5);
  assert.equal(req.filterable, true);

  const story = extractExperience('Ashby was not built quickly. We took four years to launch publicly.\nOur first hire was over five years ago.');
  assert.equal(story.kind, 'unspecified');
  assert.equal(story.filterable, false);
});

test('Scoped preferred phrasing keeps domain preferences from downgrading required tenure', () => {
  const idealDomain = extractExperience('- 3+ years in field marketing, ideally at a software company');
  assert.equal(idealDomain.kind, 'stated');
  assert.equal(idealDomain.minimum, 3);
  assert.equal(idealDomain.filterable, true);

  const parenDomain = extractExperience('- 6+ years of legal experience (in-house SaaS strongly preferred)');
  assert.equal(parenDomain.kind, 'stated');
  assert.equal(parenDomain.minimum, 6);
  assert.equal(parenDomain.filterable, true);

  const sentenceTwoPref = extractExperience('- 3+ years of experience working with customers. Direct enterprise experience is preferred.');
  assert.equal(sentenceTwoPref.kind, 'stated');
  assert.equal(sentenceTwoPref.minimum, 3);
  assert.equal(sentenceTwoPref.filterable, true);

  const truePref = extractExperience('- Owned full books under the Accounting Act (preferably 7-10 years)');
  assert.equal(truePref.kind, 'preferred');
  assert.equal(truePref.minimum, 7);
  assert.equal(truePref.maximum, 10);
  assert.equal(truePref.filterable, false);
});

test('Section context handles Title-Case headings, resets cleanly, and ignores Benefits/About Company', () => {
  const withBenefitsAndNeed = extractExperience([
    'About Ramp',
    'In the last 5 years, Ramp scaled rapidly.',
    'Benefits',
    '- Paid month off after 4 years & every 2 years thereafter',
    '- 10-year exercise window for stock options',
    "What You'll Need",
    '- 5+ years of software engineering experience',
  ].join('\n'));
  assert.equal(withBenefitsAndNeed.kind, 'stated');
  assert.equal(withBenefitsAndNeed.minimum, 5);
  assert.equal(withBenefitsAndNeed.filterable, true);

  const resetAfterPreferred = extractExperience([
    'Nice to have:',
    '- 2+ years of Rust experience',
    'Requirements:',
    '- 4 years of backend engineering experience',
  ].join('\n'));
  assert.equal(resetAfterPreferred.kind, 'stated');
  assert.equal(resetAfterPreferred.minimum, 4);
  assert.equal(resetAfterPreferred.filterable, true);

  const idealCandidate = extractExperience('Our ideal candidate:\n- 5+ years of experience in B2B sales');
  assert.equal(idealCandidate.kind, 'stated');
  assert.equal(idealCandidate.minimum, 5);
  assert.equal(idealCandidate.filterable, true);
});

test('Early-career upper-bound phrasing stays visible and marks upperBoundOnly', () => {
  const res = assessExperience('- You have less than two years of engineering experience.', 1);
  assert.equal(res.kind, 'stated');
  assert.equal(res.minimum, 0);
  assert.equal(res.maximum, 2);
  assert.equal(res.upperBoundOnly, true);
  assert.equal(res.filterable, false);
  assert.equal(res.hidden, false);
});

test('Alternative qualifications and equivalent experience stay visible for review with evidence', () => {
  for (const text of [
    '- 3+ years of software engineering experience (or equivalent).',
    '- 7+ years of hands-on experience, or exceptional accomplishments demonstrating equivalent expertise.',
    '- 5+ years (Senior) or 8+ years (Staff) of software engineering experience.',
    '- BS w/ 4+ or MS with 2+ years or PhD with 0-1 year(s) of relevant experience.',
  ]) {
    const res = assessExperience(text, 2);
    assert.equal(res.kind, 'review', text);
    assert.equal(res.filterable, false, text);
    assert.equal(res.hidden, false, text);
    assert.ok(res.evidenceList.length >= 1, text);
  }
});

test('Degree-only equivalent bullets do not falsely downgrade valid numeric requirements or trigger review when years are absent', () => {
  const phdOnly = extractExperience('- Hold a PhD in ML, CS, or equivalent practical research experience');
  assert.equal(phdOnly.kind, 'unspecified');
  assert.equal(phdOnly.filterable, false);

  const degreePlusYears = assessExperience([
    'Bachelor’s degree in Computer Science, or equivalent practical experience',
    '- Have 8+ years of experience in Infrastructure Engineering',
  ].join('\n'), 2);
  assert.equal(degreePlusYears.kind, 'stated');
  assert.equal(degreePlusYears.minimum, 8);
  assert.equal(degreePlusYears.hidden, true);

  const inlineDegreeAndYears = assessExperience(
    'Bachelor’s degree in Criminal Justice (or equivalent experience) and 8+ years of investigative experience',
    2,
  );
  assert.equal(inlineDegreeAndYears.kind, 'stated');
  assert.equal(inlineDegreeAndYears.minimum, 8);
  assert.equal(inlineDegreeAndYears.hidden, true);
});

test('Equivalent job title phrasing does not prevent filtering on stated tenure', () => {
  const res = assessExperience(
    '- Have 4+ years of technical experience as a solutions engineer, sales engineer, or equivalent title',
    2,
  );
  assert.equal(res.kind, 'stated');
  assert.equal(res.minimum, 4);
  assert.equal(res.hidden, true);

  const multiWordRole = assessExperience(
    '- Have 5+ years of customer-facing, technical experience as a solutions engineer, sales engineer, GRC consultant, or equivalent customer-facing role',
    2,
  );
  assert.equal(multiWordRole.kind, 'stated');
  assert.equal(multiWordRole.minimum, 5);
  assert.equal(multiWordRole.hidden, true);
});

test('Leading plus counts and conjunctive multiple counts in one sentence take max floor', () => {
  const leadingPlus = extractExperience('- +10 years of previous experience in sales in a SaaS organisation');
  assert.equal(leadingPlus.kind, 'stated');
  assert.equal(leadingPlus.minimum, 10);
  assert.equal(leadingPlus.openEnded, true);
  assert.equal(leadingPlus.filterable, true);

  const inlineConjunctive = assessExperience(
    '- Experienced leader with 2+ years management experience and 5+ years SaaS support experience',
    3,
  );
  assert.equal(inlineConjunctive.kind, 'stated');
  assert.equal(inlineConjunctive.minimum, 5);
  assert.equal(inlineConjunctive.hidden, true);
});

test('Non-year tech "or equivalent" bullets do not poison stated year requirements', () => {
  const awsOrEquiv = assessExperience([
    '- 4+ years of professional software engineering experience building backend or distributed systems.',
    '- Experience building and running production backend services on AWS or equivalent',
  ].join('\n'), 2);
  assert.equal(awsOrEquiv.kind, 'stated');
  assert.equal(awsOrEquiv.minimum, 4);
  assert.equal(awsOrEquiv.filterable, true);
  assert.equal(awsOrEquiv.hidden, true);

  const equivAccepted = assessExperience([
    '5 years of experience required',
    'Equivalent project experience accepted',
  ].join('\n'), 2);
  assert.equal(equivAccepted.kind, 'review');
  assert.equal(equivAccepted.filterable, false);
  assert.equal(equivAccepted.hidden, false);
});

test('Curly apostrophes and team headings do not trap requirements in ignore mode', () => {
  const curlyAndTeam = assessExperience([
    'WHO ARE WE?',
    'We build enterprise AI software.',
    'About the Engine team',
    'What we’re looking for',
    '- 4+ years of experience building large-scale systems in Python',
    'What you’ll bring',
    '- 5+ years of backend engineering experience',
  ].join('\n'), 2);
  assert.equal(curlyAndTeam.kind, 'stated');
  assert.equal(curlyAndTeam.minimum, 5);
  assert.equal(curlyAndTeam.filterable, true);
  assert.equal(curlyAndTeam.hidden, true);

  const modernHeadings = assessExperience([
    'About Acme',
    'Founded 6 years ago to simplify data infrastructure.',
    'Your background looks something like this',
    '- 3+ years of experience in consulting or high-velocity startups',
  ].join('\n'), 2);
  assert.equal(modernHeadings.kind, 'stated');
  assert.equal(modernHeadings.minimum, 3);
  assert.equal(modernHeadings.hidden, true);

  const idealWillHave = assessExperience([
    'About the team',
    'Our ideal candidate will have',
    '- 8+ years of relevant experience in software engineering',
  ].join('\n'), 5);
  assert.equal(idealWillHave.kind, 'stated');
  assert.equal(idealWillHave.minimum, 8);
  assert.equal(idealWillHave.hidden, true);
});

test('Bullets ending in a colon or starting with Preferred: are parsed rather than swallowed as headings', () => {
  const colonBullet = assessExperience([
    'QUALIFICATIONS',
    '- 5+ years full-time software engineering experience with some of the following technologies:',
    '- React / TypeScript',
  ].join('\n'), 2);
  assert.equal(colonBullet.kind, 'stated');
  assert.equal(colonBullet.minimum, 5);
  assert.equal(colonBullet.filterable, true);
  assert.equal(colonBullet.hidden, true);

  const inlinePreferred = assessExperience([
    "WHAT WE'RE LOOKING FOR",
    '- Preferred: 1-2 years in seat as a BDR, SDR, AE, or sales engineer.',
  ].join('\n'), 0);
  assert.equal(inlinePreferred.kind, 'preferred');
  assert.equal(inlinePreferred.minimum, 1);
  assert.equal(inlinePreferred.maximum, 2);
  assert.equal(inlinePreferred.filterable, false);
  assert.equal(inlinePreferred.hidden, false);
});

test('Extended real-world verbs, pre-sales, and multi-adjective domain chains parse cleanly', () => {
  const cases = [
    ['- 2-5+ years exceeding quota selling SaaS solutions', 2],
    ['- 5+ years of pre-sales on complex technical platforms', 5],
    ['- 4+ years of non-internship professional full stack web software development.', 4],
    ['- 6 to 10 years of high-ownership, operationally rigorous work leading data operations.', 6],
    ["- You've spent 2+ years sourcing for technical roles at a high-growth startup.", 2],
  ];
  for (const [text, expectedMin] of cases) {
    const res = extractExperience(text);
    assert.equal(res.kind, 'stated', text);
    assert.equal(res.minimum, expectedMin, text);
    assert.equal(res.filterable, true, text);
  }
});

test('Hold-a-degree equivalent bullets and conjunctive domain-or bullets preserve clear YOE while real alternatives stay review', () => {
  const holdDegree = assessExperience([
    '- 7+ years of engineering leadership experience',
    '- Hold a BS, MS, or PhD in Computer Science or a related field, or have equivalent practical experience.',
    '- MBA or equivalent professional experience',
  ].join('\n'), 3);
  assert.equal(holdDegree.kind, 'stated');
  assert.equal(holdDegree.minimum, 7);
  assert.equal(holdDegree.hidden, true);

  const conjunctiveWith = assessExperience(
    '- 10+ years in product data, PLM, MDM, or supply chain systems, with 5+ years leading teams.',
    4,
  );
  assert.equal(conjunctiveWith.kind, 'stated');
  assert.equal(conjunctiveWith.minimum, 10);
  assert.equal(conjunctiveWith.hidden, true);

  const conjunctiveAnd = assessExperience(
    '- 1-2+ years managing an SDR or BDR team at an enterprise company, and 4+ years in tech overall.',
    2,
  );
  assert.equal(conjunctiveAnd.kind, 'stated');
  assert.equal(conjunctiveAnd.minimum, 4);
  assert.equal(conjunctiveAnd.hidden, true);

  const degreeAlternative = assessExperience(
    "- Master's degree in Power Systems with 2+ years of experience or Bachelor's Degree and 5+ years of experience.",
    1,
  );
  assert.equal(degreeAlternative.kind, 'review');
  assert.equal(degreeAlternative.hidden, false);

  const tenureAlternative = assessExperience(
    '- Journeyman Electrician with 5+ years of industry experience or 7+ years in electrical assembly.',
    2,
  );
  assert.equal(tenureAlternative.kind, 'review');
  assert.equal(tenureAlternative.hidden, false);
});

test('Long paragraph lines retain the matched year sentence in evidence instead of truncating it off', () => {
  const longIntro = 'This role collaborates closely across platform infrastructure and product teams. '.repeat(6);
  const res = extractExperience(`${longIntro}Candidates must bring 5+ years of backend engineering experience in production.`);
  assert.equal(res.kind, 'stated');
  assert.equal(res.minimum, 5);
  assert.match(res.evidence, /5\+ years/i);
});

test('PERM parenthesized word-numbers and foreign academic equivalent clauses parse as required years', () => {
  const snowflakePerm = assessExperience(
    [
      'Minimum Requirements for Position:',
      "- Bachelor's degree or foreign academic equivalent in Computer Science, or related field and five (5) years of experience in the job offered or related occupation.",
    ].join('\n'),
    3,
  );
  assert.equal(snowflakePerm.kind, 'stated');
  assert.equal(snowflakePerm.minimum, 5);
  assert.equal(snowflakePerm.filterable, true);
  assert.equal(snowflakePerm.hidden, true);

  const principalPerm = assessExperience(
    'Minimum Qualifications:\n- Master\'s degree or foreign equivalent and ten (10) years of security engineering experience.',
    5,
  );
  assert.equal(principalPerm.kind, 'stated');
  assert.equal(principalPerm.minimum, 10);
  assert.equal(principalPerm.hidden, true);

  const standaloneWord = assessExperience(
    'Requirements:\n- Four years of production backend engineering experience.',
    2,
  );
  assert.equal(standaloneWord.kind, 'stated');
  assert.equal(standaloneWord.minimum, 4);
  assert.equal(standaloneWord.hidden, true);
});

test('Seniority fallback catches Senior IC / Staff / Principal roles with no numeric YOE while protecting early-career & collaboration prose', () => {
  // OpenAI Product Operations Manager ("senior IC" in body, no numbers)
  const openaiSeniorIc = assessExperience(
    [
      'About the Role',
      'This Product Operations Manager role is for a senior IC.',
      'Our ideal candidate has deep experience in Product Operations.',
    ].join('\n'),
    3,
    { title: 'Product Operations Manager' },
  );
  assert.equal(openaiSeniorIc.kind, 'seniority');
  assert.equal(openaiSeniorIc.seniorityLabel, 'Senior');
  assert.equal(openaiSeniorIc.minimum, 5);
  assert.equal(openaiSeniorIc.filterable, true);
  assert.equal(openaiSeniorIc.hidden, true);
  assert.equal(openaiSeniorIc.evidence, 'This Product Operations Manager role is for a senior IC.');

  // Visible when cap >= 5
  assert.equal(
    assessExperience('This Product Operations Manager role is for a senior IC.', 5, { title: 'Product Operations Manager' }).hidden,
    false,
  );

  // Title-only Principal role hidden at 5-yr cap
  const principalTitle = assessExperience(
    'Build core infrastructure security systems across our cloud fleet.',
    5,
    { title: 'Principal Security Engineer' },
  );
  assert.equal(principalTitle.kind, 'seniority');
  assert.equal(principalTitle.seniorityLabel, 'Principal');
  assert.equal(principalTitle.minimum, 8);
  assert.equal(principalTitle.hidden, true);

  // Dual title "Senior / Staff" uses lower bound (5)
  const dualTitle = extractExperience('Build collaborative software with TypeScript.', {
    title: 'Senior / Staff Fullstack Engineer',
  });
  assert.equal(dualTitle.kind, 'seniority');
  assert.equal(dualTitle.minimum, 5);

  // Safety guards: collaboration with senior people, interns, Chief of Staff, multi-level must NOT trigger
  const collabProse = extractExperience(
    'You will partner closely with senior engineers and report directly to a Senior Director of Engineering.',
    { title: 'Software Engineer' },
  );
  assert.equal(collabProse.kind, 'unspecified');
  assert.equal(collabProse.filterable, false);

  const internGuard = extractExperience('Ideal for a rising senior studying Computer Science.', {
    title: 'Software Engineer Intern',
  });
  assert.equal(internGuard.kind, 'unspecified');

  const chiefOfStaff = extractExperience('Partner with the CEO on strategic initiatives.', {
    title: 'Chief of Staff',
  });
  assert.equal(chiefOfStaff.kind, 'unspecified');

  const multiLevel = extractExperience('We are hiring from junior to senior engineers across the stack.', {
    title: 'Software Engineer',
  });
  assert.equal(multiLevel.kind, 'unspecified');
});



