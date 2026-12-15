import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_LOCATIONS,
  CURATED_QUICK_SKILLS,
  SKILLS_CATALOG_VERSION,
  SKILL_CATALOG,
  extractJobKeywords,
  extractResumeDraft,
  matchJobLocation,
  matchJobToProfile,
  normalizeProfile,
  normalizeWorkMode,
} from '../src/core/skills.mjs';

test('Exports version, catalog, and curated quick skills', () => {
  assert.equal(typeof SKILLS_CATALOG_VERSION, 'string');
  assert.ok(SKILL_CATALOG.length >= 80);
  assert.ok(CURATED_QUICK_SKILLS.length >= 8);
});

test('extractJobKeywords canonicalizes aliases and distinguishes Java from JavaScript', () => {
  const jd = 'We build backend services in Golang, Postgres, and k8s with TS and React frontends.';
  const names = extractJobKeywords(jd).map(k => k.name);
  assert.ok(names.includes('Go'));
  assert.ok(names.includes('PostgreSQL'));
  assert.ok(names.includes('Kubernetes'));
  assert.ok(names.includes('TypeScript'));
  assert.ok(names.includes('React'));

  const jsOnly = extractJobKeywords('5+ years writing modern JavaScript and CSS.');
  const jsNames = jsOnly.map(k => k.name);
  assert.ok(jsNames.includes('JavaScript'));
  assert.ok(!jsNames.includes('Java'));
});

test('extractResumeDraft separates Projects from Skills/Experience and excludes Education from suggestedYears', () => {
  const resume = [
    'Jordan Lee',
    'jordan.lee@example.com | (415) 555-0199 | https://github.com/jordanlee',
    '',
    'Experience',
    'Senior Software Engineer, Acme Corp',
    'Jan 2022 - Jan 2025',
    'Built APIs in TypeScript, Node.js, PostgreSQL, and AWS.',
    '',
    'Projects',
    'Jan 2020 - Dec 2024',
    'Built distributed inference workers using PyTorch, Kubernetes, and LLMs with evals.',
    '',
    'Education',
    '2017 - 2021',
    'B.S. Computer Science',
    '',
    'Skills',
    'Python, Docker, GraphQL, React',
  ].join('\n');

  const draft = extractResumeDraft(resume);
  assert.ok(draft.skills.includes('TypeScript'));
  assert.ok(draft.skills.includes('Node.js'));
  assert.ok(draft.skills.includes('PostgreSQL'));
  assert.ok(draft.skills.includes('AWS'));
  assert.ok(draft.skills.includes('Python'));
  assert.ok(draft.skills.includes('Docker'));
  assert.ok(draft.skills.includes('GraphQL'));
  assert.ok(draft.skills.includes('React'));

  assert.ok(draft.projectTags.includes('PyTorch'));
  assert.ok(draft.projectTags.includes('Kubernetes'));
  assert.ok(draft.projectTags.includes('LLMs'));
  assert.ok(draft.projectTags.includes('Evals'));

  // Jan 2022 - Jan 2025 = 3 years; Education (2017-2021) and Projects (2020-2024) must NOT inflate Experience
  assert.equal(draft.suggestedYears, 3);
});

test('extractResumeDraft ignores generic Go phrasing outside engineering context', () => {
  const prose = [
    'Experience',
    'Sales Manager (2020 - 2023)',
    'Drove go-to-market campaigns so prospects could go faster and get started.',
  ].join('\n');
  const draft = extractResumeDraft(prose);
  assert.ok(!draft.skills.includes('Go'));
});

test('normalizeProfile deduplicates tags, rejects PII/URLs, and clamps years', () => {
  const normalized = normalizeProfile({
    professionalYears: 120,
    skills: [' TypeScript ', 'typescript', 'user@example.com', 'https://evil.test', 'Python'],
    projectTags: ['LLMs', 'llms', 'Distributed Systems'],
  });
  assert.equal(normalized.professionalYears, null);
  assert.deepEqual(normalized.skills, ['TypeScript', 'Python']);
  assert.deepEqual(normalized.projectTags, ['LLMs', 'Distributed Systems']);
});

test('matchJobToProfile scores matched skills/projects and lists bounded missing keywords', () => {
  assert.equal(matchJobToProfile('TypeScript engineer needed', { skills: [], projectTags: [] }), null);

  const jd = 'Looking for TypeScript, React, Python, PyTorch, Kubernetes, Terraform, Rust, Go, and AWS experience.';
  const profile = {
    skills: ['TypeScript', 'React', 'AWS'],
    projectTags: ['PyTorch'],
  };

  const direct = matchJobToProfile(jd, profile);
  const precomputed = matchJobToProfile(jd, profile, extractJobKeywords(jd));
  assert.deepEqual(direct, precomputed);

  assert.equal(direct.score, 4);
  assert.equal(direct.totalTags, 4);
  assert.deepEqual(direct.matchedSkills, ['TypeScript', 'React', 'AWS']);
  assert.deepEqual(direct.matchedProjects, ['PyTorch']);
  assert.ok(direct.missingKeywords.includes('Python'));
  assert.ok(direct.missingKeywords.includes('Kubernetes'));
  assert.ok(direct.jdCoveragePct > 0 && direct.jdCoveragePct < 100);
});

