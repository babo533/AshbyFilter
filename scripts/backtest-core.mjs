import { extractExperience } from '../src/core/experience.mjs';
import {
  SKILL_CATALOG,
  extractJobKeywords,
  matchJobToProfile,
  stripJdBoilerplate,
} from '../src/core/skills.mjs';

const REFERENCE_PERSONAS = Object.freeze([
  {
    id: 'early-career',
    name: 'Early-Career Full-Stack',
    maxYears: 2,
    skills: ['Python', 'TypeScript', 'JavaScript', 'React', 'Node.js', 'SQL', 'PostgreSQL', 'Git', 'Docker', 'REST APIs'],
    projectTags: ['Next.js', 'FastAPI', 'CI/CD'],
  },
  {
    id: 'backend-infra',
    name: 'Backend & Infra',
    maxYears: 5,
    skills: ['Python', 'Go', 'PostgreSQL', 'Kubernetes', 'AWS', 'Docker', 'Distributed Systems', 'Redis', 'Kafka', 'gRPC', 'Linux', 'SQL'],
    projectTags: ['Terraform', 'Observability'],
  },
  {
    id: 'applied-ai',
    name: 'Applied AI',
    maxYears: 3,
    skills: ['Python', 'PyTorch', 'CUDA', 'LLMs', 'Machine Learning', 'Agents', 'Evals', 'RAG', 'Fine-tuning'],
    projectTags: ['FastAPI', 'Distributed Systems'],
  },
]);

const NON_TECH_DEPT_RE =
  /\b(legal|counsel|recruiting|talent|people|human resources|hr\b|finance|accounting|tax|payroll|sales|account executive|business development|bdr|sdr|marketing|communications|pr\b|brand|workplace|facilities|culinary|executive assistant|office|customer support|customer success)\b/i;

const TECH_ROLE_RE =
  /\b(engineer|developer|architect|scientist|researcher|sre|devops|infrastructure|security|ml\b|ai\b|software|systems|frontend|backend|fullstack|full[- ]stack|mobile|ios|android|data|platform)\b/i;

const YEAR_SENTENCE_RE =
  /\b(?:\d{1,2}\s*(?:\+|to|-|–|—)\s*\d{0,2}\s*|\d{1,2}\+?\s+|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)\+?\s+)(?:years?|yrs?)\b/i;

const BOILERPLATE_YEAR_RE =
  /\b(401\s*\(?k\)?|vest(?:ing)?|equity\s+vest|cliff|pto|vacation|holiday|parental|maternity|paternity|founded|ago|anniversary|fiscal|calendar|per year|\/year|a year|annually|annual|salary|compensation|base pay|tuition|stipend|age\s+18|18\s+years|21\s+years|past\s+\d+\s+years|last\s+\d+\s+years|next\s+\d+\s+years|over\s+the\s+(?:past|last|next)|within\s+\d+\s+years|every\s+\d+\s+years|for\s+over\s+\d+\s+years|year[- ]over[- ]year|multi[- ]year|five[- ]year\s+plan|ten[- ]year|billion|million|series\s+[a-f]|arr\b|growth\s+rate|retention|graduation|graduating|class\s+of|high\s+school|sabbatical)\b/i;

const QUAL_YEAR_CONTEXT_RE =
  /\b(experience|background|working|building|shipping|leading|managing|developing|designing|selling|closing|practicing|track\s+record|hands[- ]on|industry|professional|relevant|minimum|at\s+least|required|proven|demonstrated|career|tenure|post[- ]grad|in\s+(?:software|engineering|product|design|sales|finance|legal|marketing|operations|recruiting|data|ml|ai|security|cloud|saas|enterprise|fintech|healthcare))\b/i;

const SUSPICIOUS_SOFT_RE =
  /\b(or\s+equivalent\s+(?:practical\s+)?experience|nice\s+to\s+have|preferred\s+qualifications?|bonus\s+points?|(?:years?|yrs?)\s+(?:of\s+[^,.;]{0,40}\s+)?(?:preferred|desired|a\s+plus|ideally)|(?:preferably|ideally|preferred)\s+(?:at\s+least\s+)?\d{1,2}\s*(?:\+|[-–—]\s*\d{1,2})?\s*(?:years?|yrs?))\b/i;

