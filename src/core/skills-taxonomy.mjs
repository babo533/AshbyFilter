export const SKILL_TAXONOMY_VERSION = '1.0.0';

const SKILL_DEFINITIONS = [
  // Programming Languages
  { canonical: 'JavaScript', aliases: ['javascript', 'js', 'ecmascript', 'es6'] },
  { canonical: 'TypeScript', aliases: ['typescript', 'ts'] },
  { canonical: 'Python', aliases: ['python', 'python3'] },
  { canonical: 'Java', aliases: ['java'] },
  { canonical: 'C++', aliases: ['c++', 'cpp'] },
  { canonical: 'C#', aliases: ['c#', 'csharp'] },
  { canonical: 'C', aliases: ['c language'], caseSensitiveAliases: ['C'] },
  { canonical: 'Go', aliases: ['golang'], caseSensitiveAliases: ['Go'] },
  { canonical: 'Rust', aliases: ['rust', 'rustlang'] },
  { canonical: 'Swift', aliases: ['swift'] },
  { canonical: 'SwiftUI', aliases: ['swiftui'] },
  { canonical: 'Kotlin', aliases: ['kotlin'] },
  { canonical: 'Ruby', aliases: ['ruby', 'ruby on rails', 'rails'] },
  { canonical: 'PHP', aliases: ['php'] },
  { canonical: 'Scala', aliases: ['scala'] },
  { canonical: 'SQL', aliases: ['sql', 't-sql', 'pl/sql'] },
  { canonical: 'HTML/CSS', aliases: ['html/css', 'html5', 'css3', 'html', 'css'] },
  { canonical: 'Bash', aliases: ['bash', 'shell scripting'] },

  // Frontend & Mobile
  { canonical: 'React', aliases: ['react', 'reactjs', 'react.js'] },
  { canonical: 'React Native', aliases: ['react native'] },
  { canonical: 'Next.js', aliases: ['next.js', 'nextjs'] },
  { canonical: 'Vue.js', aliases: ['vue.js', 'vuejs', 'vue'] },
  { canonical: 'Angular', aliases: ['angular', 'angularjs'] },
  { canonical: 'Tailwind CSS', aliases: ['tailwind', 'tailwindcss', 'tailwind css'] },
  { canonical: 'iOS', aliases: ['ios', 'uikit', 'xcode'] },
  { canonical: 'Android', aliases: ['android', 'jetpack compose'] },

  // Backend, APIs & Systems
  { canonical: 'Node.js', aliases: ['node.js', 'nodejs'] },
  { canonical: 'Express', aliases: ['express.js', 'expressjs'] },
  { canonical: 'FastAPI', aliases: ['fastapi'] },
  { canonical: 'Django', aliases: ['django'] },
  { canonical: 'Flask', aliases: ['flask'] },
  { canonical: 'Spring Boot', aliases: ['spring boot', 'springboot'] },
  { canonical: '.NET', aliases: ['.net', 'asp.net', 'dotnet'] },
  { canonical: 'REST APIs', aliases: ['rest apis', 'rest api', 'restful', 'restful apis'] },
  { canonical: 'GraphQL', aliases: ['graphql'] },
  { canonical: 'gRPC', aliases: ['grpc'] },
  { canonical: 'WebSockets', aliases: ['websockets', 'websocket'] },
  { canonical: 'Microservices', aliases: ['microservices', 'distributed systems'] },

  // Databases & Data Engineering
  { canonical: 'PostgreSQL', aliases: ['postgresql', 'postgres', 'psql'] },
  { canonical: 'MySQL', aliases: ['mysql'] },
  { canonical: 'MongoDB', aliases: ['mongodb', 'mongo'] },
  { canonical: 'Redis', aliases: ['redis'] },
  { canonical: 'NoSQL', aliases: ['nosql', 'dynamodb', 'cassandra', 'firestore'] },
  { canonical: 'Supabase', aliases: ['supabase'] },
  { canonical: 'Firebase', aliases: ['firebase'] },
  { canonical: 'Snowflake', aliases: ['snowflake'] },
  { canonical: 'BigQuery', aliases: ['bigquery'] },
  { canonical: 'Databricks', aliases: ['databricks'] },
  { canonical: 'Spark', aliases: ['apache spark', 'pyspark', 'spark'] },
  { canonical: 'Kafka', aliases: ['apache kafka', 'kafka'] },
  { canonical: 'Airflow', aliases: ['apache airflow', 'airflow'] },
  { canonical: 'dbt', aliases: ['dbt'] },
  { canonical: 'ETL', aliases: ['etl', 'elt', 'data pipelines', 'data pipeline'] },

  // Cloud, DevOps & Infra
  { canonical: 'AWS', aliases: ['aws', 'amazon web services'] },
  { canonical: 'GCP', aliases: ['gcp', 'google cloud', 'google cloud platform'] },
  { canonical: 'Azure', aliases: ['azure', 'microsoft azure'] },
  { canonical: 'Docker', aliases: ['docker', 'containers', 'containerization'] },
  { canonical: 'Kubernetes', aliases: ['kubernetes', 'k8s'] },
  { canonical: 'Terraform', aliases: ['terraform'] },
  { canonical: 'CI/CD', aliases: ['ci/cd', 'github actions', 'jenkins', 'circleci'] },
  { canonical: 'Linux', aliases: ['linux', 'unix'] },
  { canonical: 'Git', aliases: ['git', 'github', 'gitlab'] },
  { canonical: 'Observability', aliases: ['datadog', 'prometheus', 'grafana', 'opentelemetry', 'observability'] },

  // AI / ML / Data Science
  { canonical: 'LLMs', aliases: ['llms', 'llm', 'large language models', 'large language model', 'generative ai', 'genai'] },
  { canonical: 'AI Agents', aliases: ['ai agents', 'agentic', 'agentic workflows', 'multi-agent'] },
  { canonical: 'RAG', aliases: ['retrieval augmented generation', 'retrieval-augmented generation'], caseSensitiveAliases: ['RAG'] },
  { canonical: 'Machine Learning', aliases: ['machine learning'], caseSensitiveAliases: ['ML'] },
  { canonical: 'PyTorch', aliases: ['pytorch'] },
  { canonical: 'TensorFlow', aliases: ['tensorflow'] },
  { canonical: 'Scikit-learn', aliases: ['scikit-learn', 'sklearn'] },
  { canonical: 'Pandas', aliases: ['pandas'] },
  { canonical: 'NumPy', aliases: ['numpy'] },
  { canonical: 'NLP', aliases: ['natural language processing'], caseSensitiveAliases: ['NLP'] },
  { canonical: 'Prompt Engineering', aliases: ['prompt engineering', 'evals', 'llm evaluation'] },

  // Security & Risk
  { canonical: 'Cybersecurity', aliases: ['cybersecurity', 'infosec', 'application security', 'appsec'] },
  { canonical: 'OAuth', aliases: ['oauth', 'oauth2', 'oidc', 'sso', 'saml'] },
  { canonical: 'IAM', aliases: ['identity and access management'], caseSensitiveAliases: ['IAM'] },
  { canonical: 'SOC 2', aliases: ['soc 2', 'soc2', 'iso 27001', 'compliance'] },
  { canonical: 'AML', aliases: ['anti-money laundering', 'kyc', 'fraud detection'], caseSensitiveAliases: ['AML'] },

  // Product, Design & Analytics
  { canonical: 'Product Management', aliases: ['product management', 'product manager', 'associate product manager'], caseSensitiveAliases: ['PM', 'APM'] },
  { canonical: 'Product Strategy', aliases: ['product strategy', 'product vision'] },
  { canonical: 'Roadmapping', aliases: ['roadmapping', 'product roadmap', 'roadmap'] },
  { canonical: 'PRDs', aliases: ['product requirements', 'product specs'], caseSensitiveAliases: ['PRD', 'PRDs'] },
  { canonical: 'A/B Testing', aliases: ['a/b testing', 'ab testing', 'experimentation', 'split testing'] },
  { canonical: 'User Research', aliases: ['user research', 'customer discovery', 'user interviews', 'usability testing'] },
  { canonical: 'Product Analytics', aliases: ['product analytics', 'funnel analysis', 'cohort analysis', 'retention analysis'] },
  { canonical: 'Amplitude', aliases: ['amplitude'] },
  { canonical: 'Mixpanel', aliases: ['mixpanel'] },
  { canonical: 'Looker', aliases: ['looker'] },
  { canonical: 'Tableau', aliases: ['tableau'] },
  { canonical: 'PostHog', aliases: ['posthog'] },
  { canonical: 'Figma', aliases: ['figma'] },
  { canonical: 'UI/UX', aliases: ['ui/ux', 'ux design', 'ui design', 'wireframing', 'prototyping'] },
  { canonical: 'Jira', aliases: ['jira'] },
  { canonical: 'Linear', aliases: ['linear'] },
  { canonical: 'Agile', aliases: ['agile', 'scrum', 'kanban', 'sprint planning'] },
  { canonical: 'Go-to-Market', aliases: ['go-to-market', 'product launch'], caseSensitiveAliases: ['GTM'] },
  { canonical: 'Stakeholder Management', aliases: ['stakeholder management', 'cross-functional'] },
  { canonical: 'Excel', aliases: ['excel', 'financial modeling', 'spreadsheets'] },
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildAliasRegex(alias, caseSensitive = false) {
  const escaped = escapeRegex(alias);
  const startsWithDot = alias.startsWith('.');
  const left = startsWithDot ? '(?<![A-Za-z0-9_])' : '(?<![A-Za-z0-9_.])';
  const endsWord = /[A-Za-z0-9]$/.test(alias);
  const right = endsWord ? '(?![A-Za-z0-9_+#]|\\.[A-Za-z0-9])' : '(?![A-Za-z0-9_])';
  // Extra guard for single-letter/short ambiguous symbols like "C" or "Go"
  if (alias === 'C') {
    return new RegExp('(?<![A-Za-z0-9_./])C(?![A-Za-z0-9_+#]|\\.[A-Za-z0-9])', '');
  }
  if (alias === 'Go') {
    return new RegExp(
      '(?<![A-Za-z0-9_.])Go(?=\\s*[,/;.)\\]]|\\s+(?:or|and|with|backend|services?|microservices?|engineer|developer)\\b)',
      '',
    );
  }
  return new RegExp(`${left}${escaped}${right}`, caseSensitive ? '' : 'i');
}

const ALIAS_TO_CANONICAL = new Map();
const COMPILED_SKILLS = [];
const SKILL_BY_CANONICAL_LOWER = new Map();

for (const def of SKILL_DEFINITIONS) {
  const regexes = [];
  for (const alias of def.aliases ?? []) {
    ALIAS_TO_CANONICAL.set(alias.toLowerCase(), def.canonical);
    regexes.push(buildAliasRegex(alias, false));
  }
  for (const alias of def.caseSensitiveAliases ?? []) {
    ALIAS_TO_CANONICAL.set(alias.toLowerCase(), def.canonical);
    regexes.push(buildAliasRegex(alias, true));
  }
  ALIAS_TO_CANONICAL.set(def.canonical.toLowerCase(), def.canonical);
  const compiled = { canonical: def.canonical, regexes };
  COMPILED_SKILLS.push(compiled);
  SKILL_BY_CANONICAL_LOWER.set(def.canonical.toLowerCase(), compiled);
}

export const CANONICAL_SKILLS = Object.freeze(SKILL_DEFINITIONS.map(def => def.canonical));

export function normalizeSkill(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  return ALIAS_TO_CANONICAL.get(trimmed.toLowerCase()) ?? trimmed;
}

export function extractCanonicalSkills(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const found = [];
  for (const skill of COMPILED_SKILLS) {
    if (skill.regexes.some(rx => rx.test(text))) {
      found.push(skill.canonical);
    }
  }
  return found;
}

export function matchesSkillTerm(text, term) {
  if (typeof text !== 'string' || !text || typeof term !== 'string' || !term.trim()) return false;
  const normalized = normalizeSkill(term);
  const compiled = SKILL_BY_CANONICAL_LOWER.get(normalized.toLowerCase());
  if (compiled) {
    return compiled.regexes.some(rx => rx.test(text));
  }
  const customRx = buildAliasRegex(term.trim(), false);
  return customRx.test(text);
}
