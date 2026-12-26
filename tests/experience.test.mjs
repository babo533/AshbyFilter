import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPERIENCE_PARSER_VERSION,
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

test('A range filters on the lower bound', () => {
  const result = assessExperience('3–5 years of professional experience', 2);
  assert.equal(result.minimum, 3);
  assert.equal(result.maximum, 5);
  assert.equal(result.hidden, true);
  assert.equal(result.ruleId, 'EXP-STATED-RANGE');
  assert.equal(result.ruleVersion, EXPERIENCE_PARSER_VERSION);
  assert.equal(result.parserVersion, EXPERIENCE_PARSER_VERSION);
});

test('A plain number can be required under a requirements heading', () => {
  assert.equal(assessExperience('Minimum Qualifications\n- 4 years of professional experience', 2).hidden, true);
});

test('A preference heading takes precedence over the numeric threshold', () => {
  const result = assessExperience('Preferred qualifications:\n- 4+ years of experience in sales', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.ruleId, 'EXP-PREFERRED-SECTION');
  assert.equal(result.hidden, false);
});

test('A list of optional qualifications can contain a specific number of years', () => {
  const result = assessExperience('If you have the majority of these skills, you could be a strong candidate:\n- 5+ years of experience', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.ruleId, 'EXP-PREFERRED-SECTION');
  assert.equal(result.hidden, false);
});

test('An emoji and a specialization can qualify a stated minimum', () => {
  const result = extractExperience('- 🤝 You have 5+ years of full-cycle closing experience');
  assert.equal(result.minimum, 5);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-MIN');
});

test('Different numeric requirements stay visible for review', () => {
  const result = assessExperience('5+ years of relevant experience\n2+ years of management experience', 1);
  assert.equal(result.kind, 'review');
  assert.equal(result.ruleId, 'EXP-REVIEW-CONFLICT');
  assert.equal(result.hidden, false);
});

test('An alternative qualification on the following line keeps the role visible', () => {
  const result = assessExperience('5+ years of experience required\nOr a relevant graduate degree.', 2);
  assert.equal(result.kind, 'review');
  assert.equal(result.ruleId, 'EXP-REVIEW-ALTERNATIVE');
  assert.equal(result.hidden, false);
});

// --- v2.0.0 Empirical False-Review Reduction Checks (ADR-001 Section 6.2) ---

test('v2 Fix #1/#2/#4: contextual or-role list, leading verb, and comma adjectives parse as filterable', () => {
  const result = extractExperience(
    'Have 5+ years of customer-facing, technical experience as a solutions engineer, sales engineer, or equivalent role',
  );
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 5);
  assert.equal(result.maximum, null);
  assert.equal(result.openEnded, true);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-MIN');
  assert.equal(result.parserVersion, '2.0.0');
});

test('v2 Fix #1/#3: N+ years in <domain> with benign or-list parses as EXP-STATED-DOMAIN', () => {
  const result = extractExperience(
    '8+ years in a Solutions Engineering, Pre-Sales, or similar role at a high-growth SaaS company',
  );
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 8);
  assert.equal(result.openEnded, true);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-DOMAIN');
});

test('v2 Fix #1/#3 + sentence-scoped preference: follow-up "is a plus" sentence does not poison requirement', () => {
  const result = extractExperience(
    '3+ years in field marketing, event marketing, or B2B events. Experience in developer tools is a plus.',
  );
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 3);
  assert.equal(result.openEnded, true);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-DOMAIN');
});

test('v2 Fix #2/#3: Minimum N+ years building systems with benign or-list parses as EXP-STATED-DOMAIN', () => {
  const result = extractExperience('Minimum 4+ years building distributed backend systems in Go or Rust');
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 4);
  assert.equal(result.openEnded, true);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-DOMAIN');
});

test('v2 Fix #2/#4: Bold lead-in prefix, Bring verb, and B2B comma modifiers preserve full line in evidence', () => {
  const line = 'Proven Leader: Bring 6+ years of B2B, enterprise sales experience';
  const result = extractExperience(line);
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 6);
  assert.equal(result.openEnded, true);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-MIN');
  assert.equal(result.evidence, line);
});

