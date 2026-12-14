#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { fetchListedJobs } from '../src/providers/ashby.mjs';
import { BACKTEST_BOARDS } from './boards.mjs';
import { analyzeBacktest, renderBacktestMarkdown } from './backtest-core.mjs';

function parseArgs(argv) {
  const opts = {
    boards: null,
    sector: null,
    concurrency: 6,
    out: null,
    md: null,
    corpus: null,
    saveCorpus: null,
    showMisses: 15,
    showSuspicious: 15,
  };
  for (const arg of argv) {
    if (arg.startsWith('--boards=')) {
      opts.boards = arg
        .slice('--boards='.length)
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith('--sector=')) {
      opts.sector = arg.slice('--sector='.length).trim().toLowerCase();
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (Number.isInteger(n) && n >= 1 && n <= 16) opts.concurrency = n;
    } else if (arg.startsWith('--out=')) {
      opts.out = arg.slice('--out='.length).trim();
    } else if (arg.startsWith('--md=')) {
      opts.md = arg.slice('--md='.length).trim();
    } else if (arg.startsWith('--corpus=')) {
      opts.corpus = arg.slice('--corpus='.length).trim();
    } else if (arg.startsWith('--save-corpus=')) {
      opts.saveCorpus = arg.slice('--save-corpus='.length).trim();
    } else if (arg.startsWith('--misses=')) {
      const n = Number(arg.slice('--misses='.length));
      if (Number.isInteger(n) && n >= 0) opts.showMisses = n;
    } else if (arg.startsWith('--suspicious=')) {
      const n = Number(arg.slice('--suspicious='.length));
      if (Number.isInteger(n) && n >= 0) opts.showSuspicious = n;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let targets = [...BACKTEST_BOARDS];

  if (opts.boards) {
    const knownBySlug = new Map(BACKTEST_BOARDS.map(b => [b.slug.toLowerCase(), b]));
    targets = opts.boards.map(slug => knownBySlug.get(slug.toLowerCase()) || { slug, name: slug, sector: 'Custom' });
  } else if (opts.sector) {
    targets = targets.filter(b => b.sector.toLowerCase() === opts.sector);
  }

  const started = Date.now();
  let snapshots = [];
  const failures = [];

  if (opts.corpus) {
    const raw = await readFile(opts.corpus, 'utf8');
    snapshots = JSON.parse(raw);
    console.log(`Loaded saved corpus (${snapshots.length} boards) from ${opts.corpus}...`);
  } else {
    console.log(`Fetching ${targets.length} public Ashby boards (concurrency=${opts.concurrency})...`);
    const queue = [...targets];
    await Promise.all(
      Array.from({ length: Math.min(opts.concurrency, targets.length || 1) }, async () => {
        while (queue.length) {
          const board = queue.shift();
          if (!board) break;
          try {
            const jobs = await fetchListedJobs(board.slug);
            snapshots.push({ ...board, jobs });
          } catch (err) {
            failures.push({ slug: board.slug, error: String(err?.message || err) });
          }
        }
      }),
    );
    if (opts.saveCorpus) {
      await writeFile(opts.saveCorpus, JSON.stringify(snapshots), 'utf8');
      console.log(`Saved raw corpus snapshot -> ${opts.saveCorpus}`);
    }
  }

  const report = analyzeBacktest(snapshots);
  report.failures = failures;
  report.durationMs = Date.now() - started;

  const s = report.summary;
  console.log(`\nCompleted in ${(report.durationMs / 1000).toFixed(1)}s — ${s.boardsSucceeded}/${opts.corpus ? snapshots.length : targets.length} boards, ${s.totalJobs} live jobs (${failures.length} failed)`);
  console.log(`YOE: ${s.filterablePct}% filterable (${s.filterable}) | ${s.reviewPct}% review (${s.review}) | ${s.preferredPct}% preferred (${s.preferred}) | ${s.nonePct}% unlisted (${s.none})`);
  console.log(`Audit: ${s.unparsedMissCount} unparsed year misses (${s.unparsedMissPct}%) | ${s.suspiciousCount} suspicious filterables`);
  console.log(`Skills: ${s.techKeywordCoveragePct}% tech coverage | ${s.nonTechKeywordRatePct}% non-tech hit rate | avg ${s.avgKeywordsPerJob} kw/job`);

  if (opts.showSuspicious > 0 && report.suspiciousFilterables.length) {
    console.log(`\n--- Top Suspicious Filterables (${report.suspiciousFilterables.length}) ---`);
    for (const item of report.suspiciousFilterables.slice(0, opts.showSuspicious)) {
      console.log(`  [${item.board}] (${item.reason}, min=${item.minimum}) ${item.title} :: ${item.evidence}`);
    }
  }

  if (opts.showMisses > 0 && report.unparsedMisses.length) {
    console.log(`\n--- Sample Unparsed Year Qualifications (${report.unparsedMisses.length}) ---`);
    for (const item of report.unparsedMisses.slice(0, opts.showMisses)) {
      console.log(`  [${item.board}/${item.sector}] ${item.title} :: ${item.line}`);
    }
  }

  if (report.topMissingCatalogTerms.length) {
    console.log('\n--- Top Missing Technical Terms (Not in SKILL_CATALOG) ---');
    for (const t of report.topMissingCatalogTerms.slice(0, 15)) {
      console.log(`  ${t.name.padEnd(20)} ${String(t.count).padStart(4)} tech roles (${t.techPct}%)`);
    }
  }

  if (report.topNonTechSkills.length) {
    console.log('\n--- Top Non-Tech Role Skill Hits (Noise Check) ---');
    for (const t of report.topNonTechSkills.slice(0, 12)) {
      console.log(`  ${t.name.padEnd(20)} ${String(t.count).padStart(4)} non-tech roles (${t.nonTechPct}%)`);
    }
  }

  if (opts.out) {
    await writeFile(opts.out, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nWrote JSON report -> ${opts.out}`);
  }
  if (opts.md) {
    await writeFile(opts.md, renderBacktestMarkdown(report), 'utf8');
    console.log(`Wrote Markdown report -> ${opts.md}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
