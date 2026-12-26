import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCanonicalSkills,
  matchesSkillTerm,
  normalizeSkill,
} from '../src/core/skills-taxonomy.mjs';
import {
  MAX_PROFILE_STORAGE_BYTES,
  PROFILE_SCHEMA_VERSION,
  computeTenureSummary,
  createEmptyProfile,
  migrateProfile,
  sanitizeProfileForStorage,
  validateProfile,
} from '../src/core/profile.mjs';
import {
  IMPORT_LIMITS,
  extractTextFromPdfBytes,
  importResumeInput,
  parseResumeTextToDraft,
} from '../src/core/resume-import.mjs';
import {
  MATCHER_VERSION,
  scoreJobForProfile,
  sortJobsByMatch,
} from '../src/core/matcher.mjs';

async function deflateBytes(input) {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();
  const writePromise = writer.write(input).then(() => writer.close());
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await writePromise;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function buildSyntheticFlatePdf(contentStreamText, pageCount = 1) {
  const compressed = await deflateBytes(new TextEncoder().encode(contentStreamText));
  const enc = new TextEncoder();
  const pageDefs = Array.from(
    { length: pageCount },
    (_, i) => `${10 + i} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n`,
  ).join('');
  const prefix = enc.encode(
    `%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n` +
    `2 0 obj\n<< /Type /Pages /Count ${pageCount} >>\nendobj\n` +
    pageDefs +
    `5 0 obj\n<< /Filter /FlateDecode /Length ${compressed.byteLength} >>\nstream\n`,
  );
  const suffix = enc.encode(`\nendstream\nendobj\n%%EOF\n`);
  const out = new Uint8Array(prefix.byteLength + compressed.byteLength + suffix.byteLength);
  out.set(prefix, 0);
  out.set(compressed, prefix.byteLength);
  out.set(suffix, prefix.byteLength + compressed.byteLength);
  return out;
}

function makeSyntheticTwoTrackProfile() {
  return sanitizeProfileForStorage({
    schemaVersion: 1,
    defaultTrackId: 'swe',
    professionalExperience: { confirmedYears: 0 },
    education: [
      {
        id: 'edu-1',
        institution: 'State Technical University',
        degree: 'B.S. in Computer Science',
        field: 'Computer Science',
        graduationDate: 'May 2025',
        gpa: '3.9',
      },
    ],
    tracks: {
      swe: {
        id: 'swe',
        label: 'SWE',
        targetRoleFamilies: ['engineering', 'data_ml'],
        approvedSkills: ['TypeScript', 'Python', 'React', 'Node.js', 'PostgreSQL', 'REST APIs', 'Docker', 'AWS'],
        projectTags: ['LLMs', 'AI Agents', 'FastAPI'],
        domainKeywords: ['developer tools', 'saas', 'llm'],
        workHistory: [
          {
            id: 'w1',
            organization: 'Synthetic Cloud Co',
            role: 'Software Engineer',
            category: 'full_time',
            startDate: 'Aug 2025',
            endDate: 'Dec 2025',
            location: 'Remote',
          },
          {
            id: 'w2',
            organization: 'Demo Labs',
            role: 'Software Engineering Intern',
            category: 'internship',
            startDate: 'May 2024',
            endDate: 'Aug 2024',
            location: 'Remote',
          },
        ],
        projects: [
          { id: 'p1', name: 'AgentEval', techStack: ['Python', 'FastAPI', 'LLMs', 'AI Agents'], dates: '2025' },
        ],
        bulletBank: [],
      },
      product: {
        id: 'product',
        label: 'PRODUCT',
        targetRoleFamilies: ['product', 'operations'],
        approvedSkills: ['Product Management', 'Roadmapping', 'A/B Testing', 'User Research', 'SQL', 'Product Analytics', 'Figma', 'PRDs'],
        projectTags: ['Amplitude', 'Go-to-Market', 'LLMs'],
        domainKeywords: ['fintech', 'saas', 'analytics'],
        workHistory: [
          {
            id: 'w1',
            organization: 'Synthetic Cloud Co',
            role: 'Software Engineer',
            category: 'full_time',
            startDate: 'Aug 2025',
            endDate: 'Dec 2025',
            location: 'Remote',
          },
          {
            id: 'w3',
            organization: 'Example FinTech',
            role: 'Product Manager Intern',
            category: 'internship',
            startDate: 'Jan 2024',
            endDate: 'Apr 2024',
            location: 'New York, NY',
          },
        ],
        projects: [
          { id: 'p2', name: 'Checkout Funnel Study', techStack: ['SQL', 'Amplitude', 'A/B Testing'], dates: '2025' },
        ],
        bulletBank: [],
      },
    },
  });
}

function makeJob(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'job-1',
    provider: 'ashby',
    board: 'example-co',
    title: 'New Grad Software Engineer',
    location: 'San Francisco, CA',
    secondaryLocations: [],
    isRemote: false,
    workplaceType: 'Hybrid',
    department: 'Engineering',
    team: 'Platform',
    employmentType: 'FullTime',
    publishedAt: '2026-01-01T00:00:00Z',
    jobUrl: 'https://jobs.ashbyhq.com/example-co/7458d4e9-da2e-47bd-98cb-adfda43d42b2',
    applyUrl: 'https://jobs.ashbyhq.com/example-co/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application',
    description: '',
    ...overrides,
  };
}