test('v2 Fix #4: Alphanumeric/slash modifiers like 0-to-1 and B2B/SaaS parse cleanly', () => {
  const result = extractExperience('Possess 4+ years of hands-on, 0-to-1, B2B/SaaS product experience');
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 4);
  assert.equal(result.filterable, true);
});

// --- v2.0.0 False-Hide Regression Guards (ADR-001 Section 6.1) ---

test('False-hide guard: upper-cap phrasing stays visible for review', () => {
  const result = assessExperience(
    'Junior Design Engineer - You should have no more than 2 years of industry experience',
    1,
  );
  assert.equal(result.kind, 'review');
  assert.equal(result.filterable, false);
  assert.equal(result.hidden, false);
});

test('False-hide guard: benefit tenure lines are ignored and do not hide or poison valid requirements', () => {
  const benefitOnly = assessExperience('Paid month off after 4 years & every 2 years thereafter', 2);
  assert.equal(benefitOnly.kind, 'unspecified');
  assert.equal(benefitOnly.ruleId, 'EXP-UNSPECIFIED');
  assert.equal(benefitOnly.hidden, false);

  const withRealReq = assessExperience(
    'Requirements:\n- 5+ years of backend engineering experience\nBenefits:\n- Paid month off after 4 years & every 2 years thereafter',
    2,
  );
  assert.equal(withRealReq.kind, 'stated');
  assert.equal(withRealReq.minimum, 5);
  assert.equal(withRealReq.hidden, true);
});

test('False-hide guard: soft approximators like Around 3+ years classify as EXP-PREFERRED-APPROX', () => {
  const result = assessExperience('Around 3+ years of experience designing for web', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.minimum, 3);
  assert.equal(result.filterable, false);
  assert.equal(result.ruleId, 'EXP-PREFERRED-APPROX');
  assert.equal(result.hidden, false);
});

test('False-hide guard: multi-clause single-line year requirements stay visible as EXP-REVIEW-MULTI-CLAUSE', () => {
  const result = assessExperience(
    'Have 5+ years of customer-facing experience, plus 4+ years of hands-on security experience',
    2,
  );
  assert.equal(result.kind, 'review');
  assert.equal(result.filterable, false);
  assert.equal(result.ruleId, 'EXP-REVIEW-MULTI-CLAUSE');
  assert.equal(result.hidden, false);
});

test('False-hide guard: alternative equivalent experience or degree waivers remain EXP-REVIEW-ALTERNATIVE', () => {
  for (const desc of [
    '5+ years of experience or equivalent practical experience',
    '5+ years of experience or equivalent',
    '5+ years of experience or a relevant master\'s degree',
    '5 years or 3 years with MS in Computer Science',
    '5+ years of experience as an engineer or equivalent education',
  ]) {
    const result = assessExperience(desc, 2);
    assert.equal(result.kind, 'review', `Expected review for: ${desc}`);
    assert.equal(result.ruleId, 'EXP-REVIEW-ALTERNATIVE', `Expected alternative ruleId for: ${desc}`);
    assert.equal(result.hidden, false, `Expected hidden=false for: ${desc}`);
  }
});

test('False-hide guard: same-sentence preference with abbreviation (Sr.) still stays preferred', () => {
  const result = assessExperience('5+ years of experience as a Sr. Engineer is preferred.', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.ruleId, 'EXP-PREFERRED-INLINE');
  assert.equal(result.hidden, false);
});

test('False-hide guard: bare Pattern B without lower-bound marker is not filterable in neutral section', () => {
  const result = assessExperience('3 years in SaaS', 2);
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 3);
  assert.equal(result.filterable, false);
  assert.equal(result.hidden, false);
});

test('Repeated identical stated minimums resolve cleanly instead of conflicting', () => {
  const result = assessExperience(
    'Summary: 5+ years of software engineering experience\nRequirements:\n- 5+ years of software engineering experience',
    2,
  );
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 5);
  assert.equal(result.filterable, true);
  assert.equal(result.hidden, true);
});

test('Plausible human YOE cap (>30) ignores company/combined tenure noise', () => {
  const result = extractExperience('Our leadership team has 50+ years of combined experience.');
  assert.equal(result.kind, 'unspecified');
  assert.equal(result.ruleId, 'EXP-UNSPECIFIED');
  assert.equal(result.filterable, false);
});

