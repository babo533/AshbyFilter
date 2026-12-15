export const SKILLS_CATALOG_VERSION = '1.1.0';

export const SKILL_CATALOG = [
  // Languages
  { name: 'Python', category: 'Languages' },
  { name: 'TypeScript', category: 'Languages', aliases: [{ term: 'TS', caseSensitive: true }] },
  { name: 'JavaScript', category: 'Languages', aliases: [{ term: 'JS', caseSensitive: true }, { term: 'ES6', caseSensitive: true }] },
  {
    name: 'Go',
    category: 'Languages',
    customFlags: 'g',
    customPattern:
      '(?:(?<![A-Za-z0-9_+#.])(?:[Gg][Oo][Ll][Aa][Nn][Gg])(?![A-Za-z0-9_+#])|(?<=(?:\\b(?:in|using|with|like|including|writing|coding|languages?|backend|services?|stack|stacks|or|and)\\s+|[,/(&]\\s*))Go(?![ -][Tt]o\\b|-based\\b|\\s+(?:above|deep|fast|far|beyond|from|through|into|out|up|back|ahead|further|live|public|wrong|well|wild|big|all|on|in|for|with|without|against|around|over|under|after|before|home|forward|straight|directly|together|global|digital|mobile)\\b)(?![A-Za-z0-9_+#])|(?<![A-Za-z0-9_+#.])Go(?=(?:\\s*[,/)]|\\s+(?:and|or)\\s+(?:Python|Rust|TypeScript|JavaScript|Java|C\\+\\+|Kotlin|Ruby|Scala|Elixir|SQL)\\b|\\s+(?:programming|developer|engineer|services?|backend|microservices?|runtime|SDK|modules?|codebase)\\b)))',
  },
  { name: 'Rust', category: 'Languages' },
  { name: 'Java', category: 'Languages' },
  { name: 'C++', category: 'Languages' },
  { name: 'C#', category: 'Languages', aliases: ['C-Sharp'] },
  { name: 'Ruby', category: 'Languages' },
  { name: 'Swift', category: 'Languages' },
  { name: 'Kotlin', category: 'Languages' },
  { name: 'Scala', category: 'Languages' },
  { name: 'PHP', category: 'Languages' },
  { name: 'SQL', category: 'Languages', aliases: ['PostgreSQL/SQL', 'T-SQL'] },
  { name: 'HTML', category: 'Languages', aliases: ['HTML5'] },
  { name: 'CSS', category: 'Languages', aliases: ['CSS3', 'SCSS', 'Sass'] },
  { name: 'Bash', category: 'Languages', aliases: ['Shell scripting'] },
  { name: 'Solidity', category: 'Languages' },
  { name: 'Elixir', category: 'Languages' },
  { name: 'C', category: 'Languages', customPattern: '(?<![A-Za-z0-9_+#/.-])(?:C(?=/C\\+\\+|,\\s*(?:C\\+\\+|Python|Java|Go|Rust)\\b|\\s+and\\s+C\\b)|Embedded\\s+C\\b)' },
  { name: 'R', category: 'Languages', customPattern: '(?:\\bRStudio\\b|\\bR\\s+programming\\b|\\b(?:Python|SQL|SAS|Stata)[,/ ]+R\\b|\\bR[,/ ]+(?:Python|SQL|SAS|Stata)\\b)' },

  // Frameworks & UI
  { name: 'React', category: 'Frameworks & UI', customPattern: '(?<![A-Za-z0-9_+#.])React(?:\\.js|JS)?(?!\\s+Native\\b)(?![A-Za-z0-9_+#])' },
  { name: 'React Native', category: 'Frameworks & UI' },
  { name: 'Next.js', category: 'Frameworks & UI', aliases: ['NextJS'] },
  { name: 'Node.js', category: 'Frameworks & UI', aliases: ['NodeJS'] },
  { name: 'Express', category: 'Frameworks & UI', aliases: ['Express.js'] },
  { name: 'FastAPI', category: 'Frameworks & UI' },
  { name: 'Django', category: 'Frameworks & UI' },
  { name: 'Flask', category: 'Frameworks & UI' },
  { name: 'Ruby on Rails', category: 'Frameworks & UI', aliases: ['Rails'] },
  { name: 'Spring Boot', category: 'Frameworks & UI' },
  { name: '.NET', category: 'Frameworks & UI', aliases: ['ASP.NET'] },
  { name: 'Vue.js', category: 'Frameworks & UI', aliases: ['Vue'] },
  { name: 'Angular', category: 'Frameworks & UI' },
  { name: 'Svelte', category: 'Frameworks & UI', aliases: ['SvelteKit'] },
  { name: 'Tailwind CSS', category: 'Frameworks & UI', aliases: ['Tailwind'] },
  { name: 'GraphQL', category: 'Frameworks & UI' },
  { name: 'REST APIs', category: 'Frameworks & UI', aliases: ['RESTful APIs', 'REST API'] },
  { name: 'gRPC', category: 'Frameworks & UI' },
  { name: 'WebSockets', category: 'Frameworks & UI', aliases: ['WebSocket'] },
  { name: 'Electron', category: 'Frameworks & UI' },
  { name: 'Playwright', category: 'Frameworks & UI' },
  { name: 'Cypress', category: 'Frameworks & UI' },
  { name: 'Jest', category: 'Frameworks & UI' },
  { name: 'iOS', category: 'Frameworks & UI', caseSensitive: true, aliases: ['SwiftUI', 'UIKit'] },
  { name: 'Android', category: 'Frameworks & UI', aliases: ['Jetpack Compose'] },

  // Data & AI
  { name: 'PostgreSQL', category: 'Data & AI', aliases: ['Postgres'] },
  { name: 'MySQL', category: 'Data & AI' },
  { name: 'SQLite', category: 'Data & AI' },
  { name: 'MongoDB', category: 'Data & AI' },
  { name: 'Redis', category: 'Data & AI' },
  { name: 'Elasticsearch', category: 'Data & AI' },
  { name: 'ClickHouse', category: 'Data & AI' },
  { name: 'Snowflake', category: 'Data & AI' },
  { name: 'BigQuery', category: 'Data & AI' },
  { name: 'Databricks', category: 'Data & AI' },
  { name: 'dbt', category: 'Data & AI' },
  { name: 'Apache Spark', category: 'Data & AI', aliases: ['PySpark', 'Spark'] },
  { name: 'Apache Flink', category: 'Data & AI', aliases: ['Flink'] },
  {
    name: 'Apache Iceberg',
    category: 'Data & AI',
    customFlags: 'gi',
    customPattern: '(?<!\\btip\\s+of\\s+the\\s+)\\b(?:Apache\\s+)?Iceberg\\b',
  },
  { name: 'Kafka', category: 'Data & AI', aliases: ['Apache Kafka'] },
  { name: 'Airflow', category: 'Data & AI', aliases: ['Apache Airflow'] },
  { name: 'Machine Learning', category: 'Data & AI', aliases: [{ term: 'ML', caseSensitive: true }] },
  { name: 'Deep Learning', category: 'Data & AI' },
  { name: 'PyTorch', category: 'Data & AI' },
  { name: 'TensorFlow', category: 'Data & AI' },
  { name: 'JAX', category: 'Data & AI', caseSensitive: true },
  { name: 'scikit-learn', category: 'Data & AI', aliases: ['sklearn'] },
  { name: 'Pandas', category: 'Data & AI' },
  { name: 'NumPy', category: 'Data & AI' },
  { name: 'LLMs', category: 'Data & AI', aliases: ['LLM', 'Large Language Models', 'Large Language Model'] },
  { name: 'Generative AI', category: 'Data & AI', aliases: ['GenAI', 'Gen AI'] },
  { name: 'RAG', category: 'Data & AI', caseSensitive: true, aliases: ['Retrieval-Augmented Generation'] },
  { name: 'NLP', category: 'Data & AI', caseSensitive: true, aliases: ['Natural Language Processing'] },
  { name: 'Computer Vision', category: 'Data & AI' },
  { name: 'Voice AI', category: 'Data & AI', aliases: ['Text-to-Speech', 'Speech-to-Text', { term: 'TTS', caseSensitive: true }, { term: 'ASR', caseSensitive: true }] },
  { name: 'Reinforcement Learning', category: 'Data & AI', aliases: ['RLHF'] },
  { name: 'Post-training', category: 'Data & AI', aliases: ['Post training'] },
  { name: 'LLM Inference', category: 'Data & AI', aliases: ['Model Inference', 'GPU Inference', 'Inference Serving', 'Inference Engine', 'Inference Optimization', 'vLLM', 'SGLang', 'TensorRT', 'Triton'] },
  { name: 'Prompt Engineering', category: 'Data & AI' },
  { name: 'MCP', category: 'Data & AI', caseSensitive: true, aliases: ['Model Context Protocol'] },
  { name: 'Vector Databases', category: 'Data & AI', aliases: ['Pinecone', 'pgvector', 'Qdrant', 'Weaviate'] },
  { name: 'CUDA', category: 'Data & AI' },
  { name: 'NCCL', category: 'Data & AI', caseSensitive: true },
  { name: 'Slurm', category: 'Data & AI' },
  { name: 'LangChain', category: 'Data & AI' },
  { name: 'LangGraph', category: 'Data & AI' },
  {
    name: 'Agents',
    category: 'Data & AI',
    customFlags: 'gi',
    customPattern:
      '\\b(?:AI\\s+Agents?|Agentic(?:\\s+(?:AI|Systems?|Workflows?|Platforms?))?|LLM\\s+Agents?|Autonomous\\s+Agents?|Coding\\s+Agents?|Voice\\s+Agents?|Software\\s+Agents?|Multi[- ]Agent(?:s)?|Agent\\s+(?:Frameworks?|Orchestration|Architecture|Workflows?|Evals?|Evaluation|Platforms?|Runtime|SDKs?|Tooling|Development))\\b',
  },
  { name: 'Evals', category: 'Data & AI', aliases: ['LLM evaluation', 'Model evaluation'] },
  { name: 'Fine-tuning', category: 'Data & AI', aliases: ['Fine tuning'] },
  { name: 'Tableau', category: 'Data & AI' },
  { name: 'Looker', category: 'Data & AI' },
  { name: 'A/B Testing', category: 'Data & AI', aliases: ['Experimentation'] },

  // Cloud & Infra
  { name: 'AWS', category: 'Cloud & Infra', aliases: ['Amazon Web Services'] },
  { name: 'GCP', category: 'Cloud & Infra', aliases: ['Google Cloud', 'Google Cloud Platform'] },
  { name: 'Azure', category: 'Cloud & Infra', aliases: ['Microsoft Azure'] },
  { name: 'Docker', category: 'Cloud & Infra' },
  { name: 'Kubernetes', category: 'Cloud & Infra', aliases: ['K8s'] },
  {
    name: 'Helm',
    category: 'Cloud & Infra',
    customFlags: 'gi',
    customPattern: '(?<!\\b(?:at|take|taking|took|from)\\s+the\\s+)\\bHelm\\b',
  },
  { name: 'ArgoCD', category: 'Cloud & Infra', aliases: ['Argo CD'] },
  { name: 'Terraform', category: 'Cloud & Infra' },
  { name: 'Pulumi', category: 'Cloud & Infra' },
  { name: 'Ansible', category: 'Cloud & Infra' },
  {
    name: 'Temporal',
    category: 'Cloud & Infra',
    customFlags: 'g',
    customPattern:
      '(?:\\bTemporal\\.io\\b|\\bTemporal\\s+(?:workflows?|workers?|SDK|Cloud|Cluster|activities)\\b|(?<=\\b(?:like|using|with|including|such as|stack of)\\s+|[,/(&]\\s*)Temporal(?!\\s+(?:data|reasoning|dynamics|modeling|patterns?|locality|context|consistency|graphs?|series|features?|sequences?|resolution|scale|alignment|ordering|logic|structure)\\b)(?![A-Za-z0-9_+#])|\\bTemporal(?=(?:\\s*[,/)]|\\s+(?:or|and)\\s+(?:Airflow|Kafka|Celery|Kubernetes|Modal|Postgres|PostgreSQL|Redis|Go|Python|Inngest)\\b)))',
  },
  { name: 'Linux', category: 'Cloud & Infra' },
  { name: 'eBPF', category: 'Cloud & Infra' },
  { name: 'CI/CD', category: 'Cloud & Infra', aliases: ['GitHub Actions', 'CircleCI'] },
  { name: 'Git', category: 'Cloud & Infra' },
  { name: 'Microservices', category: 'Cloud & Infra' },
  { name: 'Distributed Systems', category: 'Cloud & Infra' },
  { name: 'Observability', category: 'Cloud & Infra', aliases: ['Datadog', 'Prometheus', 'Grafana', 'OpenTelemetry'] },
  {
    name: 'Security',
    category: 'Cloud & Infra',
    customFlags: 'gi',
    customPattern:
      '\\b(?:AppSec|Application Security|Cloud Security|InfoSec|Information Security|Cybersecurity|Cyber Security|Security Engineering|Security Engineer|Product Security|Infrastructure Security|Offensive Security|Zero Trust|Penetration Testing|Vulnerability Management|Threat Modeling|SIEM|IAM)\\b',
  },
  { name: 'OAuth', category: 'Cloud & Infra', aliases: ['SSO', 'SAML', 'JWT'] },
  { name: 'SOC 2', category: 'Cloud & Infra', aliases: ['SOC2', 'ISO 27001'] },
  { name: 'HIPAA', category: 'Cloud & Infra' },
  { name: 'GDPR', category: 'Cloud & Infra' },
  { name: 'FedRAMP', category: 'Cloud & Infra' },
  {
    name: 'Networking',
    category: 'Cloud & Infra',
    customFlags: 'gi',
    customPattern:
      '(?:(?<!\\b(?:professional|social|business|executive|career|alumni)\\s+)\\bNetworking\\b(?!\\s+(?:events?|opportunities|mixers?|groups?|skills?)\\b)|\\b(?:TCP/IP|DNS|HTTP/2|InfiniBand|RoCE|BGP)\\b)',
  },
  { name: 'Serverless', category: 'Cloud & Infra', aliases: ['AWS Lambda', 'Cloudflare Workers'] },
  { name: 'SRE', category: 'Cloud & Infra', caseSensitive: true, aliases: ['Site Reliability'] },

  // Product & Design
  { name: 'Figma', category: 'Product & Design' },
  { name: 'Design Systems', category: 'Product & Design', aliases: ['Design System'] },
  { name: 'Prototyping', category: 'Product & Design' },
  { name: 'User Research', category: 'Product & Design', aliases: ['UX Research'] },
  { name: 'UI/UX', category: 'Product & Design', aliases: ['UX Design', 'UI Design', 'Product Design'] },
  { name: 'Product Management', category: 'Product & Design', aliases: ['Product Strategy', 'Roadmapping'] },
  { name: 'Accessibility', category: 'Product & Design', aliases: ['WCAG', 'a11y'] },
  { name: 'Analytics', category: 'Product & Design', aliases: ['Product Analytics', 'Amplitude', 'Mixpanel'] },
  {
    name: 'Growth',
    category: 'Product & Design',
    customFlags: 'gi',
    customPattern:
      '\\b(?:Product-Led Growth|PLG|Growth Engineering|Growth Marketing|Growth Strategy|Growth Loops?|User Acquisition|Lifecycle Marketing|Conversion Rate Optimization|Funnel Optimization)\\b',
  },
  { name: 'Motion Design', category: 'Product & Design', aliases: ['After Effects'] },

  // GTM & Operations
  { name: 'Salesforce', category: 'GTM & Operations', aliases: ['SFDC'] },
  { name: 'HubSpot', category: 'GTM & Operations' },
  { name: 'RevOps', category: 'GTM & Operations', aliases: ['Revenue Operations'] },
  { name: 'Sales Operations', category: 'GTM & Operations', aliases: ['Sales Ops'] },
  { name: 'Customer Success', category: 'GTM & Operations', aliases: ['Account Management'] },
  { name: 'Solutions Engineering', category: 'GTM & Operations', aliases: ['Sales Engineering', 'Pre-Sales'] },
  { name: 'B2B SaaS', category: 'GTM & Operations', aliases: ['Enterprise SaaS'] },
  { name: 'Enterprise Sales', category: 'GTM & Operations', aliases: ['Full-Cycle Sales', 'Quota-Carrying'] },
  { name: 'Financial Modeling', category: 'GTM & Operations', aliases: ['FP&A'] },
  { name: 'Technical Writing', category: 'GTM & Operations', aliases: ['Technical Documentation', 'API Documentation', 'Developer Documentation'] },
  { name: 'Project Management', category: 'GTM & Operations', aliases: ['Program Management', 'Agile', 'Scrum'] },
  {
    name: 'Recruiting',
    category: 'GTM & Operations',
    customFlags: 'gi',
    customPattern:
      '\\b(?:Talent Acquisition|Technical Recruiting|Full-Cycle Recruiting|Executive Recruiting|Executive Search|Recruiting Coordinator|Recruiting Operations|Candidate Sourcing)\\b',
  },
  { name: 'SEO', category: 'GTM & Operations', caseSensitive: true },
  { name: 'Product Marketing', category: 'GTM & Operations', aliases: [{ term: 'PMM', caseSensitive: true }, 'Go-to-Market Strategy', 'GTM Strategy'] },
];

