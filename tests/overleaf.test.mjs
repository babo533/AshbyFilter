import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OVERLEAF_VERSION,
  buildApplyPrepBrief,
  escapeLatex,
  extractVerifiedEntities,
  extractVerifiedNumbers,
  formatApplyPrepMarkdown,
  formatVerbatimLatex,
  hasSafeLatexSyntax,
  parseTexBullets,
  patchTexBullets,
  tailorBulletsForJob,
  unescapeLatexToPlain,
  verifyGroundedBullet,
} from '../src/core/overleaf.mjs';
import { scoreJobForProfile } from '../src/core/matcher.mjs';
import { sanitizeProfileForStorage } from '../src/core/profile.mjs';

function makeSyntheticTrack() {
  return {
    id: 'swe',
    label: 'SWE',
    targetRoleFamilies: ['engineering', 'data_ml'],
    approvedSkills: ['TypeScript', 'Python', 'React', 'Node.js', 'PostgreSQL', 'FastAPI', 'Docker'],
    projectTags: ['LLMs', 'AI Agents', 'RAG'],
    domainKeywords: ['saas', 'developer tools', 'analytics'],
    workHistory: [],
    projects: [
      { id: 'p1', name: 'AgentEval', techStack: ['Python', 'FastAPI', 'LLMs', 'AI Agents'], dates: '2025' },
    ],
    bulletBank: [
      {
        id: 'swe-exp-01',
        trackId: 'swe',
        section: 'experience',
        organization: 'Demo Cloud Co',
        roleOrProject: 'Software Engineer',
        dates: 'Aug 2025 – Dec 2025',
        rawText: 'Built Slack delivery pipeline reaching 10,000+ employees across 10 clients using TypeScript and PostgreSQL.',
        latexSource: null,
        latexMacro: '\\item',
        verifiedNumbers: ['10,000+', '10'],
        verifiedEntities: ['Slack', 'TypeScript', 'PostgreSQL'],
        skills: ['TypeScript', 'PostgreSQL'],
      },
      {
        id: 'swe-exp-02',
        trackId: 'swe',
        section: 'experience',
        organization: 'Demo Cloud Co',
        roleOrProject: 'Software Engineer',
        dates: 'Aug 2025 – Dec 2025',
        rawText: 'Reduced API p95 latency by 40% across 3–5 microservices with Node.js & Redis caching.',
        latexSource: null,
        latexMacro: '\\resumeItem',
        verifiedNumbers: ['40%', '3–5'],
        verifiedEntities: ['API', 'Node.js', 'Redis'],
        skills: ['Node.js', 'Redis'],
      },
      {
        id: 'swe-proj-01',
        trackId: 'swe',
        section: 'projects',
        organization: 'AgentEval',
        roleOrProject: 'AgentEval',
        dates: '2025',
        rawText: 'Engineered Python FastAPI benchmark for LLMs & AI Agents achieving 80% evaluation coverage across 120 test cases.',
        latexSource: null,
        latexMacro: '\\item',
        verifiedNumbers: ['80%', '120'],
        verifiedEntities: ['Python', 'FastAPI', 'LLMs', 'AI Agents'],
        skills: ['Python', 'FastAPI', 'LLMs', 'AI Agents'],
      },
    ],
  };
}

function makeSyntheticJob(overrides = {}) {
  return {
    schemaVersion: 1,
    id: '7458d4e9-da2e-47bd-98cb-adfda43d42b2',
    provider: 'ashby',
    board: 'demo-startup',
    title: 'New Grad Software Engineer',
    location: 'San Francisco, CA',
    secondaryLocations: [],
    isRemote: false,
    workplaceType: 'Hybrid',
    department: 'Engineering',
    team: 'Platform',
    employmentType: 'FullTime',
    publishedAt: '2026-01-10T00:00:00Z',
    jobUrl: 'https://jobs.ashbyhq.com/demo-startup/7458d4e9-da2e-47bd-98cb-adfda43d42b2',
    applyUrl: 'https://jobs.ashbyhq.com/demo-startup/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application',
    description: '0-2 years of experience with TypeScript, Python, FastAPI, PostgreSQL, LLMs, AI Agents, and Rust.',
    ...overrides,
  };
}

// --- LaTeX Escaping & Syntax Safety Tests ---