test('Parser handles null/undefined/XSS/pathological 100k-char inputs without ReDoS (<50ms)', () => {
  assert.equal(extractExperience(null).kind, 'unspecified');
  assert.equal(extractExperience(undefined).kind, 'unspecified');

  const start = performance.now();
  const pathological =
    `<script>alert(1)</script>\n` +
    'a'.repeat(100_000) +
    '\n5+ years ' +
    'word '.repeat(20_000) +
    'experience\n' +
    'as a ' +
    'role, '.repeat(5_000) +
    'equivalent';
  const result = extractExperience(pathological);
  const elapsedMs = performance.now() - start;

  assert.ok(elapsedMs < 50, `Expected <50ms, got ${elapsedMs.toFixed(2)}ms`);
  assert.equal(result.parserVersion, '2.0.0');
});

test('Empirical labeled Ashby-style corpus achieves >=90% explicit-minimum accuracy and <2% false-hide rate', () => {
  const labeledCorpus = [
    // Explicit minimums (should parse exact minimum & filterable=true)
    { text: 'Requirements:\n- 5+ years of software engineering experience', expectMin: 5, filterable: true },
    { text: 'Have 5+ years of customer-facing, technical experience as a solutions engineer, sales engineer, or equivalent role', expectMin: 5, filterable: true },
    { text: '8+ years in a Solutions Engineering, Pre-Sales, or similar role at a high-growth SaaS company', expectMin: 8, filterable: true },
    { text: '3+ years in field marketing, event marketing, or B2B events. Experience in developer tools is a plus.', expectMin: 3, filterable: true },
    { text: 'Minimum 4+ years building distributed backend systems in Go or Rust', expectMin: 4, filterable: true },
    { text: 'Proven Leader: Bring 6+ years of B2B, enterprise sales experience', expectMin: 6, filterable: true },
    { text: 'At least 4 years of professional experience required', expectMin: 4, filterable: true },
    { text: '3–5 years of professional experience', expectMin: 3, filterable: true },
    { text: '- 🤝 You have 5+ years of full-cycle closing experience', expectMin: 5, filterable: true },
    { text: 'Minimum Qualifications\n- 4 years of professional experience', expectMin: 4, filterable: true },
    { text: '2-4 years of product management experience in fintech or developer tools', expectMin: 2, filterable: true },
    { text: 'Possess 7+ years leading engineering teams', expectMin: 7, filterable: true },
    // Non-hiding / conservative cases at limit=2 (must NEVER hide at limit=2)
    { text: 'BS and 5 years or MS and 2 years', mustNotHideAt2: true },
    { text: '5 years of experience required\nEquivalent project experience accepted over 2 years', mustNotHideAt2: true },
    { text: '5+ years of experience required\nOr a relevant graduate degree.', mustNotHideAt2: true },
    { text: 'Junior Design Engineer - You should have no more than 2 years of industry experience', mustNotHideAt2: true },
    { text: 'Paid month off after 4 years & every 2 years thereafter', mustNotHideAt2: true },
    { text: 'Around 3+ years of experience designing for web', mustNotHideAt2: true },
    { text: 'Have 5+ years of customer-facing experience, plus 4+ years of hands-on security experience', mustNotHideAt2: true },
    { text: 'Preferred qualifications:\n- 4+ years of experience in sales', mustNotHideAt2: true },
    { text: '4 years of experience preferred', mustNotHideAt2: true },
    { text: 'Our company has 12 years of experience.', mustNotHideAt2: true },
  ];

  let explicitTotal = 0;
  let explicitCorrect = 0;
  let guardTotal = 0;
  let falseHides = 0;

  for (const sample of labeledCorpus) {
    const assessment = assessExperience(sample.text, 2);
    if (sample.expectMin !== undefined) {
      explicitTotal += 1;
      if (assessment.kind === 'stated' && assessment.minimum === sample.expectMin && assessment.filterable === sample.filterable) {
        explicitCorrect += 1;
      }
    }
    if (sample.mustNotHideAt2) {
      guardTotal += 1;
      if (assessment.hidden) falseHides += 1;
    }
  }

  const accuracy = explicitCorrect / explicitTotal;
  const falseHideRate = falseHides / guardTotal;
  assert.ok(accuracy >= 0.9, `Expected >=90% accuracy, got ${(accuracy * 100).toFixed(1)}%`);
  assert.ok(falseHideRate < 0.02, `Expected <2% false-hide rate, got ${(falseHideRate * 100).toFixed(1)}%`);
});