// --- Skills Taxonomy Tests ---

test('skills-taxonomy normalizes aliases and matches special-character tokens safely', () => {
  assert.equal(normalizeSkill('js'), 'JavaScript');
  assert.equal(normalizeSkill('k8s'), 'Kubernetes');
  assert.equal(normalizeSkill('postgres'), 'PostgreSQL');
  assert.equal(normalizeSkill('ab testing'), 'A/B Testing');

  const extracted = extractCanonicalSkills(
    'Experience with C++, C#, .NET, Node.js, Next.js, HTML/CSS, UI/UX, CI/CD, and A/B testing.',
  );
  for (const expected of ['C++', 'C#', '.NET', 'Node.js', 'Next.js', 'HTML/CSS', 'UI/UX', 'CI/CD', 'A/B Testing']) {
    assert.ok(extracted.includes(expected), `Expected ${expected} in ${JSON.stringify(extracted)}`);
  }

  // Word-boundary safety: no false substring matches
  assert.equal(matchesSkillTerm('Strong JavaScript skills', 'Java'), false);
  assert.equal(matchesSkillTerm('Drive go-to-market strategy and go beyond', 'Go'), false);
  assert.equal(matchesSkillTerm('Backend services in Go or Rust', 'Go'), true);
  assert.equal(matchesSkillTerm('Cloud computing experience', 'C'), false);
  assert.equal(matchesSkillTerm('HTML/CSS layout', 'Machine Learning'), false);
  assert.equal(matchesSkillTerm('Built with Node.js and Next.js', 'JavaScript'), false);
});

// --- Profile Schema & Tenure Separation Tests ---

test('computeTenureSummary strictly separates full-time tenure from internships, projects, and skill counts', () => {
  // 4 months full-time + 3 internships totaling 9 months + 2 projects -> 4 FT months, 9 intern months, 0 suggested FT years
  const summary = computeTenureSummary(
    [
      { category: 'full_time', startDate: 'Aug 2025', endDate: 'Dec 2025' }, // 4 months
      { category: 'internship', startDate: 'May 2023', endDate: 'Aug 2023' }, // 3 months
      { category: 'internship', startDate: 'Jan 2024', endDate: 'Apr 2024' }, // 3 months
      { category: 'internship', startDate: 'May 2024', endDate: 'Aug 2024' }, // 3 months
    ],
    [{ name: 'Proj A' }, { name: 'Proj B' }],
  );

  assert.equal(summary.computedFullTimeMonths, 4);
  assert.equal(summary.internshipMonths, 9);
  assert.equal(summary.projectCount, 2);
  assert.equal(summary.suggestedFullTimeYears, 0);

  // Overlapping full-time roles are merged (never double-counted)
  const overlap = computeTenureSummary([
    { category: 'full_time', startDate: 'Jan 2024', endDate: 'Jan 2025' }, // 12m
    { category: 'full_time', startDate: 'Jun 2024', endDate: 'Jan 2025' }, // overlaps
  ]);
  assert.equal(overlap.computedFullTimeMonths, 12);
  assert.equal(overlap.suggestedFullTimeYears, 1);
});