test('escapeLatex and unescapeLatexToPlain handle all LaTeX specials and typographic dashes cleanly', () => {
  const raw = 'Improved C# & Python_v2 throughput by 80% ($50k saved) across 3–5 teams {core} ~10^2 \\ops';
  const escaped = escapeLatex(raw);
  assert.ok(escaped.includes('C\\#'));
  assert.ok(escaped.includes('\\&'));
  assert.ok(escaped.includes('Python\\_v2'));
  assert.ok(escaped.includes('80\\%'));
  assert.ok(escaped.includes('\\$50k'));
  assert.ok(escaped.includes('3--5'));
  assert.ok(escaped.includes('\\{core\\}'));
  assert.ok(escaped.includes('\\textasciitilde{}'));
  assert.ok(escaped.includes('\\textasciicircum{}'));
  assert.ok(escaped.includes('\\textbackslash{}ops'));

  assert.equal(hasSafeLatexSyntax(`\\item ${escaped}`).safe, true);
  assert.equal(unescapeLatexToPlain(`\\item ${escaped}`), raw);
});

test('hasSafeLatexSyntax blocks unescaped specials, unbalanced braces, and dangerous TeX commands', () => {
  for (const unsafe of [
    '\\item Measured 80% rate & 100% uptime',
    '\\item Saved $500 using foo_bar #1',
    '\\item \\textbf{Unclosed bold text',
    '\\item Extra closing brace}',
    '\\item \\write18{rm -rf /}',
    '\\item \\immediate\\write18{id}',
    '\\item \\input{/etc/passwd}',
    '\\item \\include{secrets}',
    '\\item \\openin0=/etc/hosts',
    '\\item \\catcode`\\@=11',
    '\\item \\def\\foo{bar}',
  ]) {
    const check = hasSafeLatexSyntax(unsafe);
    assert.equal(check.safe, false, `Expected unsafe syntax for: ${unsafe}`);
    assert.ok(check.reasons.includes('unsafe_latex_syntax'));
  }
});

// --- Adversarial Zero-Fabrication Grounding Tests (ADR-003 Section 9.3) ---

test('verifyGroundedBullet rejects fabricated numbers, altered metrics, invented skills/employers, and unsafe LaTeX', () => {
  const sourceBullet = {
    id: 'swe-exp-01',
    rawText: 'Built Slack delivery reaching 10,000+ employees across 10 clients.',
    latexMacro: '\\item',
    verifiedNumbers: ['10,000+', '10'],
    verifiedEntities: ['Slack'],
    skills: [],
  };

  // Valid grounded emphasis passes
  const valid = verifyGroundedBullet(
    sourceBullet,
    '\\item Built \\textbf{Slack} delivery reaching 10,000+ employees across 10 clients.',
  );
  assert.equal(valid.verified, true);
  assert.deepEqual(valid.reasons, []);

  // Altered metric 10,000+ -> 50,000+ REJECTED
  const alteredNum = verifyGroundedBullet(
    sourceBullet,
    '\\item Built Slack delivery reaching 50,000+ employees across 10 clients.',
  );
  assert.equal(alteredNum.verified, false);
  assert.ok(alteredNum.reasons.includes('unverified_number:50,000+'));

  // Invented percentage / multiplier REJECTED
  const inventedPct = verifyGroundedBullet(
    sourceBullet,
    '\\item Built Slack delivery reaching 10,000+ employees across 10 clients with 99\\% uptime and 10x speed.',
  );
  assert.equal(inventedPct.verified, false);
  assert.ok(inventedPct.reasons.includes('unverified_number:99%'));
  assert.ok(inventedPct.reasons.includes('unverified_number:10x'));

  // Injected unverified skill (Kubernetes) REJECTED
  const injectedSkill = verifyGroundedBullet(
    sourceBullet,
    '\\item Built Kubernetes Slack delivery reaching 10,000+ employees across 10 clients.',
  );
  assert.equal(injectedSkill.verified, false);
  assert.ok(
    injectedSkill.reasons.some(r => r.startsWith('unverified_entity:Kubernetes') || r.startsWith('unverified_claim_token:kubernetes')),
  );

  // Injected employer (Google) REJECTED
  const injectedOrg = verifyGroundedBullet(
    sourceBullet,
    '\\item Built Google Slack delivery reaching 10,000+ employees across 10 clients.',
  );
  assert.equal(injectedOrg.verified, false);
  assert.ok(injectedOrg.reasons.some(r => r.includes('Google') || r.includes('google')));

  // Unescaped % and & REJECTED
  const unescapedSpecials = verifyGroundedBullet(
    {
      id: 'b2',
      rawText: 'Measured 80% rate & 100% uptime',
      verifiedNumbers: ['80%', '100%'],
      verifiedEntities: [],
      skills: [],
    },
    '\\item Measured 80% rate & 100% uptime',
  );
  assert.equal(unescapedSpecials.verified, false);
  assert.ok(unescapedSpecials.reasons.includes('unsafe_latex_syntax'));

  // Dangerous TeX injection REJECTED
  const texInjection = verifyGroundedBullet(
    sourceBullet,
    '\\item \\input{/etc/passwd} Built Slack delivery reaching 10,000+ employees across 10 clients.',
  );
  assert.equal(texInjection.verified, false);
  assert.ok(texInjection.reasons.some(r => r.startsWith('dangerous_latex_command:')));

  assert.deepEqual(extractVerifiedNumbers('4,000 users across 3–5 regions (80%)'), ['4,000', '3–5', '80%']);
  assert.ok(extractVerifiedEntities('Built PostgreSQL & FastAPI services').includes('PostgreSQL'));
});