// Candidate real-world technical/product terms to check for catalog coverage gaps
const CANDIDATE_GAP_TERMS = Object.freeze([
  ['Temporal', /\btemporal(?:\.io)?\b/i],
  ['DuckDB', /\bduckdb\b/i],
  ['vLLM', /\bvllm\b/i],
  ['SGLang', /\bsglang\b/i],
  ['TensorRT', /\btensorrt\b/i],
  ['Triton', /\btriton\b/i],
  ['MCP', /\bmodel\s+context\s+protocol\b|\bMCP\b/],
  ['LangGraph', /\blanggraph\b/i],
  ['Helm', /\bhelm\b/i],
  ['ArgoCD', /\bargo\s?cd\b/i],
  ['Ansible', /\bansible\b/i],
  ['Cloudflare', /\bcloudflare\b/i],
  ['WebAssembly', /\bwebassembly\b|\bwasm\b/i],
  ['Apache Flink', /\b(?:apache\s+)?flink\b/i],
  ['Ray', /\bray\s+(?:serve|train|cluster|core|tune)\b/i],
  ['Flutter', /\bflutter\b/i],
  ['Zig', /\bzig\b/i],
  ['Supabase', /\bsupabase\b/i],
  ['Vercel', /\bvercel\b/i],
  ['Prisma', /\bprisma\b/i],
  ['tRPC', /\btrpc\b/i],
  ['Celery', /\bcelery\b/i],
  ['RabbitMQ', /\brabbitmq\b/i],
  ['DynamoDB', /\bdynamodb\b/i],
  ['Cassandra', /\bcassandra\b/i],
  ['Nginx', /\bnginx\b/i],
  ['Envoy', /\benvoy\b/i],
  ['eBPF', /\bebpf\b/i],
  ['JAX', /\bJAX\b/],
  ['Hugging Face', /\bhugging\s?face\b/i],
  ['Post-training', /\bpost[- ]training\b/i],
  ['LLM Inference', /\b(?:llm|model|gpu)\s+inference\b|\binference\s+(?:engine|serving|optimization|infrastructure)\b/i],
  ['HIPAA', /\bhipaa\b/i],
  ['GDPR', /\bgdpr\b/i],
  ['FedRAMP', /\bfedramp\b/i],
  ['Istio', /\bistio\b/i],
  ['Pulumi', /\bpulumi\b/i],
  ['dbt', /\bdbt\b/i],
  ['Apache Iceberg', /\b(?:apache\s+)?iceberg\b/i],
  ['Kubernetes Operators', /\bkubernetes\s+operators?\b/i],
  ['Slurm', /\bslurm\b/i],
  ['NCCL', /\bnccl\b/i],
  ['OpenAI API', /\bopenai\s+api\b/i],
  ['Prompt Engineering', /\bprompt\s+engineering\b/i],
  ['Voice AI', /\b(?:voice\s+ai|text[- ]to[- ]speech|speech[- ]to[- ]text|\btts\b|\basr\b)\b/i],
]);

function pct(part, total) {
  if (!total) return 0;
  return Number(((part / total) * 100).toFixed(1));
}

function cleanPlainText(description) {
  return String(description || '')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#x27;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\r/g, '\n');
}

function splitCandidateLines(description) {
  const plain = stripJdBoilerplate(cleanPlainText(description));
  return plain
    .split(/\n+|(?<=[.!?])\s+/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => s.length >= 12 && s.length <= 260);
}

export function findUnparsedYearLine(description) {
  const lines = splitCandidateLines(description);
  for (const line of lines) {
    if (!YEAR_SENTENCE_RE.test(line)) continue;
    if (BOILERPLATE_YEAR_RE.test(line)) continue;
    if (!QUAL_YEAR_CONTEXT_RE.test(line)) continue;
    return line;
  }
  return null;
}

export function isSuspiciousFilterable(exp) {
  if (!exp || !exp.filterable) return null;
  if (typeof exp.minimum !== 'number' || !Number.isFinite(exp.minimum)) return 'non-numeric-min';
  if (exp.minimum >= 16) return `high-min:${exp.minimum}`;
  if (exp.minimum < 0) return `negative-min:${exp.minimum}`;
  const ev = String(exp.evidence || '');
  if (BOILERPLATE_YEAR_RE.test(ev) && !/\b(?:experience|track record|background|tenure)\b/i.test(ev)) {
    return 'boilerplate-evidence';
  }
  if (SUSPICIOUS_SOFT_RE.test(ev)) {
    return 'soft-qualifier-in-evidence';
  }
  return null;
}