test('sanitizeProfileForStorage strips PII/unknown keys, validates, migrates, and enforces 512KB cap', () => {
  const dirty = {
    schemaVersion: 0,
    email: 'synthetic.user@example.test',
    phone: '555-010-1234',
    address: '123 Fake Street',
    rawResumeBlob: 'SECRET RAW TEXT',
    defaultTrackId: 'swe',
    professionalExperience: { confirmedYears: 1 },
    tracks: {
      swe: {
        id: 'swe',
        label: 'SWE',
        targetRoleFamilies: ['engineering', 'invalid_family'],
        approvedSkills: ['js', 'JavaScript', 'ts'],
        projectTags: ['k8s'],
        domainKeywords: ['SaaS'],
        workHistory: [],
        projects: [],
        bulletBank: [],
        secretField: 'drop me',
      },
    },
  };

  const migrated = migrateProfile(dirty);
  assert.equal(migrated.schemaVersion, PROFILE_SCHEMA_VERSION);
  assert.equal(validateProfile(migrated).valid, true);
  assert.equal('email' in migrated, false);
  assert.equal('phone' in migrated, false);
  assert.equal('rawResumeBlob' in migrated, false);
  assert.equal('secretField' in migrated.tracks.swe, false);
  assert.deepEqual(migrated.tracks.swe.targetRoleFamilies, ['engineering']);
  assert.deepEqual(migrated.tracks.swe.approvedSkills, ['JavaScript', 'TypeScript']);

  // Empty profile is valid
  assert.equal(validateProfile(createEmptyProfile()).valid, true);

  // Oversized profile (> 512 KB) throws explicit error
  const hugeBullets = Array.from({ length: 120 }, (_, i) => ({
    id: `b-${i}`,
    section: 'experience',
    rawText: 'x'.repeat(590),
    latexSource: 'y'.repeat(1190),
  }));
  const hugeTracks = {};
  for (let t = 0; t < 4; t += 1) {
    hugeTracks[`track-${t}`] = { id: `track-${t}`, label: `T${t}`, bulletBank: hugeBullets };
  }
  assert.throws(
    () => sanitizeProfileForStorage({ tracks: hugeTracks }),
    new RegExp(String(MAX_PROFILE_STORAGE_BYTES)),
  );
});

// --- Resume, PDF & .tex Importer Tests ---