test('tailorBulletsForJob ranks relevant bullets, emphasizes verbatim matches, and fails closed to verbatim fallback on grounding failure', () => {
  const track = makeSyntheticTrack();
  const job = makeSyntheticJob();

  const tailored = tailorBulletsForJob(job, track, { maxBullets: 3 });
  assert.equal(tailored.length, 3);
  for (const b of tailored) {
    assert.equal(b.verification.verified, true, `Bullet ${b.sourceBulletId} must verify cleanly`);
    assert.equal(b.fallbackUsed, false);
    assert.equal(b.mode, 'grounded_emphasis');
    assert.equal(hasSafeLatexSyntax(b.latex).safe, true);
  }
  // Highest relevance bullet should be the Python/FastAPI/LLMs/AI Agents bullet
  assert.equal(tailored[0].sourceBulletId, 'swe-proj-01');
  assert.ok(tailored[0].latex.includes('\\textbf{'));

  // Fail-closed verbatim fallback when a proposed rewrite fabricates a metric/skill
  const fallbackRun = tailorBulletsForJob(job, track, {
    maxBullets: 2,
    candidateTransformer: bullet =>
      `\\item ${escapeLatex(bullet.rawText)} using Kubernetes for 99\\% SLA`,
  });
  assert.equal(fallbackRun.length, 2);
  for (const b of fallbackRun) {
    assert.equal(b.mode, 'verbatim_fallback');
    assert.equal(b.fallbackUsed, true);
    assert.equal(b.verification.verified, true);
    assert.equal(b.latex.includes('Kubernetes'), false);
    assert.equal(b.latex.includes('99'), false);
    assert.equal(b.latex, formatVerbatimLatex(track.bulletBank.find(src => src.id === b.sourceBulletId)));
  }
});

// --- .tex Plug-in Adapter Tests ---