test('stripJdBoilerplate and prose guards prevent noisy keywords while keeping explicit skills', () => {
  const generic = [
    'About Ramp',
    'We value high urgency, career growth, and strong security.',
    'Please review our recruiting fraud notice before submitting.',
    '',
    'The Role',
    'Build agentic systems using TypeScript, Python, RAG, and LLMs.',
    'Go above and beyond for customers; our recruiting team will reach out.',
    'Write internal documentation for our partners.',
    '',
    'Benefits',
    '401k, health coverage, social security, and GTM workshops.',
  ].join('\n');

  const cleaned = extractJobKeywords(generic).map(k => k.name);
  assert.ok(cleaned.includes('TypeScript'));
  assert.ok(cleaned.includes('Python'));
  assert.ok(cleaned.includes('RAG'));
  assert.ok(cleaned.includes('LLMs'));
  assert.ok(!cleaned.includes('Security'));
  assert.ok(!cleaned.includes('Growth'));
  assert.ok(!cleaned.includes('Recruiting'));
  assert.ok(!cleaned.includes('Go'));
  assert.ok(!cleaned.includes('Technical Writing'));
  assert.ok(!cleaned.includes('Product Marketing'));
});

test('Explicit technical Go, Security, Growth, and Recruiting terms still extract cleanly', () => {
  const realRoles = [
    'Backend services in Go, Rust, or Python. Go/Python microservices and Golang SDKs.',
    'Experience with Application Security, Cloud Security, Product-Led Growth, and Technical Recruiting.',
  ].join('\n');
  const names = extractJobKeywords(realRoles).map(k => k.name);
  assert.ok(names.includes('Go'));
  assert.ok(names.includes('Rust'));
  assert.ok(names.includes('Python'));
  assert.ok(names.includes('Security'));
  assert.ok(names.includes('Growth'));
  assert.ok(names.includes('Recruiting'));
});

test('normalizeProfile and extractResumeDraft keep skills and projectTags strictly disjoint', () => {
  const normalized = normalizeProfile({
    skills: ['Python', 'TypeScript', 'Docker'],
    projectTags: ['python', 'Docker', 'LLMs', 'PyTorch'],
  });
  assert.deepEqual(normalized.skills, ['Python', 'TypeScript', 'Docker']);
  assert.deepEqual(normalized.projectTags, ['LLMs', 'PyTorch']);

  const resume = [
    'Skills',
    'Python, TypeScript, Docker, React',
    'Projects',
    'Built an LLM agent with Python, Docker, PyTorch, and Evals.',
  ].join('\n');
  const draft = extractResumeDraft(resume);
  assert.ok(draft.skills.includes('Python'));
  assert.ok(draft.skills.includes('Docker'));
  assert.ok(!draft.projectTags.includes('Python'));
  assert.ok(!draft.projectTags.includes('Docker'));
  assert.ok(draft.projectTags.includes('PyTorch'));
  assert.ok(draft.projectTags.includes('Evals'));
});

test('stripJdBoilerplate handles curly apostrophes, team headings, and modern Ashby role headings', () => {
  const jd = [
    'WHO ARE WE?',
    'We build autonomous software agents and value career growth.',
    'About the Engine team',
    'What we’re looking for',
    '- Experience building Model Context Protocol (MCP) servers and post-training pipelines in Python.',
    '- Experience deploying vLLM on Kubernetes with Helm, ArgoCD, and Temporal workflows.',
    'FULL-TIME EMPLOYEES AT ACME ENJOY THESE PERKS:',
    '- 401k matching, parental leave, and wellness stipends.',
  ].join('\n');

  const names = extractJobKeywords(jd).map(k => k.name);
  assert.ok(names.includes('Python'));
  assert.ok(names.includes('MCP'));
  assert.ok(names.includes('Post-training'));
  assert.ok(names.includes('LLM Inference'));
  assert.ok(names.includes('Kubernetes'));
  assert.ok(names.includes('Helm'));
  assert.ok(names.includes('ArgoCD'));
  assert.ok(names.includes('Temporal'));
  assert.ok(!names.includes('Growth'));
});