test('extractTextFromPdfBytes inflates FlateDecode streams, decodes OT1 ligatures/bullets, and parses draft without PII', async () => {
  const streamContent = [
    'BT',
    '/F1 12 Tf',
    '1 0 0 1 72 720 Tm (Alex Synthetic) Tj',
    '0 -14 Td (alex.synthetic@example.test | 555-019-9999 | linkedin.com/in/alex-synth) Tj',
    '0 -20 Td (EXPERIENCE) Tj',
    '0 -14 Td (Demo Cloud Corp   Aug 2025 - Dec 2025) Tj',
    '0 -14 Td (Software Engineer Intern   Remote) Tj',
    '0 -14 Td /CMSY10 10 Tf (\\017) Tj /F1 10 Tf (Built high-ef\\014ciency TypeScript and PostgreSQL APIs handling 5,000+ requests per minute.) Tj',
    '0 -20 Td (PROJECTS) Tj',
    '0 -14 Td (VectorSearch | Python, FastAPI, LLMs) Tj',
    '0 -14 Td /CMSY10 10 Tf (\\017) Tj /F1 10 Tf (Implemented RAG pipeline with AI Agents and Docker evaluation harness.) Tj',
    '0 -20 Td (SKILLS) Tj',
    '0 -14 Td (TypeScript, Python, React, PostgreSQL, Docker, AWS) Tj',
    'ET',
  ].join('\n');

  const pdfBytes = await buildSyntheticFlatePdf(streamContent, 1);
  const extracted = await extractTextFromPdfBytes(pdfBytes);
  assert.equal(extracted.ok, true);
  assert.equal(extracted.pageCount, 1);
  assert.ok(extracted.text.includes('high-efficiency'), 'Expected OT1 \\014 fi ligature decoded');
  assert.ok(extracted.text.includes('• Built'), 'Expected CMSY10 \\017 bullet decoded');

  const imported = await importResumeInput({ kind: 'pdf', bytes: pdfBytes }, { trackId: 'swe', label: 'SWE' });
  assert.equal(imported.ok, true);
  assert.equal(imported.sourceKind, 'pdf');
  assert.ok(imported.draft.suggestedSkills.includes('TypeScript'));
  assert.ok(imported.draft.suggestedSkills.includes('PostgreSQL'));
  assert.ok(imported.draft.suggestedProjectTags.includes('LLMs'));
  assert.equal(imported.draft.suggestedFullTimeYears, 0);
  assert.equal(imported.draft.internshipMonths, 4);
  assert.equal(imported.draft.bulletBank.length, 2);
  // Contact PII stripped and rawText/bytes not stored on draft
  assert.equal('rawText' in imported.draft, false);
  assert.equal('bytes' in imported.draft, false);
  assert.equal(JSON.stringify(imported.draft).includes('alex.synthetic@example.test'), false);
  assert.equal(JSON.stringify(imported.draft).includes('555-019-9999'), false);
});

test('PDF & text importer enforces size/page caps and returns paste_text fallback for invalid or scanned PDFs', async () => {
  // > 2 MB PDF
  const oversized = new Uint8Array(IMPORT_LIMITS.maxInputBytes + 10);
  oversized.set(new TextEncoder().encode('%PDF-1.5\n'));
  const tooBig = await extractTextFromPdfBytes(oversized);
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.reason, 'input_too_large');
  assert.equal(tooBig.fallback, 'paste_text');

  // > 10 pages PDF
  const tooManyPagesPdf = await buildSyntheticFlatePdf('BT (hello) Tj ET', 12);
  const pagesRes = await extractTextFromPdfBytes(tooManyPagesPdf);
  assert.equal(pagesRes.ok, false);
  assert.equal(pagesRes.reason, 'too_many_pages');
  assert.equal(pagesRes.fallback, 'paste_text');

  // Random non-PDF bytes
  const invalidRes = await extractTextFromPdfBytes(new Uint8Array([1, 2, 3, 4, 5]));
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.reason, 'invalid_pdf');
  assert.equal(invalidRes.fallback, 'paste_text');

  // Scanned image-only PDF (valid PDF header, no text operators)
  const scannedPdf = await buildSyntheticFlatePdf('q 100 0 0 100 0 0 cm /Im1 Do Q', 1);
  const scannedRes = await importResumeInput({ kind: 'pdf', bytes: scannedPdf }, { trackId: 'swe' });
  assert.equal(scannedRes.ok, false);
  assert.equal(scannedRes.reason, 'scanned_or_unreadable_pdf');
  assert.equal(scannedRes.fallback, 'paste_text');

  // Empty text input
  assert.equal(parseResumeTextToDraft('   ', { trackId: 'swe' }).reason, 'empty_input');
});