test('parseTexBullets and patchTexBullets preserve preamble/macros/comments and reject unsafe replacement LaTeX', () => {
  const texSource = [
    '\\documentclass[11pt]{article}',
    '\\newcommand{\\resumeItem}[1]{\\item\\small{#1}}',
    '\\begin{document}',
    '% \\item Commented out bullet should not be parsed',
    '\\section{Experience}',
    '\\begin{itemize}',
    '  \\item Built TypeScript APIs serving 10,000+ requests.',
    '  \\resumeItem{Reduced latency by 40\\% using Node.js \\& Redis.}',
    '\\end{itemize}',
    '\\end{document}',
    '',
  ].join('\n');

  const parsed = parseTexBullets(texSource, { trackId: 'swe' });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'swe-tex-01');
  assert.equal(parsed[0].macro, '\\item');
  assert.equal(parsed[1].id, 'swe-tex-02');
  assert.equal(parsed[1].macro, '\\resumeItem');

  const replacements = new Map([
    ['swe-tex-01', '\\item Built \\textbf{TypeScript} APIs serving 10,000+ requests.'],
    ['swe-tex-02', '\\resumeItem{Reduced latency by 40\\% using \\textbf{Node.js} \\& Redis.}'],
  ]);
  const patched = patchTexBullets(texSource, replacements, { trackId: 'swe' });

  // Preamble, custom macro, and comment preserved verbatim
  assert.ok(patched.includes('\\documentclass[11pt]{article}'));
  assert.ok(patched.includes('\\newcommand{\\resumeItem}[1]{\\item\\small{#1}}'));
  assert.ok(patched.includes('% \\item Commented out bullet should not be parsed'));
  assert.ok(patched.includes('\\item Built \\textbf{TypeScript} APIs serving 10,000+ requests.'));
  assert.ok(patched.includes('\\resumeItem{Reduced latency by 40\\% using \\textbf{Node.js} \\& Redis.}'));

  // Unsafe replacement LaTeX throws cleanly without patching
  assert.throws(
    () => patchTexBullets(texSource, new Map([['swe-tex-01', '\\item \\write18{echo pwned}']]), { trackId: 'swe' }),
    /Unsafe replacement LaTeX/,
  );

  // Malformed .tex with unclosed brace skips safely without crashing
  const malformed = '\\begin{document}\n\\resumeItem{Unclosed brace\n\\item Valid fallback item.\n\\end{document}';
  const malformedParsed = parseTexBullets(malformed, { trackId: 'swe' });
  assert.equal(malformedParsed.length, 1);
  assert.equal(malformedParsed[0].plainText, 'Valid fallback item.');
});

// --- Human-in-the-Loop Apply-Prep Brief Tests ---

test('buildApplyPrepBrief and formatApplyPrepMarkdown produce grounded brief with validated Ashby applyUrl and zero auto-submit', () => {
  const track = makeSyntheticTrack();
  const profile = sanitizeProfileForStorage({
    schemaVersion: 1,
    defaultTrackId: 'swe',
    professionalExperience: { confirmedYears: 0 },
    tracks: { swe: track },
  });
  const job = makeSyntheticJob({
    applyUrl: 'https://evil.example/phish', // should be rejected and replaced with canonical Ashby URL!
  });

  const matchResult = scoreJobForProfile(job, profile);
  const tailored = tailorBulletsForJob(job, profile.tracks.swe, { maxBullets: 3 });
  const brief = buildApplyPrepBrief(job, matchResult, tailored);

  assert.equal(OVERLEAF_VERSION, '1.0.0');
  assert.equal(brief.schemaVersion, 1);
  assert.equal(
    brief.job.applyUrl,
    'https://jobs.ashbyhq.com/demo-startup/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application',
    'Non-Ashby applyUrl must be sanitized to canonical Ashby apply URL',
  );
  assert.equal(brief.match.recommendedTrackId, 'swe');
  assert.ok(brief.overleafBlock.includes('% Source: swe-proj-01'));
  assert.ok(brief.checklist.some(c => /no automated submission/i.test(c)));

  const md = formatApplyPrepMarkdown(brief);
  assert.ok(md.includes('# Apply-Prep Brief: New Grad Software Engineer'));
  assert.ok(md.includes('```latex'));
  assert.ok(md.includes('https://jobs.ashbyhq.com/demo-startup/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application'));
  assert.ok(md.includes('Human-in-the-Loop Checklist'));
});

// --- REV-006 Regression Tests ---

