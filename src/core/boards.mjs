/**
 * Curated directory of 67 live public Ashby job boards spanning 6 industry verticals
 * (~5,500+ public roles). Shared between the extension Studio scanner and the CLI backtest.
 */
export const ASHBY_DIRECTORY_BOARDS = Object.freeze([
  // AI & Foundation Models (22)
  { slug: 'openai', name: 'OpenAI', sector: 'AI' },
  { slug: 'harvey', name: 'Harvey', sector: 'AI' },
  { slug: 'crusoe', name: 'Crusoe', sector: 'AI' },
  { slug: 'Sierra', name: 'Sierra', sector: 'AI' },
  { slug: 'cognition', name: 'Cognition', sector: 'AI' },
  { slug: 'perplexity', name: 'Perplexity', sector: 'AI' },
  { slug: 'cohere', name: 'Cohere', sector: 'AI' },
  { slug: 'lambda', name: 'Lambda', sector: 'AI' },
  { slug: 'baseten', name: 'Baseten', sector: 'AI' },
  { slug: 'langchain', name: 'LangChain', sector: 'AI' },
  { slug: 'fireworks', name: 'Fireworks AI', sector: 'AI' },
  { slug: 'mercor', name: 'Mercor', sector: 'AI' },
  { slug: 'decagon', name: 'Decagon', sector: 'AI' },
  { slug: 'elevenlabs', name: 'ElevenLabs', sector: 'AI' },
  { slug: 'modal', name: 'Modal', sector: 'AI' },
  { slug: 'writer', name: 'Writer', sector: 'AI' },
  { slug: 'suno', name: 'Suno', sector: 'AI' },
  { slug: 'deepgram', name: 'Deepgram', sector: 'AI' },
  { slug: 'braintrust', name: 'Braintrust', sector: 'AI' },
  { slug: 'pika', name: 'Pika', sector: 'AI' },
  { slug: 'character', name: 'Character.AI', sector: 'AI' },
  { slug: 'pinecone', name: 'Pinecone', sector: 'AI' },

  // DevTools & Data Infrastructure (15)
  { slug: 'snowflake', name: 'Snowflake', sector: 'DevTools' },
  { slug: 'clickhouse', name: 'ClickHouse', sector: 'DevTools' },
  { slug: 'temporal', name: 'Temporal', sector: 'DevTools' },
  { slug: 'supabase', name: 'Supabase', sector: 'DevTools' },
  { slug: 'ashby', name: 'Ashby', sector: 'DevTools' },
  { slug: 'render', name: 'Render', sector: 'DevTools' },
  { slug: 'replit', name: 'Replit', sector: 'DevTools' },
  { slug: 'linear', name: 'Linear', sector: 'DevTools' },
  { slug: 'workos', name: 'WorkOS', sector: 'DevTools' },
  { slug: 'warp', name: 'Warp', sector: 'DevTools' },
  { slug: 'posthog', name: 'PostHog', sector: 'DevTools' },
  { slug: 'railway', name: 'Railway', sector: 'DevTools' },
  { slug: 'motherduck', name: 'MotherDuck', sector: 'DevTools' },
  { slug: 'resend', name: 'Resend', sector: 'DevTools' },
  { slug: 'mintlify', name: 'Mintlify', sector: 'DevTools' },

  // Enterprise SaaS & Security (9)
  { slug: 'notion', name: 'Notion', sector: 'Enterprise' },
  { slug: 'vanta', name: 'Vanta', sector: 'Enterprise' },
  { slug: 'hex', name: 'Hex', sector: 'Enterprise' },
  { slug: 'snyk', name: 'Snyk', sector: 'Enterprise' },
  { slug: 'omni', name: 'Omni', sector: 'Enterprise' },
  { slug: 'attio', name: 'Attio', sector: 'Enterprise' },
  { slug: 'semgrep', name: 'Semgrep', sector: 'Enterprise' },
  { slug: 'miro', name: 'Miro', sector: 'Enterprise' },
  { slug: 'drata', name: 'Drata', sector: 'Enterprise' },

  // Fintech & Payments (7)
  { slug: 'ramp', name: 'Ramp', sector: 'Fintech' },
  { slug: 'plaid', name: 'Plaid', sector: 'Fintech' },
  { slug: 'zip', name: 'Zip', sector: 'Fintech' },
  { slug: 'sardine', name: 'Sardine', sector: 'Fintech' },
  { slug: 'column', name: 'Column', sector: 'Fintech' },
  { slug: 'phantom', name: 'Phantom', sector: 'Fintech' },
  { slug: 'fin', name: 'Fin', sector: 'Fintech' },

  // Consumer & Media (7)
  { slug: 'whoop', name: 'WHOOP', sector: 'Consumer' },
  { slug: 'kalshi', name: 'Kalshi', sector: 'Consumer' },
  { slug: 'polymarket', name: 'Polymarket', sector: 'Consumer' },
  { slug: 'strava', name: 'Strava', sector: 'Consumer' },
  { slug: 'substack', name: 'Substack', sector: 'Consumer' },
  { slug: 'patreon', name: 'Patreon', sector: 'Consumer' },
  { slug: 'deliveroo', name: 'Deliveroo', sector: 'Consumer' },

  // Frontier: Healthcare AI, Bio, Climate & Aerospace (7)
  { slug: 'commure', name: 'Commure', sector: 'Frontier' },
  { slug: 'benchling', name: 'Benchling', sector: 'Frontier' },
  { slug: 'watershed', name: 'Watershed', sector: 'Frontier' },
  { slug: 'abridge', name: 'Abridge', sector: 'Frontier' },
  { slug: 'insitro', name: 'insitro', sector: 'Frontier' },
  { slug: 'boom', name: 'Boom Supersonic', sector: 'Frontier' },
  { slug: 'worldlabs', name: 'World Labs', sector: 'Frontier' },
]);

export const ASHBY_SECTORS = Object.freeze([
  'AI',
  'DevTools',
  'Enterprise',
  'Fintech',
  'Consumer',
  'Frontier',
]);

export const ASHBY_BOARD_NAME_BY_KEY = new Map(
  ASHBY_DIRECTORY_BOARDS.map(b => [b.slug.toLowerCase(), b.name]),
);
