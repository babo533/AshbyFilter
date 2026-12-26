#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  discoverFromCuratedSeeds,
  discoverFromHnAlgolia,
  discoverFromUserInputs,
  discoverFromYcHiring,
  mergeCandidates,
} from '../discovery/sources.mjs';
import { validateBoardsBatch } from '../discovery/validator.mjs';
import {
  isRecordFresh,
  loadRegistry,
  rankBoards,
  saveRegistry,
  upsertBoardRecords,
} from '../discovery/registry.mjs';

const USAGE = `Usage: node src/cli/discover.mjs [options]

Options:
  --sources <list>        Comma-separated sources: hn,yc,seeds (default: hn,yc,seeds)
  --urls-file <path>      Optional text/CSV file of custom URLs, company names, or slugs
  --registry <path>       Registry JSON path (default: .ashbyfilter/board-registry.json)
  --max-yc <n>            Max YC hiring companies to probe (default: 200)
  --hn-pages <n>          Max HN Algolia pages per pass (default: 5)
  --concurrency <n>       Worker concurrency, capped at 10 (default: 6)
  --min-entry-level <n>   Minimum entryLevelJobCount filter for output (default: 0)
  --role-families <list>  Optional comma-separated role families filter
  --top <n>               Number of ranked boards to print (default: 30)
  --force                 Re-validate fresh cached boards
  --json                  Output JSON instead of text table
  --help                  Show this help message
`;

export async function runDiscoveryCli(argv = process.argv.slice(2), deps = {}) {
  const { values } = parseArgs({
    args: argv,
    options: {
      sources: { type: 'string', default: 'hn,yc,seeds' },
      'urls-file': { type: 'string' },
      registry: { type: 'string', default: '.ashbyfilter/board-registry.json' },
      'max-yc': { type: 'string', default: '200' },
      'hn-pages': { type: 'string', default: '5' },
      concurrency: { type: 'string', default: '6' },
      'min-entry-level': { type: 'string', default: '0' },
      'role-families': { type: 'string' },
      top: { type: 'string', default: '30' },
      force: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (values.help) {
    return { exitCode: 0, stdout: USAGE };
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const warnings = [];
  const onWarning = msg => warnings.push(msg);

  const sourceTokens = new Set(
    String(values.sources ?? '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean),
  );

  const lists = [];
  if (sourceTokens.has('hn') || sourceTokens.has('hn_algolia')) {
    lists.push(
      await discoverFromHnAlgolia({
        fetchImpl,
        maxPages: Number(values['hn-pages']) || 5,
        onWarning,
      }),
    );
  }
  if (sourceTokens.has('yc') || sourceTokens.has('yc_hiring')) {
    lists.push(
      await discoverFromYcHiring({
        fetchImpl,
        maxCompanies: Number(values['max-yc']) || 200,
        onWarning,
      }),
    );
  }
  if (sourceTokens.has('seeds') || sourceTokens.has('curated_seed')) {
    lists.push(discoverFromCuratedSeeds());
  }
  if (values['urls-file']) {
    const raw = await fs.readFile(values['urls-file'], 'utf8');
    lists.push(discoverFromUserInputs(raw));
  }

  const merged = mergeCandidates(lists);
  let registry = await loadRegistry(values.registry);

  const toValidate = [];
  const skippedFresh = [];
  const cachedUpdates = [];
  const nowMs = Date.now();
  for (const candidate of merged) {
    const existing = registry.boards[candidate.slug];
    if (!values.force && isRecordFresh(existing, nowMs)) {
      skippedFresh.push(candidate.slug);
      cachedUpdates.push({
        ...existing,
        companyName: existing.companyName ?? candidate.companyName,
        website: existing.website ?? candidate.website,
        discoverySources: candidate.discoverySources,
        sourceMeta: candidate.sourceMeta,
      });
    } else {
      toValidate.push(candidate);
    }
  }
  if (cachedUpdates.length > 0) {
    registry = upsertBoardRecords(registry, cachedUpdates);
  }

  const validated = await validateBoardsBatch(toValidate, {
    fetchImpl,
    concurrency: Number(values.concurrency) || 6,
    minDelayMs: deps.minDelayMs ?? 100,
  });

  registry = upsertBoardRecords(registry, validated.map(v => v.record));
  await saveRegistry(values.registry, registry);

  const roleFamilies = values['role-families']
    ? values['role-families'].split(',').map(s => s.trim()).filter(Boolean)
    : [];

  const ranked = rankBoards(registry, {
    status: ['active'],
    minJobs: 1,
    minEntryLevelJobs: Number(values['min-entry-level']) || 0,
    roleFamilies,
    limit: Number(values.top) || 30,
  });

  const activeBySource = { hn_algolia: 0, yc_hiring: 0, curated_seed: 0, user_list: 0 };
  let totalActive = 0;
  for (const board of Object.values(registry.boards)) {
    if (board.status !== 'active') continue;
    totalActive += 1;
    for (const src of board.discoverySources ?? []) {
      if (Object.hasOwn(activeBySource, src)) activeBySource[src] += 1;
    }
  }

  const summary = {
    registryPath: values.registry,
    discoveredCandidates: merged.length,
    probedNow: toValidate.length,
    reusedFromCache: skippedFresh.length,
    totalActiveBoards: totalActive,
    activeBySource,
    warnings,
    topBoards: ranked,
  };

  if (values.json) {
    return { exitCode: 0, stdout: JSON.stringify(summary, null, 2) + '\n', summary };
  }

  const lines = [
    `AshbyFilter Discovery Summary`,
    `Registry: ${values.registry}`,
    `Candidates: ${merged.length} | Probed: ${toValidate.length} | Cached (fresh): ${skippedFresh.length}`,
    `Active boards: ${totalActive} (HN: ${activeBySource.hn_algolia}, YC: ${activeBySource.yc_hiring}, Seeds: ${activeBySource.curated_seed}, User: ${activeBySource.user_list})`,
    '',
    `Top ${ranked.length} Active Boards (ranked by entry-level availability):`,
    'Slug | Entry-Level | Total | Remote | Sources | Sample Entry Titles',
    '---|---|---|---|---|---',
    ...ranked.map(b =>
      `${b.slug} | ${b.entryLevelJobCount} | ${b.jobCount} | ${b.remoteCount} | ${(b.discoverySources ?? []).join(',')} | ${(b.sampleEntryLevelTitles ?? []).slice(0, 2).join('; ')}`,
    ),
  ];
  if (warnings.length > 0) {
    lines.push('', `Warnings (${warnings.length}):`, ...warnings.map(w => `- ${w}`));
  }

  return { exitCode: 0, stdout: lines.join('\n') + '\n', summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runDiscoveryCli()
    .then(res => {
      process.stdout.write(res.stdout);
      process.exitCode = res.exitCode;
    })
    .catch(error => {
      process.stderr.write(`Error: ${error?.message ?? error}\n`);
      process.exitCode = 1;
    });
}