test('REV-006 MAJOR #1: comment-aware .tex parsing/patching preserves commented bullets, inline comments, multi-line items, nested braces, and \\resumeSubItem', () => {
  const tex = [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\begin{itemize}',
    '  \\item Built TypeScript APIs. % keep inline note',
    '  % \\item Old commented bullet must stay commented',
    '  \\item Shipped multi-line',
    '    PostgreSQL pipeline for 10 clients.',
    '  \\resumeItem{Built \\textbf{React} UI % comment with } brace inside',
    '    with 80\\% test coverage.}',
    '  \\resumeSubItem{Platform}{Migrated Node.js services.}',
    '\\end{itemize}',
    '\\end{document}',
    '',
  ].join('\n');

  const parsed = parseTexBullets(tex, { trackId: 'swe' });
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].plainText, 'Built TypeScript APIs.');
  assert.equal(parsed[1].plainText, 'Shipped multi-line PostgreSQL pipeline for 10 clients.');
  assert.equal(parsed[2].macro, '\\resumeItem');
  assert.equal(parsed[2].plainText, 'Built React UI with 80% test coverage.');
  assert.equal(parsed[3].macro, '\\resumeSubItem');
  assert.equal(parsed[3].plainText, 'Platform: Migrated Node.js services.');

  const patched = patchTexBullets(
    tex,
    new Map([
      ['swe-tex-01', '\\item Built \\textbf{TypeScript} APIs.'],
      ['swe-tex-04', '\\resumeSubItem{Platform}{Migrated \\textbf{Node.js} services.}'],
    ]),
    { trackId: 'swe' },
  );

  // Commented-out bullet and trailing inline comment remain completely intact
  assert.ok(patched.includes('  \\item Built \\textbf{TypeScript} APIs. % keep inline note\n'));
  assert.ok(patched.includes('  % \\item Old commented bullet must stay commented\n'));
  assert.ok(patched.includes('  \\resumeSubItem{Platform}{Migrated \\textbf{Node.js} services.}\n'));
  // Re-parsing patched .tex still yields exactly 4 live bullets (commented bullet never resurrected!)
  assert.equal(parseTexBullets(patched, { trackId: 'swe' }).length, 4);
});

test('REV-006 MAJOR #2: number extractor strips trailing punctuation, rejects currency fabrication & duplication, and passes C#/Node.js/A/B/4–5 emphasis', () => {
  assert.deepEqual(extractVerifiedNumbers('10, 20, and 30.'), ['10', '20', '30']);
  assert.deepEqual(extractVerifiedNumbers('Saved $10k–$20k and €500.'), ['$10k–$20k', '€500']);

  const clientBullet = {
    id: 'b-clients',
    rawText: 'Served 10 clients across regions.',
    latexMacro: '\\item',
  };

  // Currency fabrication ("10" -> "\$10") REJECTED
  const currencyFab = verifyGroundedBullet(clientBullet, '\\item Served \\$10 clients across regions.');
  assert.equal(currencyFab.verified, false);
  assert.ok(currencyFab.reasons.includes('unverified_number:$10'));

  // Multiplicity duplication ("10" used twice when source has once) REJECTED
  const duplicateNum = verifyGroundedBullet(clientBullet, '\\item Served 10 clients across 10 regions.');
  assert.equal(duplicateNum.verified, false);
  assert.ok(duplicateNum.reasons.includes('unverified_number:10'));

  // Special-char skills & ranges with emphasis pass cleanly
  const specialBullet = {
    id: 'b-special',
    rawText: 'Built C# and Node.js A/B testing tools across 4–5 teams.',
    latexMacro: '\\item',
  };
  const specialValid = verifyGroundedBullet(
    specialBullet,
    '\\item Built \\textbf{C\\#} and \\textbf{Node.js} \\textbf{A/B} testing tools across 4--5 teams.',
  );
  assert.equal(specialValid.verified, true);
  assert.deepEqual(specialValid.reasons, []);
});

test('REV-006 MINOR #3/#4: buildApplyPrepBrief rejects non-UUID same-origin Ashby URLs and hasSafeLatexSyntax blocks case/space/hex TeX evasions', () => {
  const track = makeSyntheticTrack();
  const profile = sanitizeProfileForStorage({
    schemaVersion: 1,
    defaultTrackId: 'swe',
    professionalExperience: { confirmedYears: 0 },
    tracks: { swe: track },
  });
  const badPathJob = makeSyntheticJob({
    jobUrl: 'https://jobs.ashbyhq.com/demo-startup/not-a-uuid',
    applyUrl: 'https://jobs.ashbyhq.com/demo-startup/not-a-uuid/application',
  });
  const matchResult = scoreJobForProfile(badPathJob, profile);
  const brief = buildApplyPrepBrief(badPathJob, matchResult, []);
  assert.equal(brief.job.jobUrl, '');
  assert.equal(brief.job.applyUrl, '');

  for (const evasion of [
    '\\item \\WRITE18{id}',
    '\\item \\Input{/etc/passwd}',
    '\\item \\write 18{id}',
    '\\item \\csname write18\\endcsname',
    '\\item \\directlua{os.execute("id")}',
    '\\item ^^5cinput{/etc/passwd}',
  ]) {
    const check = hasSafeLatexSyntax(evasion);
    assert.equal(check.safe, false, `Expected syntax rejection for evasion: ${evasion}`);
  }
});