function buildKnownCatalogTermSet() {
  const known = new Set();
  for (const entry of SKILL_CATALOG) {
    known.add(entry.name.toLowerCase());
    for (const alias of entry.aliases ?? []) {
      const term = typeof alias === 'string' ? alias : alias.term;
      if (term) known.add(term.toLowerCase());
    }
  }
  return known;
}

/**
 * Run deterministic YOE + Skill Matching audit over an array of board snapshots:
 *   boards = [{ slug, name, sector, jobs: [{ id, title, department, location, description, jobUrl }] }]
 */
export function analyzeBacktest(boardSnapshots) {
  const catalogNames = buildKnownCatalogTermSet();
  const missingGapProbes = CANDIDATE_GAP_TERMS.filter(([name]) => !catalogNames.has(name.toLowerCase()));

  const totals = {
    boardsRequested: boardSnapshots.length,
    boardsSucceeded: 0,
    totalJobs: 0,
    filterable: 0,
    review: 0,
    preferred: 0,
    upperBoundOnly: 0,
    none: 0,
    hiddenAt2: 0,
    hiddenAt5: 0,
    hiddenAt8: 0,
    jobsWithKeywords: 0,
    techJobs: 0,
    techJobsWithKeywords: 0,
    nonTechJobs: 0,
    nonTechJobsWithKeywords: 0,
    totalKeywordHits: 0,
  };

  const bySector = new Map();
  const byBoard = [];
  const unparsedMisses = [];
  const suspiciousFilterables = [];
  const nonTechSkillCounts = new Map();
  const overallSkillCounts = new Map();
  const gapTermCounts = new Map();
  const personaStats = REFERENCE_PERSONAS.map(p => ({
    id: p.id,
    name: p.name,
    maxYears: p.maxYears,
    eligible: 0,
    matched: 0,
    strong: 0,
  }));

  for (const snap of boardSnapshots) {
    const jobs = Array.isArray(snap.jobs) ? snap.jobs : [];
    if (!jobs.length) continue;
    totals.boardsSucceeded += 1;

    const sector = snap.sector || 'Other';
    if (!bySector.has(sector)) {
      bySector.set(sector, {
        sector,
        boards: 0,
        jobs: 0,
        filterable: 0,
        review: 0,
        preferred: 0,
        none: 0,
        unparsedMisses: 0,
      });
    }
    const secRow = bySector.get(sector);
    secRow.boards += 1;

    const bRow = {
      slug: snap.slug,
      name: snap.name || snap.slug,
      sector,
      jobs: jobs.length,
      filterable: 0,
      review: 0,
      preferred: 0,
      none: 0,
      unparsedMisses: 0,
      suspicious: 0,
      avgKeywords: 0,
    };

    let boardKwSum = 0;

    for (const job of jobs) {
      totals.totalJobs += 1;
      secRow.jobs += 1;

      const exp = extractExperience(job.description || '', { title: job.title || '' });
      const kws = extractJobKeywords(job.description || '');

      if (exp.filterable) {
        totals.filterable += 1;
        secRow.filterable += 1;
        bRow.filterable += 1;
        if (typeof exp.minimum === 'number') {
          if (exp.minimum > 2) totals.hiddenAt2 += 1;
          if (exp.minimum > 5) totals.hiddenAt5 += 1;
          if (exp.minimum > 8) totals.hiddenAt8 += 1;
        }
        const reason = isSuspiciousFilterable(exp);
        if (reason) {
          bRow.suspicious += 1;
          suspiciousFilterables.push({
            board: bRow.name,
            title: job.title || '',
            minimum: exp.minimum,
            reason,
            evidence: String(exp.evidence || '').slice(0, 200),
          });
        }
      } else if (exp.kind === 'preferred') {
        totals.preferred += 1;
        secRow.preferred += 1;
        bRow.preferred += 1;
      } else if (exp.kind === 'unspecified' || exp.kind === 'none') {
        totals.none += 1;
        secRow.none += 1;
        bRow.none += 1;
        const missed = findUnparsedYearLine(job.description || '');
        if (missed) {
          secRow.unparsedMisses += 1;
          bRow.unparsedMisses += 1;
          unparsedMisses.push({
            board: bRow.name,
            sector,
            title: job.title || '',
            line: missed,
          });
        }
      } else {
        totals.review += 1;
        secRow.review += 1;
        bRow.review += 1;
        if (exp.upperBoundOnly) totals.upperBoundOnly += 1;
      }

      // Skill & noise audit
      boardKwSum += kws.length;
      totals.totalKeywordHits += kws.length;
      if (kws.length > 0) totals.jobsWithKeywords += 1;

      const deptTitle = `${job.department || ''} ${job.title || ''}`;
      const isTech = TECH_ROLE_RE.test(deptTitle);
      const isNonTech = !isTech && NON_TECH_DEPT_RE.test(deptTitle);
      if (isTech) {
        totals.techJobs += 1;
        if (kws.length > 0) totals.techJobsWithKeywords += 1;
      } else if (isNonTech) {
        totals.nonTechJobs += 1;
        if (kws.length > 0) totals.nonTechJobsWithKeywords += 1;
      }

      for (const kw of kws) {
        overallSkillCounts.set(kw.name, (overallSkillCounts.get(kw.name) ?? 0) + 1);
        if (isNonTech) {
          nonTechSkillCounts.set(kw.name, (nonTechSkillCounts.get(kw.name) ?? 0) + 1);
        }
      }

      // Missing catalog term probe on tech roles (skip if term matches the board's own company name)
      if (isTech) {
        const cleaned = stripJdBoilerplate(cleanPlainText(job.description || ''));
        const boardNameLower = String(bRow.name || '').toLowerCase();
        for (const [termName, re] of missingGapProbes) {
          if (termName.toLowerCase() === boardNameLower) continue;
          if (re.test(cleaned)) {
            gapTermCounts.set(termName, (gapTermCounts.get(termName) ?? 0) + 1);
          }
        }
      }

      // Persona scoring audit
      for (let i = 0; i < REFERENCE_PERSONAS.length; i++) {
        const persona = REFERENCE_PERSONAS[i];
        const overCap = exp.filterable && typeof exp.minimum === 'number' && exp.minimum > persona.maxYears;
        if (overCap) continue;
        personaStats[i].eligible += 1;
        const m = matchJobToProfile(job.description || '', persona, kws);
        if (m.score > 0) {
          personaStats[i].matched += 1;
          const strong = m.score >= 4 || (m.score >= 3 && m.jdKeywordCount >= 4 && m.score / m.jdKeywordCount >= 0.5);
          if (strong) personaStats[i].strong += 1;
        }
      }
    }

    bRow.avgKeywords = Number((boardKwSum / jobs.length).toFixed(1));
    bRow.filterablePct = pct(bRow.filterable, bRow.jobs);
    byBoard.push(bRow);
  }

  byBoard.sort((a, b) => b.jobs - a.jobs);
  const sectorRows = [...bySector.values()]
    .map(s => ({
      ...s,
      filterablePct: pct(s.filterable, s.jobs),
      missPct: pct(s.unparsedMisses, s.jobs),
    }))
    .sort((a, b) => b.jobs - a.jobs);

  const topNonTechSkills = [...nonTechSkillCounts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      nonTechPct: pct(count, totals.nonTechJobs),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  const topMissingCatalogTerms = [...gapTermCounts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      techPct: pct(count, totals.techJobs),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 25);

  const topSkills = [...overallSkillCounts.entries()]
    .map(([name, count]) => ({ name, count, pct: pct(count, totals.totalJobs) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 25);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      ...totals,
      filterablePct: pct(totals.filterable, totals.totalJobs),
      reviewPct: pct(totals.review, totals.totalJobs),
      preferredPct: pct(totals.preferred, totals.totalJobs),
      nonePct: pct(totals.none, totals.totalJobs),
      unparsedMissCount: unparsedMisses.length,
      unparsedMissPct: pct(unparsedMisses.length, totals.totalJobs),
      suspiciousCount: suspiciousFilterables.length,
      avgKeywordsPerJob: totals.totalJobs ? Number((totals.totalKeywordHits / totals.totalJobs).toFixed(2)) : 0,
      techKeywordCoveragePct: pct(totals.techJobsWithKeywords, totals.techJobs),
      nonTechKeywordRatePct: pct(totals.nonTechJobsWithKeywords, totals.nonTechJobs),
      hiddenAt2Pct: pct(totals.hiddenAt2, totals.totalJobs),
      hiddenAt5Pct: pct(totals.hiddenAt5, totals.totalJobs),
      hiddenAt8Pct: pct(totals.hiddenAt8, totals.totalJobs),
    },
    bySector: sectorRows,
    byBoard,
    personaStats,
    topSkills,
    topNonTechSkills,
    topMissingCatalogTerms,
    suspiciousFilterables: suspiciousFilterables.slice(0, 80),
    unparsedMisses: unparsedMisses.slice(0, 120),
  };
}

export function renderBacktestMarkdown(report) {
  const s = report.summary;
  const lines = [
    '# AshbyFilter Multi-Company Backtest Report',
    '',
    `- **Generated:** ${report.generatedAt}`,
    `- **Scope:** **${s.boardsSucceeded} live Ashby boards** · **${s.totalJobs.toLocaleString()} public job postings**`,
    `- **YOE Extraction:** **${s.filterablePct}% filterable** (${s.filterable.toLocaleString()}) · ${s.reviewPct}% review (${s.review.toLocaleString()}) · ${s.preferredPct}% preferred (${s.preferred.toLocaleString()}) · ${s.nonePct}% unlisted (${s.none.toLocaleString()})`,
    `- **YOE Audit Health:** **${s.unparsedMissCount} unparsed year-qualification misses (${s.unparsedMissPct}%)** · **${s.suspiciousCount} suspicious filterable flags**`,
    `- **Simulated Cap Filtering:** ≤2 yrs hides **${s.hiddenAt2Pct}%** (${s.hiddenAt2.toLocaleString()}) · ≤5 yrs hides **${s.hiddenAt5Pct}%** (${s.hiddenAt5.toLocaleString()}) · ≤8 yrs hides **${s.hiddenAt8Pct}%** (${s.hiddenAt8.toLocaleString()})`,
    `- **Skill Matcher Coverage:** **${s.techKeywordCoveragePct}%** of technical roles matched ≥1 canonical keyword (avg **${s.avgKeywordsPerJob}** keywords/job overall)`,
    '',
    '## Breakdown by Sector',
    '',
    '| Sector | Boards | Jobs | Filterable | Review | Preferred | Unlisted | Unparsed Misses |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...report.bySector.map(
      r =>
        `| ${r.sector} | ${r.boards} | ${r.jobs} | ${r.filterable} (${r.filterablePct}%) | ${r.review} | ${r.preferred} | ${r.none} | ${r.unparsedMisses} (${r.missPct}%) |`,
    ),
    '',
    '## Reference Persona Match Funnel',
    '',
    '| Persona | YOE Cap | Eligible Roles | Matched (≥1 skill) | Strong Fit |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...report.personaStats.map(
      p => `| ${p.name} | ≤ ${p.maxYears} yrs | ${p.eligible.toLocaleString()} | ${p.matched.toLocaleString()} | ${p.strong.toLocaleString()} |`,
    ),
    '',
    '## Top 25 Boards by Volume',
    '',
    '| Company | Sector | Jobs | Filterable | Review | Preferred | Unparsed Misses | Avg Keywords |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...report.byBoard
      .slice(0, 25)
      .map(
        b =>
          `| ${b.name} | ${b.sector} | ${b.jobs} | ${b.filterable} (${b.filterablePct}%) | ${b.review} | ${b.preferred} | ${b.unparsedMisses} | ${b.avgKeywords} |`,
      ),
    '',
  ];

  if (report.topMissingCatalogTerms.length) {
    lines.push('## Highest-Demand Technical Terms Not Yet in SKILL_CATALOG', '');
    lines.push('| Term | Tech Roles Mentioning | % of Tech Roles |', '| --- | ---: | ---: |');
    for (const t of report.topMissingCatalogTerms.slice(0, 15)) {
      lines.push(`| ${t.name} | ${t.count} | ${t.techPct}% |`);
    }
    lines.push('');
  }

  if (report.topNonTechSkills.length) {
    lines.push('## Non-Technical Role Keyword Frequency (Noise Audit)', '');
    lines.push('| Skill | Non-Tech Role Hits | % of Non-Tech Roles |', '| --- | ---: | ---: |');
    for (const t of report.topNonTechSkills.slice(0, 12)) {
      lines.push(`| ${t.name} | ${t.count} | ${t.nonTechPct}% |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