test('LaTeX .tex importer extracts structured sections, bullets, and preserves latexSource/latexMacro', async () => {
  const tex = `
\\documentclass{article}
\\begin{document}
% synthetic contact comment
\\section{Experience}
\\resumeSubheading{Demo Tech}{Aug 2025 -- Dec 2025}{Associate Product Manager}{Remote}
\\resumeItem{Led \\textbf{A/B Testing} roadmap increasing activation by 18\\% across 2,000+ users.}
\\section{Projects}
\\resumeProjectHeading{\\textbf{MetricLens} $|$ SQL, Amplitude}{2025}
\\item Designed cohort funnel analysis dashboard with SQL and Amplitude.
\\end{document}
`;
  const imported = await importResumeInput({ kind: 'tex', text: tex }, { trackId: 'product', label: 'PRODUCT' });
  assert.equal(imported.ok, true);
  assert.equal(imported.sourceKind, 'tex');
  assert.equal(imported.draft.bulletBank.length, 2);
  assert.equal(imported.draft.bulletBank[0].latexMacro, '\\resumeItem');
  assert.ok(imported.draft.bulletBank[0].latexSource.includes('\\resumeItem'));
  assert.equal(imported.draft.bulletBank[1].latexMacro, '\\item');
  assert.ok(imported.draft.suggestedSkills.includes('A/B Testing'));
  assert.ok(imported.draft.suggestedProjectTags.includes('Amplitude'));
});

// --- Multi-Track Role-Fit Matcher Tests ---

test('scoreJobForProfile recommends SWE for engineering roles and PRODUCT for APM roles with transparent evidence', () => {
  const profile = makeSyntheticTwoTrackProfile();

  const sweJob = makeJob({
    id: 'swe-role',
    title: 'New Grad Software Engineer',
    department: 'Engineering',
    description: '0-2 years of experience building TypeScript, React, Node.js, and PostgreSQL web apps. Bonus: FastAPI, LLMs, AI Agents, Rust.',
  });
  const sweMatch = scoreJobForProfile(sweJob, profile);
  assert.equal(sweMatch.matcherVersion, MATCHER_VERSION);
  assert.equal(sweMatch.recommendedTrackId, 'swe');
  assert.equal(sweMatch.recommendedTrackLabel, 'SWE');
  assert.ok(sweMatch.perTrack.swe.score > sweMatch.perTrack.product.score);
  assert.equal(sweMatch.perTrack.swe.roleAlignment.matched, true);
  assert.equal(sweMatch.perTrack.swe.experienceFit.status, 'strong');
  assert.ok(sweMatch.perTrack.swe.breakdown.projectScore >= 12, 'Project tags should boost SWE match score');
  assert.ok(sweMatch.perTrack.swe.gaps.includes('Rust'), 'Missing skill appears in informational gaps');
  assert.ok(sweMatch.recommendationRationale.includes('SWE'));

  const pmJob = makeJob({
    id: 'pm-role',
    title: 'Associate Product Manager',
    department: 'Product',
    description: 'Own product roadmapping, PRDs, A/B testing, user research, SQL product analytics, and Amplitude dashboards for our fintech SaaS platform.',
  });
  const pmMatch = scoreJobForProfile(pmJob, profile);
  assert.equal(pmMatch.recommendedTrackId, 'product');
  assert.equal(pmMatch.recommendedTrackLabel, 'PRODUCT');
  assert.ok(pmMatch.perTrack.product.score > pmMatch.perTrack.swe.score);
  assert.equal(pmMatch.perTrack.product.roleAlignment.matched, true);
  assert.equal(pmMatch.perTrack.product.experienceFit.status, 'strong');
});

test('scoreJobForProfile uses confirmed full-time years (never internships) and never hides roles for missing keywords', () => {
  const profile = makeSyntheticTwoTrackProfile(); // confirmedYears = 0

  const seniorJob = makeJob({
    id: 'senior-role',
    title: 'Senior Software Engineer',
    description: '5+ years of experience with Erlang and Elixir.',
  });
  const match = scoreJobForProfile(seniorJob, profile);
  assert.equal(match.perTrack.swe.experienceFit.status, 'above_limit');
  assert.equal(match.perTrack.swe.breakdown.experienceFitScore, 0);
  // Missing keywords never hide a role
  assert.equal('hidden' in match, false);
  assert.ok(match.recommendedScore >= 0 && match.recommendedScore <= 100);
});