// --- REV-001 Regression Tests ---

test('REV-001 BLOCKER: preferred lines with leading minimum / at least never hide', () => {
  for (const desc of [
    'Preferred: minimum 4 years of experience',
    'Nice to have: at least 5 years of experience',
    'At least 4 years of experience preferred',
    'Minimum 3 years of experience is a plus',
    'Minimum 3 years of experience (preferred)',
  ]) {
    const result = assessExperience(desc, 2);
    assert.equal(result.kind, 'preferred', `Expected preferred for: ${desc}`);
    assert.equal(result.ruleId, 'EXP-PREFERRED-INLINE', `Expected EXP-PREFERRED-INLINE for: ${desc}`);
    assert.equal(result.filterable, false, `Expected filterable=false for: ${desc}`);
    assert.equal(result.hidden, false, `Expected hidden=false for: ${desc}`);
  }

  // Secondary bonus domain clause after hard requirement still parses as stated
  const hardReqWithSecondaryBonus = assessExperience(
    'Minimum 5+ years of backend experience; GraphQL is a plus',
    2,
  );
  assert.equal(hardReqWithSecondaryBonus.kind, 'stated');
  assert.equal(hardReqWithSecondaryBonus.minimum, 5);
  assert.equal(hardReqWithSecondaryBonus.filterable, true);
  assert.equal(hardReqWithSecondaryBonus.hidden, true);
});

test('REV-001 MAJOR: benign non-year mentions of equivalent/alternative and unrelated later Or lines do not poison valid YOE', () => {
  const cloudBullet = assessExperience(
    'Requirements:\n- 5+ years of backend engineering experience\n- Experience with AWS, GCP, or equivalent cloud platforms',
    2,
  );
  assert.equal(cloudBullet.kind, 'stated');
  assert.equal(cloudBullet.minimum, 5);
  assert.equal(cloudBullet.filterable, true);
  assert.equal(cloudBullet.hidden, true);

  const architectureBullet = assessExperience(
    'Requirements:\n- 5+ years of systems engineering experience\n- Experience evaluating alternative architectures',
    2,
  );
  assert.equal(architectureBullet.kind, 'stated');
  assert.equal(architectureBullet.minimum, 5);
  assert.equal(architectureBullet.filterable, true);
  assert.equal(architectureBullet.hidden, true);

  const unrelatedBenefitsOr = assessExperience(
    'Requirements:\n- 5+ years of backend engineering experience\nBenefits:\n- Work in our SF office\n- Or work remotely from anywhere',
    2,
  );
  assert.equal(unrelatedBenefitsOr.kind, 'stated');
  assert.equal(unrelatedBenefitsOr.minimum, 5);
  assert.equal(unrelatedBenefitsOr.filterable, true);
  assert.equal(unrelatedBenefitsOr.hidden, true);

  // Genuine waiver / equivalent education / alternative qualifications still stay in review
  for (const waiverText of [
    '5+ years of backend engineering experience\nRequirements may be waived for exceptional candidates',
    '5+ years of backend engineering experience\nEquivalent practical experience or education considered',
    '5+ years of backend engineering experience\nAlternative qualifications accepted',
    '5+ years of backend engineering experience\nSome other bullet\nAlternatively, a relevant graduate degree is accepted',
  ]) {
    const res = assessExperience(waiverText, 2);
    assert.equal(res.kind, 'review', `Expected review for: ${waiverText}`);
    assert.equal(res.ruleId, 'EXP-REVIEW-ALTERNATIVE');
    assert.equal(res.hidden, false);
  }
});

test('REV-001 MINOR: sentenceContainingYear skips >30/company-age sentence and parses follow-up plausible YOE', () => {
  const result = extractExperience(
    'Our company has 100 years of history. 5+ years of engineering experience.',
  );
  assert.equal(result.kind, 'stated');
  assert.equal(result.minimum, 5);
  assert.equal(result.openEnded, true);
  assert.equal(result.filterable, true);
  assert.equal(result.ruleId, 'EXP-STATED-MIN');
});