export const CURATED_QUICK_SKILLS = [
  'Python', 'TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js',
  'PostgreSQL', 'AWS', 'Docker', 'Kubernetes', 'LLMs', 'Figma',
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPattern(term, caseSensitive = false) {
  const escaped = escapeRegex(term);
  let prefix = '(?<![A-Za-z0-9_+#.])';
  if (term === '.NET') prefix = '(?<![A-Za-z0-9_+#])';
  const suffix = '(?![A-Za-z0-9_+#])';
  let guard = '';
  if (term === 'Go') guard = '(?![ -][Tt]o\\b|-based\\b)';
  return new RegExp(`${prefix}${escaped}${guard}${suffix}`, caseSensitive ? 'g' : 'gi');
}

const COMPILED_CATALOG = SKILL_CATALOG.map(entry => {
  const patterns = [];
  if (entry.customPattern) {
    patterns.push(new RegExp(entry.customPattern, entry.customFlags ?? 'g'));
  } else {
    patterns.push(buildPattern(entry.name, Boolean(entry.caseSensitive)));
    for (const alias of entry.aliases ?? []) {
      if (typeof alias === 'string') patterns.push(buildPattern(alias, Boolean(entry.caseSensitive)));
      else patterns.push(buildPattern(alias.term, Boolean(alias.caseSensitive)));
    }
  }
  return { ...entry, patterns };
});

const CATALOG_BY_LOWER = new Map(COMPILED_CATALOG.map(entry => [entry.name.toLowerCase(), entry]));

function countMatches(text, regex) {
  regex.lastIndex = 0;
  let count = 0;
  while (regex.exec(text) !== null) {
    count++;
    if (count >= 20) break;
  }
  return count;
}

function matchTagInText(tag, text) {
  const canonical = CATALOG_BY_LOWER.get(tag.toLowerCase());
  if (canonical) {
    return canonical.patterns.some(p => {
      p.lastIndex = 0;
      return p.test(text);
    });
  }
  const caseSensitive = tag.length <= 2 && tag === tag.toUpperCase();
  const re = buildPattern(tag, caseSensitive);
  return re.test(text);
}

const JD_BOILERPLATE_HEADING =
  /^(?:about (?!the role\b|this role\b|the job\b|you\b|the position\b|the opportunity\b|the team\b|(?:the\s+)?[a-z0-9 &'.-]{1,32}\s+team\b)[a-z0-9][a-z0-9 &'.-]{1,48}|who we are|who are we\??|about us|why (?:join\s+)?(?!this role\b)[a-z0-9 &'.-]{1,48}|company overview|our (?:story|mission|values|culture|vision|commitment)|perks(?:\s*(?:&|and)\s*benefits)?|benefits(?:\s*(?:&|and)\s*perks)?|full-time employees.*?perks|compensation(?:\s+philosophy)?|total rewards|what we offer|equal opportunity(?:\s*(?:&|and)\s*accommodations)?|eeo|diversity(?:\s*(?:&|and)\s*inclusion)?|privacy notice|candidate privacy|recruiting (?:notice|fraud|scams?)|recruitment fraud|how we hire|how (?:and where )?we work|interview process|referral instructions|other notices)\s*:?$/i;

const JD_ROLE_HEADING =
  /^(?:about (?:the role|this role|the job|the team|(?:the\s+)?[a-z0-9 &'.-]{1,32}\s+team)|the role|your role|the opportunity|role overview|role mission|job summary|why this role\??|why this team\??|responsibilities|key responsibilities|what you(?:'ll| will) (?:do|own|accomplish|build|achieve|work on)|in this role\b.*|as a [a-z0-9 /,&'-]{2,48} you will|what does success look like\??|requirements|required(?:\s+(?:qualifications|skills|experience|background))?|minimum(?:\s+(?:qualifications|requirements))?|basic(?:\s+(?:qualifications|requirements))?|essential(?:\s+(?:qualifications|requirements))?|qualifications|key qualifications|core requirements|what you(?:'ll| will)? bring|what you have|what you(?:'ll| will)? need|what we(?:'re| are) looking for|who you are|about you|your background(?:\s+looks something like this)?|your experience|skills(?:\s*(?:&|and)\s*experience)?|our ideal candidate(?:\s+will have)?|ideal candidate(?:\s+will have)?|exceptional candidates have demonstrated|what are the critical competencies\??|what makes you a great fit|you (?:may|might) be a good fit if(?:\s+you(?:\s+have)?)?|preferred(?:\s+(?:qualifications|skills|experience))?|nice[- ]to[- ]haves?|bonus(?:\s+points)?|even better(?:\s+if you have|\.{3})?)\s*:?$/i;

const JD_BOILERPLATE_LINE =
  /\b(?:equal opportunity employer|recruitment fraud|recruiting fraud|recruiting scams?|unsolicited resumes?|recruiting agenc(?:y|ies)|staffing agenc(?:y|ies)|reasonable accommodation|social security)\b/i;

export function stripJdBoilerplate(description) {
  const raw = String(description ?? '');
  if (!raw.trim()) return '';
  const kept = [];
  let ignoring = false;
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const headingCandidate = trimmed
      .replace(/^#+\s*/, '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[:.]+$/, '')
      .trim();
    if (headingCandidate.length > 0 && headingCandidate.length <= 75) {
      if (JD_ROLE_HEADING.test(headingCandidate)) {
        ignoring = false;
      } else if (JD_BOILERPLATE_HEADING.test(headingCandidate)) {
        ignoring = true;
        continue;
      }
    }
    if (ignoring) continue;
    if (JD_BOILERPLATE_LINE.test(trimmed)) continue;
    kept.push(rawLine);
  }
  const result = kept.join('\n').trim();
  return result.length >= 60 ? result : raw;
}

export function extractJobKeywords(description, { stripBoilerplate = true } = {}) {
  const raw = String(description ?? '');
  if (!raw) return [];
  const text = stripBoilerplate ? stripJdBoilerplate(raw) : raw;
  const found = [];
  for (const entry of COMPILED_CATALOG) {
    let total = 0;
    for (const p of entry.patterns) {
      total += countMatches(text, p);
    }
    if (total > 0) {
      found.push({ name: entry.name, category: entry.category, count: total });
    }
  }
  found.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return found;
}

function sanitizeTagList(list, maxLen) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const clean = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().replace(/\s+/g, ' ').slice(0, 48);
    if (!trimmed || /@/.test(trimmed) || /^https?:\/\//i.test(trimmed)) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= maxLen) break;
  }
  return clean;
}

export const SKILL_DOMAIN_GROUPS = [
  'Engineering & AI',
  'Product & Design',
  'GTM & Operations',
];

export function categoryToDomain(category) {
  if (
    category === 'Languages' ||
    category === 'Frameworks & UI' ||
    category === 'Data & AI' ||
    category === 'Cloud & Infra'
  ) {
    return 'Engineering & AI';
  }
  if (category === 'Product & Design') return 'Product & Design';
  if (category === 'GTM & Operations') return 'GTM & Operations';
  return 'Engineering & AI';
}

export function inferProfileDomain(rawProfile) {
  const profile = normalizeProfile(rawProfile);
  const allTags = [...profile.skills, ...profile.projectTags];
  if (!allTags.length) return 'All';
  const counts = new Map();
  for (const tag of allTags) {
    const entry = CATALOG_BY_LOWER.get(tag.toLowerCase());
    if (!entry) continue;
    const dom = categoryToDomain(entry.category);
    counts.set(dom, (counts.get(dom) ?? 0) + 1);
  }
  if (!counts.size) return 'Engineering & AI';
  let best = 'Engineering & AI';
  let bestCount = -1;
  for (const [dom, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      best = dom;
      bestCount = cnt;
    }
  }
  return best;
}

export const CURATED_TARGET_ROLES = [
  'Software Engineer',
  'Frontend',
  'Full Stack',
  'Backend',
  'Applied AI',
  'ML Engineer',
  'Data Engineer',
  'Product Manager',
  'Product Designer',
  'DevOps / SRE',
  'Security Engineer',
  'Solutions Engineer',
];

const TARGET_ROLE_PATTERNS = new Map([
  ['software engineer', /\b(?:software\s+engineer|swe\b|member\s+of\s+technical\s+staff|mts\b|software\s+developer)\b/i],
  ['frontend', /\b(?:front[- ]?end|ui\s+engineer|web\s+engineer)\b/i],
  ['full stack', /\b(?:full[- ]?stack|fullstack|product\s+engineer)\b/i],
  ['backend', /\b(?:back[- ]?end|distributed\s+systems|api\s+engineer|platform\s+engineer|systems\s+engineer)\b/i],
  ['applied ai', /\b(?:applied\s+ai|ai\s+engineer|llm\s+engineer|agentic|forward\s+deployed)\b/i],
  ['ml engineer', /\b(?:machine\s+learning|ml\s+engineer|research\s+engineer|research\s+scientist|post[- ]training)\b/i],
  ['data engineer', /\b(?:data\s+engineer|analytics\s+engineer|data\s+platform)\b/i],
  ['product manager', /\b(?:product\s+manag(?:er|ement)|\bpm\b)\b/i],
  ['product designer', /\b(?:product\s+design(?:er)?|ux\s+design(?:er)?|ui\/ux|design\s+engineer)\b/i],
  ['devops / sre', /\b(?:devops|sre\b|site\s+reliability|infrastructure\s+engineer|cloud\s+engineer|platform\s+infra)\b/i],
  ['security engineer', /\b(?:security\s+engineer|appsec|infosec|product\s+security|cloud\s+security)\b/i],
  ['solutions engineer', /\b(?:solutions?\s+engineer|sales\s+engineer|solutions?\s+architect|forward\s+deployed)\b/i],
]);

export function matchRoleTargets(title, department, targetRoles) {
  const roles = sanitizeTagList(targetRoles, 12);
  if (!roles.length) return { matchedRoles: [], roleMatched: false };
  const haystack = `${String(title ?? '')} ${String(department ?? '')}`.trim();
  if (!haystack) return { matchedRoles: [], roleMatched: false };
  const matchedRoles = [];
  for (const role of roles) {
    const known = TARGET_ROLE_PATTERNS.get(role.toLowerCase());
    if (known) {
      if (known.test(haystack)) matchedRoles.push(role);
    } else {
      const re = buildPattern(role, false);
      if (re.test(haystack)) matchedRoles.push(role);
    }
  }
  return { matchedRoles, roleMatched: matchedRoles.length > 0 };
}

export function inferTargetRolesFromResume(rawText, skills = []) {
  const text = String(rawText ?? '');
  const found = [];
  const add = role => {
    if (!found.includes(role) && found.length < 3) found.push(role);
  };
  const headerSlice = text.slice(0, 2200);
  const titleChecks = [
    ['Applied AI', /\b(?:applied\s+ai|ai\s+engineer|llm\s+engineer|agentic)\b/i],
    ['ML Engineer', /\b(?:machine\s+learning\s+engineer|ml\s+engineer|research\s+engineer|research\s+scientist)\b/i],
    ['Frontend', /\b(?:front[- ]?end\s+engineer|ui\s+engineer|front[- ]?end\s+developer)\b/i],
    ['Full Stack', /\b(?:full[- ]?stack\s+(?:software\s+)?engineer|product\s+engineer)\b/i],
    ['Backend', /\b(?:back[- ]?end\s+(?:software\s+)?engineer|distributed\s+systems|platform\s+engineer|systems\s+engineer)\b/i],
    ['Data Engineer', /\b(?:data\s+engineer|analytics\s+engineer)\b/i],
    ['Product Manager', /\b(?:product\s+manager|technical\s+product\s+manager)\b/i],
    ['Product Designer', /\b(?:product\s+designer|ux\s+designer|design\s+engineer)\b/i],
    ['DevOps / SRE', /\b(?:site\s+reliability|sre\b|devops\s+engineer|infrastructure\s+engineer)\b/i],
    ['Security Engineer', /\b(?:security\s+engineer|application\s+security|appsec)\b/i],
    ['Solutions Engineer', /\b(?:solutions?\s+engineer|sales\s+engineer|forward\s+deployed)\b/i],
    ['Software Engineer', /\b(?:software\s+engineer|software\s+developer)\b/i],
  ];
  for (const [label, re] of titleChecks) {
    if (re.test(headerSlice)) add(label);
  }
  if (!found.length && Array.isArray(skills) && skills.length) {
    const low = new Set(skills.map(s => String(s).toLowerCase()));
    if (low.has('pytorch') || low.has('llms') || low.has('rag') || low.has('fine-tuning')) add('Applied AI');
    if (low.has('react') || low.has('next.js') || low.has('vue.js')) add(low.has('node.js') || low.has('postgresql') ? 'Full Stack' : 'Frontend');
    if (low.has('go') || low.has('rust') || low.has('distributed systems') || low.has('kafka')) add('Backend');
    if (low.has('figma') || low.has('design systems') || low.has('ui/ux')) add('Product Designer');
    if (low.has('product management')) add('Product Manager');
    if (low.has('kubernetes') && low.has('terraform')) add('DevOps / SRE');
  }
  return found;
}

export const CURATED_LOCATIONS = [
  'Remote',
  'San Francisco',
  'New York',
  'Seattle',
  'Austin',
  'Boston',
  'Los Angeles',
  'Chicago',
  'Washington, DC',
  'London',
  'Toronto',
];

const LOCATION_ALIAS_PATTERNS = new Map([
  ['remote', /\b(?:remote|work\s+from\s+home|distributed|anywhere)\b/i],
  ['san francisco', /\b(?:san\s+francisco|sf\b|bay\s+area|palo\s+alto|mountain\s+view|menlo\s+park|san\s+mateo|redwood\s+city|sunnyvale|santa\s+clara|oakland)\b/i],
  ['new york', /\b(?:new\s+york|nyc\b|manhattan|brooklyn)\b/i],
  ['seattle', /\b(?:seattle|bellevue|redmond)\b/i],
  ['los angeles', /\b(?:los\s+angeles|\bla\b|santa\s+monica|culver\s+city|venice)\b/i],
  ['washington, dc', /\b(?:washington,?\s*d\.?c\.?|arlington|bethesda|mclean|tysons)\b/i],
  ['austin', /\baustin\b/i],
  ['boston', /\b(?:boston|cambridge,?\s*ma)\b/i],
  ['chicago', /\bchicago\b/i],
  ['london', /\blondon\b/i],
  ['toronto', /\btoronto\b/i],
]);

const VALID_WORK_MODES = new Set(['any', 'remote', 'hybrid', 'onsite']);

export function normalizeWorkMode(raw) {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[\s-]+/g, '') : 'any';
  return VALID_WORK_MODES.has(clean) ? clean : 'any';
}

export function matchJobLocation(
  jobLocation,
  preferredLocations = [],
  { secondaryLocations = [], isRemote = false, workplaceType = '', workMode = 'any' } = {},
) {
  const mode = normalizeWorkMode(workMode);
  const prefs = sanitizeTagList(preferredLocations, 12);
  const allLocs = [String(jobLocation ?? ''), ...(Array.isArray(secondaryLocations) ? secondaryLocations : [])]
    .map(s => String(s || '').trim())
    .filter(Boolean)
    .join(' | ');
  const modeHaystack = `${String(workplaceType || '')} ${allLocs}`;
  const remoteFlag = Boolean(isRemote || /\b(?:remote|distributed|anywhere)\b/i.test(modeHaystack));

  let workModeMatched = true;
  if (mode === 'remote') {
    workModeMatched = remoteFlag;
  } else if (mode === 'hybrid') {
    workModeMatched = /\bhybrid\b/i.test(modeHaystack);
  } else if (mode === 'onsite') {
    workModeMatched =
      /\b(?:on[- ]?site|in[- ]?office|in[- ]?person)\b/i.test(modeHaystack) ||
      (!remoteFlag && allLocs.length > 0);
  }

  if (!prefs.length) {
    return {
      locationMatched: true,
      matchedLocations: [],
      workModeMatched,
      isRemote: remoteFlag,
      passes: workModeMatched,
    };
  }

  const matchedLocations = [];
  for (const pref of prefs) {
    const low = pref.toLowerCase();
    if (low === 'remote') {
      if (remoteFlag) matchedLocations.push(pref);
      continue;
    }
    const aliasRe = LOCATION_ALIAS_PATTERNS.get(low);
    if (aliasRe) {
      if (aliasRe.test(allLocs)) matchedLocations.push(pref);
    } else if (allLocs) {
      const re = buildPattern(pref, false);
      if (re.test(allLocs)) matchedLocations.push(pref);
    }
  }
  const locationMatched = matchedLocations.length > 0;
  return {
    locationMatched,
    matchedLocations,
    workModeMatched,
    isRemote: remoteFlag,
    passes: workModeMatched && locationMatched,
  };
}

export function normalizeProfile(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const yearsRaw = src.professionalYears;
  const professionalYears =
    Number.isInteger(yearsRaw) && yearsRaw >= 0 && yearsRaw <= 99 ? yearsRaw : null;
  const skills = sanitizeTagList(src.skills, 100);
  const skillKeys = new Set(skills.map(s => s.toLowerCase()));
  const projectTags = sanitizeTagList(src.projectTags, 60).filter(
    tag => !skillKeys.has(tag.toLowerCase()),
  );
  const targetRoles = sanitizeTagList(src.targetRoles, 12);
  const preferredLocations = sanitizeTagList(src.preferredLocations, 12);
  const workMode = normalizeWorkMode(src.workMode);
  const updatedAt = typeof src.updatedAt === 'string' ? src.updatedAt : null;
  return {
    version: 1,
    updatedAt,
    professionalYears,
    skills,
    projectTags,
    targetRoles,
    preferredLocations,
    workMode,
  };
}

const SECTION_PATTERNS = [
  { name: 'projects', re: /^(?:projects?|personal projects?|selected projects?|academic projects?|side projects?|open[- ]source(?: work| contributions)?|portfolio)\s*:?$/i },
  { name: 'skills', re: /^(?:skills?|technical skills?|core skills?|technologies|tech stack|tools(?: & technologies)?|competencies|languages & frameworks)\s*:?$/i },
  { name: 'experience', re: /^(?:experience|work experience|professional experience|employment(?: history)?|career history|work history|internships?)\s*:?$/i },
  { name: 'education', re: /^(?:education|academic background|coursework|certifications?|awards?|publications?|volunteering|interests)\s*:?$/i },
];

const MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const DATE_RANGE_RE = new RegExp(
  '(?:(' + Object.keys(MONTHS).join('|') + ')\\.?\\s+|(0?[1-9]|1[0-2])/)?((?:19|20)\\d{2})\\s*(?:[-–—]|to)\\s*(?:(present|current|now)|(?:(' + Object.keys(MONTHS).join('|') + ')\\.?\\s+|(0?[1-9]|1[0-2])/)?((?:19|20)\\d{2}))',
  'gi',
);

function estimateExperienceYears(expText, nowYear = new Date().getFullYear(), nowMonth = new Date().getMonth()) {
  if (!expText) return null;
  const intervals = [];
  DATE_RANGE_RE.lastIndex = 0;
  let m;
  while ((m = DATE_RANGE_RE.exec(expText)) !== null) {
    const startYear = Number(m[3]);
    const startMonth = m[1] ? MONTHS[m[1].toLowerCase()] : (m[2] ? Number(m[2]) - 1 : 0);
    let endYear = nowYear;
    let endMonth = nowMonth;
    if (!m[4]) {
      endYear = Number(m[7]);
      endMonth = m[5] ? MONTHS[m[5].toLowerCase()] : (m[6] ? Number(m[6]) - 1 : 11);
    }
    if (startYear < 1980 || endYear > nowYear + 1 || endYear < startYear) continue;
    const startTotal = startYear * 12 + startMonth;
    const endTotal = Math.max(startTotal, endYear * 12 + endMonth);
    intervals.push([startTotal, endTotal]);
  }
  if (!intervals.length) return null;
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = intervals[i];
    if (cur[0] <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push(cur);
    }
  }
  const totalMonths = merged.reduce((sum, [s, e]) => sum + Math.max(1, e - s + 1), 0);
  const years = Math.round(totalMonths / 12);
  return Math.max(0, Math.min(50, years));
}

export function extractResumeDraft(rawText) {
  const capped = String(rawText ?? '').slice(0, 100_000);
  // Strip contact PII (emails, URLs, phone numbers) before keyword extraction
  const sanitized = capped
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ')
    .replace(/https?:\/\/\S+|www\.\S+|\b(?:linkedin|github)\.com\/\S+/gi, ' ')
    .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/g, ' ');

  const buckets = { summary: [], skills: [], experience: [], projects: [], education: [] };
  const sectionsFound = new Set();
  let currentSection = 'summary';

  for (const rawLine of sanitized.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let matchedSection = null;
    if (line.length <= 50) {
      for (const sec of SECTION_PATTERNS) {
        if (sec.re.test(line)) {
          matchedSection = sec.name;
          break;
        }
      }
    }
    if (matchedSection) {
      currentSection = matchedSection;
      sectionsFound.add(matchedSection);
      continue;
    }
    buckets[currentSection].push(line);
  }

  const projectText = buckets.projects.join('\n');
  const nonProjectText = [
    ...buckets.summary,
    ...buckets.skills,
    ...buckets.experience,
    ...buckets.education,
  ].join('\n');

  const projectFound = extractJobKeywords(projectText, { stripBoilerplate: false }).map(k => k.name);
  const nonProjectFound = extractJobKeywords(nonProjectText, { stripBoilerplate: false }).map(k => k.name);

  // If the user has an explicit Projects section, keep project-only keywords strictly in projectTags
  // (excluding skills already listed under Skills/Experience so chips never render twice).
  const skills = sanitizeTagList(
    nonProjectFound.length
      ? nonProjectFound
      : extractJobKeywords(sanitized, { stripBoilerplate: false }).map(k => k.name),
    60,
  );
  const skillKeys = new Set(skills.map(s => s.toLowerCase()));
  const projectTags = sanitizeTagList(projectFound, 40).filter(
    tag => !skillKeys.has(tag.toLowerCase()),
  );
  const suggestedYears = estimateExperienceYears(buckets.experience.join('\n'));
  const suggestedRoles = inferTargetRolesFromResume(
    [...buckets.summary, ...buckets.experience].join('\n') || sanitized,
    [...skills, ...projectTags],
  );
  const wordCount = sanitized.trim() ? sanitized.trim().split(/\s+/).length : 0;

  return {
    skills,
    projectTags,
    suggestedYears,
    suggestedRoles,
    stats: {
      wordCount,
      sectionsFound: [...sectionsFound],
    },
  };
}

export function matchJobToProfile(description, rawProfile, precomputedJdKeywords = null, jobMeta = null) {
  const profile = normalizeProfile(rawProfile);
  if (!profile.skills.length && !profile.projectTags.length && !profile.targetRoles.length) return null;

  const text = stripJdBoilerplate(description);
  const matchedSkills = [];
  for (const skill of profile.skills) {
    if (matchTagInText(skill, text)) matchedSkills.push(skill);
  }

  const matchedProjects = [];
  for (const tag of profile.projectTags) {
    if (matchTagInText(tag, text)) matchedProjects.push(tag);
  }

  const distinctSet = new Set();
  for (const s of matchedSkills) distinctSet.add(s.toLowerCase());
  for (const p of matchedProjects) distinctSet.add(p.toLowerCase());

  const totalSet = new Set();
  for (const s of profile.skills) totalSet.add(s.toLowerCase());
  for (const p of profile.projectTags) totalSet.add(p.toLowerCase());

  const jdKeywords = Array.isArray(precomputedJdKeywords)
    ? precomputedJdKeywords
    : extractJobKeywords(description);
  const missingKeywords = [];
  let jdMatchedCount = 0;
  for (const kw of jdKeywords) {
    if (totalSet.has(kw.name.toLowerCase())) {
      jdMatchedCount++;
    } else if (missingKeywords.length < 8) {
      missingKeywords.push(kw.name);
    }
  }

  const roleCheck =
    jobMeta && (jobMeta.title || jobMeta.department)
      ? matchRoleTargets(jobMeta.title, jobMeta.department, profile.targetRoles)
      : { matchedRoles: [], roleMatched: false };

  return {
    score: distinctSet.size,
    totalTags: totalSet.size,
    jdMatchedCount,
    jdKeywordCount: jdKeywords.length,
    jdCoveragePct: jdKeywords.length ? Math.round((jdMatchedCount / jdKeywords.length) * 100) : 0,
    matchedSkills,
    matchedProjects,
    missingKeywords,
    hasTargetRoles: profile.targetRoles.length > 0,
    roleMatched: roleCheck.roleMatched,
    matchedRoles: roleCheck.matchedRoles,
  };
}