test('sortJobsByMatch preserves deterministic board order on score ties and never mutates input', () => {
  const input = Object.freeze([
    Object.freeze({ id: 'first-tie', boardIndex: 0, match: { recommendedScore: 72 } }),
    Object.freeze({ id: 'top', boardIndex: 1, match: { recommendedScore: 91 } }),
    Object.freeze({ id: 'second-tie', boardIndex: 2, match: { recommendedScore: 72 } }),
    Object.freeze({ id: 'unmatched', boardIndex: 3, match: null }),
  ]);

  const sorted = sortJobsByMatch(input);
  assert.deepEqual(
    sorted.map(item => item.id),
    ['top', 'first-tie', 'second-tie', 'unmatched'],
  );
  // Original array unchanged
  assert.deepEqual(input.map(i => i.id), ['first-tie', 'top', 'second-tie', 'unmatched']);
});

// --- TKT-003 Review Regression Tests ---

test('PDF decoder preserves WinAnsi en-dash/bullet, resolves indirect CMSY10 /F19 pipe, and keeps literal | in non-OT1 fonts', async () => {
  // Build raw binary content stream with WinAnsi bytes 0x95 (bullet) and 0x96 (en-dash),
  // plus indirect /F19 -> /BaseFont /ABCDEF+CMSY10 using (j) as pipe separator and literal | in Helvetica.
  const enc = new TextEncoder();
  const contentParts = [
    enc.encode('BT\n/F1 10 Tf\n1 0 0 1 72 720 Tm (EXPERIENCE) Tj\n'),
    enc.encode('0 -14 Td (Demo Labs   Aug 2025 '),
    new Uint8Array([0x96]), // WinAnsi en-dash
    enc.encode(' Dec 2025) Tj\n'),
    enc.encode('0 -14 Td (Software Engineer Intern   Remote) Tj\n0 -14 Td ('),
    new Uint8Array([0x95]), // WinAnsi bullet
    enc.encode(' Built TypeScript microservices serving 10,000+ daily users cleanly.) Tj\n'),
    enc.encode('0 -20 Td (PROJECTS) Tj\n'),
    enc.encode('0 -14 Td (VectorSearch | Python, FastAPI, LLMs) Tj\n'),
    enc.encode('0 -14 Td (AgentHub) Tj /F19 10 Tf (j) Tj /F1 10 Tf (React, Node.js) Tj\n'),
    enc.encode('0 -14 Td ('),
    new Uint8Array([0x95]),
    enc.encode(' Built RAG evaluation pipeline in Python and FastAPI.) Tj\nET\n'),
  ];
  const totalLen = contentParts.reduce((s, p) => s + p.byteLength, 0);
  const rawStream = new Uint8Array(totalLen);
  let off = 0;
  for (const part of contentParts) {
    rawStream.set(part, off);
    off += part.byteLength;
  }
  const compressed = await deflateBytes(rawStream);

  const header = enc.encode(
    '%PDF-1.5\n' +
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
    '2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj\n' +
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 11 0 R /F19 12 0 R >> >> >>\nendobj\n' +
    '11 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n' +
    '12 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /ABCDEF+CMSY10 >>\nendobj\n' +
    `5 0 obj\n<< /Filter /FlateDecode /Length ${compressed.byteLength} >>\nstream\n`,
  );
  const trailer = enc.encode('\nendstream\nendobj\n%%EOF\n');
  const pdf = new Uint8Array(header.byteLength + compressed.byteLength + trailer.byteLength);
  pdf.set(header, 0);
  pdf.set(compressed, header.byteLength);
  pdf.set(trailer, header.byteLength + compressed.byteLength);

  const ext = await extractTextFromPdfBytes(pdf);
  assert.equal(ext.ok, true);
  assert.ok(ext.text.includes('Aug 2025 – Dec 2025'), `Expected WinAnsi en-dash preserved in: ${ext.text}`);
  assert.ok(ext.text.includes('• Built TypeScript'), 'Expected WinAnsi bullet decoded');
  assert.ok(ext.text.includes('VectorSearch | Python, FastAPI, LLMs'), 'Expected literal | preserved in non-OT1 font');
  assert.ok(ext.text.includes('AgentHub | React, Node.js'), 'Expected indirect /F19 CMSY10 (j) decoded to pipe');

  const imported = await importResumeInput({ kind: 'pdf', bytes: pdf }, { trackId: 'swe' });
  assert.equal(imported.ok, true);
  assert.equal(imported.draft.projects[0].name, 'VectorSearch');
  assert.ok(imported.draft.projects[0].techStack.includes('FastAPI'));
  assert.equal(imported.draft.projects[1].name, 'AgentHub');
});