test('Context guards prevent English-word collisions for Agents, Temporal, Helm, Iceberg, and Networking', () => {
  const nonTechProse = [
    'The Role',
    'Support our real estate agents and customer support agents at the helm of regional expansion.',
    'Attend professional networking events and study temporal dynamics — that is only the tip of the iceberg.',
  ].join('\n');
  const noiseNames = extractJobKeywords(nonTechProse).map(k => k.name);
  assert.ok(!noiseNames.includes('Agents'));
  assert.ok(!noiseNames.includes('Temporal'));
  assert.ok(!noiseNames.includes('Helm'));
  assert.ok(!noiseNames.includes('Apache Iceberg'));
  assert.ok(!noiseNames.includes('Networking'));

  const techProse = [
    'The Role',
    'Build multi-agent AI agents and agentic workflows with LangGraph, Apache Iceberg, Apache Flink, and Prompt Engineering.',
    'Operate Kubernetes clusters with Helm, Pulumi, Ansible, eBPF, NCCL, Slurm, JAX, and InfiniBand cluster networking.',
    'Ensure HIPAA, GDPR, and FedRAMP compliance across Voice AI (TTS/ASR) pipelines.',
    'Orchestrate durable execution using Kubernetes, Temporal, and Postgres.',
  ].join('\n');
  const techNames = extractJobKeywords(techProse).map(k => k.name);
  for (const expected of [
    'Agents',
    'LangGraph',
    'Apache Iceberg',
    'Apache Flink',
    'Prompt Engineering',
    'Helm',
    'Pulumi',
    'Ansible',
    'eBPF',
    'NCCL',
    'Slurm',
    'JAX',
    'Networking',
    'HIPAA',
    'GDPR',
    'FedRAMP',
    'Voice AI',
    'Temporal',
  ]) {
    assert.ok(techNames.includes(expected), `Expected ${expected} to match`);
  }
});

test('extractResumeDraft infers suggestedRoles and matchJobToProfile scores target role title matches', () => {
  const draft = extractResumeDraft([
    'Alex Rivera — Applied AI Engineer',
    'Experience',
    'Applied AI Engineer, Acme Labs (2023 - Present)',
    'Built Python, PyTorch, RAG, and LLM evaluation pipelines.',
  ].join('\n'));
  assert.ok(draft.suggestedRoles.includes('Applied AI'));

  const jd = 'Build production LLM systems with Python, PyTorch, and RAG.';
  const profile = {
    skills: ['Python', 'PyTorch', 'RAG'],
    projectTags: [],
    targetRoles: ['Applied AI', 'Frontend'],
  };
  const aiMatch = matchJobToProfile(jd, profile, null, { title: 'Staff AI Engineer', department: 'Engineering' });
  assert.equal(aiMatch.roleMatched, true);
  assert.deepEqual(aiMatch.matchedRoles, ['Applied AI']);

  const salesMatch = matchJobToProfile(jd, profile, null, { title: 'Account Executive', department: 'Sales' });
  assert.equal(salesMatch.roleMatched, false);
  assert.deepEqual(salesMatch.matchedRoles, []);
});

test('matchJobLocation resolves metro aliases, secondaryLocations, workMode, and custom regions', () => {
  assert.ok(CURATED_LOCATIONS.includes('San Francisco'));
  assert.ok(CURATED_LOCATIONS.includes('Remote'));
  assert.equal(normalizeWorkMode('REMOTE'), 'remote');
  assert.equal(normalizeWorkMode('On-site'), 'onsite');
  assert.equal(normalizeWorkMode('unknown'), 'any');

  // SF Bay Area metro alias
  const sfHit = matchJobLocation('Palo Alto, CA', ['San Francisco']);
  assert.equal(sfHit.passes, true);
  assert.deepEqual(sfHit.matchedLocations, ['San Francisco']);

  // NYC metro alias + secondary location
  const nycHit = matchJobLocation('Austin, TX', ['New York'], {
    secondaryLocations: ['Manhattan, NY'],
  });
  assert.equal(nycHit.passes, true);
  assert.deepEqual(nycHit.matchedLocations, ['New York']);

  // Non-matching city fails
  const miss = matchJobLocation('London, UK', ['San Francisco', 'Seattle']);
  assert.equal(miss.passes, false);

  // Remote detection via isRemote flag & workMode
  const remoteFlag = matchJobLocation('United States', [], { isRemote: true, workMode: 'remote' });
  assert.equal(remoteFlag.passes, true);

  const onsiteReject = matchJobLocation('San Francisco, CA', ['San Francisco'], {
    isRemote: false,
    workplaceType: 'OnSite',
    workMode: 'remote',
  });
  assert.equal(onsiteReject.passes, false);

  const hybridOk = matchJobLocation('New York, NY', ['New York'], {
    workplaceType: 'Hybrid',
    workMode: 'hybrid',
  });
  assert.equal(hybridOk.passes, true);

  // Custom region substring match
  const customHit = matchJobLocation('Berlin, Germany', ['Germany']);
  assert.equal(customHit.passes, true);

  // normalizeProfile preserves preferredLocations and workMode
  const normalized = normalizeProfile({
    skills: ['Python'],
    preferredLocations: ['San Francisco', 'san francisco', 'Remote'],
    workMode: 'hybrid',
  });
  assert.deepEqual(normalized.preferredLocations, ['San Francisco', 'Remote']);
  assert.equal(normalized.workMode, 'hybrid');
});