test('Body lines containing project URLs redact URL inline without dropping project header or skills', () => {
  const resumeText = [
    'Jordan Example',
    'jordan@example.test | 555-010-2222 | https://linkedin.com/in/jordan-ex',
    'PROJECTS',
    'AgentEval | Python, FastAPI | https://github.com/org/agenteval',
    '- Built LLM evaluation suite deployed at https://demo.example.test using Docker and PostgreSQL.',
  ].join('\n');

  const res = parseResumeTextToDraft(resumeText, { trackId: 'swe', label: 'SWE' });
  assert.equal(res.ok, true);
  assert.equal(res.draft.projects.length, 1);
  assert.equal(res.draft.projects[0].name, 'AgentEval');
  assert.ok(res.draft.projects[0].techStack.includes('Python'));
  assert.ok(res.draft.projects[0].techStack.includes('FastAPI'));
  assert.equal(res.draft.bulletBank.length, 1);
  assert.ok(res.draft.bulletBank[0].skills.includes('Docker'));

  const serialized = JSON.stringify(res.draft);
  assert.equal(serialized.includes('jordan@example.test'), false);
  assert.equal(serialized.includes('555-010-2222'), false);
  assert.equal(serialized.includes('linkedin.com'), false);
  assert.equal(serialized.includes('https://github.com/org/agenteval'), false);
  assert.equal(serialized.includes('https://demo.example.test'), false);
});

test('PDF extractor rejects single-stream and cumulative multi-stream zip-bombs and handles corrupt FlateDecode cleanly', async () => {
  const enc = new TextEncoder();

  // 1. Single-stream zip-bomb (> 5 MB decompressed from tiny compressed payload)
  const sixMbZeros = new Uint8Array(5.5 * 1024 * 1024);
  sixMbZeros.fill(0x41);
  const bombCompressed = await deflateBytes(sixMbZeros);
  assert.ok(bombCompressed.byteLength < 100_000, 'Compressed bomb should easily fit under 2MB input cap');
  const singleBombPrefix = enc.encode(
    `%PDF-1.5\n1 0 obj\n<< /Type /Page >>\nendobj\n2 0 obj\n<< /Filter /FlateDecode /Length ${bombCompressed.byteLength} >>\nstream\n`,
  );
  const singleBombSuffix = enc.encode('\nendstream\nendobj\n%%EOF\n');
  const singleBombPdf = new Uint8Array(singleBombPrefix.byteLength + bombCompressed.byteLength + singleBombSuffix.byteLength);
  singleBombPdf.set(singleBombPrefix, 0);
  singleBombPdf.set(bombCompressed, singleBombPrefix.byteLength);
  singleBombPdf.set(singleBombSuffix, singleBombPrefix.byteLength + bombCompressed.byteLength);

  const singleBombRes = await extractTextFromPdfBytes(singleBombPdf);
  assert.equal(singleBombRes.ok, false);
  assert.equal(singleBombRes.reason, 'input_too_large');
  assert.equal(singleBombRes.fallback, 'paste_text');

  // 2. Cumulative multi-stream zip-bomb (3 x 4 MB = 12 MB > 10 MB cumulative cap, each under 5 MB)
  const fourMbZeros = new Uint8Array(4 * 1024 * 1024);
  fourMbZeros.fill(0x42);
  const fourMbCompressed = await deflateBytes(fourMbZeros);
  const multiParts = [enc.encode('%PDF-1.5\n1 0 obj\n<< /Type /Page >>\nendobj\n')];
  for (let s = 0; s < 3; s += 1) {
    multiParts.push(
      enc.encode(`${s + 2} 0 obj\n<< /Filter /FlateDecode /Length ${fourMbCompressed.byteLength} >>\nstream\n`),
      fourMbCompressed,
      enc.encode('\nendstream\nendobj\n'),
    );
  }
  multiParts.push(enc.encode('%%EOF\n'));
  const multiTotal = multiParts.reduce((a, b) => a + b.byteLength, 0);
  const multiBombPdf = new Uint8Array(multiTotal);
  let mOff = 0;
  for (const p of multiParts) {
    multiBombPdf.set(p, mOff);
    mOff += p.byteLength;
  }

  const multiBombRes = await extractTextFromPdfBytes(multiBombPdf);
  assert.equal(multiBombRes.ok, false);
  assert.equal(multiBombRes.reason, 'input_too_large');
  assert.equal(multiBombRes.fallback, 'paste_text');

  // 3. Corrupt FlateDecode stream degrades gracefully to paste_text fallback
  const corruptBytes = enc.encode(
    '%PDF-1.5\n1 0 obj\n<< /Type /Page >>\nendobj\n2 0 obj\n<< /Filter /FlateDecode /Length 12 >>\nstream\nnot-zlib-data\nendstream\nendobj\n%%EOF\n',
  );
  const corruptRes = await extractTextFromPdfBytes(corruptBytes);
  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.reason, 'scanned_or_unreadable_pdf');
  assert.equal(corruptRes.fallback, 'paste_text');
});

test('computeTenureSummary calculates "Aug 2026 – Present" accurately with fixed nowDate and validateProfile rejects NaN', () => {
  const fixedNow = new Date('2026-12-26T00:00:00Z');
  const tenure = computeTenureSummary(
    [
      { category: 'full_time', startDate: 'Aug 2026', endDate: 'Present' },
      { category: 'internship', startDate: 'May 2025', endDate: 'Aug 2025' },
    ],
    [{ name: 'Demo Project' }],
    fixedNow,
  );
  assert.equal(tenure.computedFullTimeMonths, 4);
  assert.equal(tenure.internshipMonths, 3);
  assert.equal(tenure.suggestedFullTimeYears, 0);

  const nanProfile = createEmptyProfile();
  nanProfile.professionalExperience.computedFullTimeMonths = Number.NaN;
  nanProfile.professionalExperience.internshipMonths = Number.POSITIVE_INFINITY;
  const validation = validateProfile(nanProfile);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some(e => e.includes('computedFullTimeMonths')));
  assert.ok(validation.errors.some(e => e.includes('internshipMonths')));
});

test('scoreJobForProfile scores fractional confirmedYears (1.5 vs 3+) as stretch (5 pts)', () => {
  const profile = makeSyntheticTwoTrackProfile();
  profile.professionalExperience.confirmedYears = 1.5;

  const midJob = makeJob({
    id: 'fractional-stretch',
    title: 'Software Engineer',
    department: 'Engineering',
    description: '3+ years of software engineering experience with TypeScript and PostgreSQL.',
  });
  const match = scoreJobForProfile(midJob, profile);
  assert.equal(match.perTrack.swe.experienceFit.status, 'stretch');
  assert.equal(match.perTrack.swe.breakdown.experienceFitScore, 5);
});
