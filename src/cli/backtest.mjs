#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runBacktest } from '../backtest/runner.mjs';
import { formatBenchmarkMarkdown, scrubContactPii, writeBenchmarkReports } from '../backtest/report.mjs';

const USAGE = `Usage: node src/cli/backtest.mjs [options]

Options:
  --mode <offline|live>          Execution mode (default: offline)
  --offline-fixture <path>       Offline fixture JSON path (default: tests/fixtures/backtest/offline-fixture.json)
  --audit-corpus <path>          Labeled >=100 audit corpus JSON (default: tests/fixtures/backtest/labeled-audit-100.json)
  --registry <path>              Discovery registry path (default: .ashbyfilter/board-registry.json)
  --boards <list>                Comma-separated Ashby board slugs (live mode)
  --discover                     Run live discovery sweep (HN + YC + seeds)
  --max-boards <n>               Max active boards to evaluate in live mode (default: 30)
  --concurrency <n>              Validation concurrency <= 10 (default: 6)
  --resume <track=path>          Repeatable multi-track resume input (e.g. --resume product=/path/a.pdf --resume swe=/path/b.pdf)
  --confirmed-years <n>          Override confirmed full-time professional years
  --entry-level-only             Enable entry-level preset filter
  --work-modes <list>            Comma-separated work modes (remote,hybrid,onsite)
  --location <query>             Location query filter
  --role-families <list>         Comma-separated role families filter
  --top <n>                      Top matched roles per track (default: 15)
  --out-md <path>                Write Markdown report to file
  --out-json <path>              Write JSON report to file
  --force                        Force refresh cached boards in live mode
  --json                         Print JSON report to stdout
  --help                         Show this help message
`;

function parseResumeArgs(rawList) {
  const specs = [];
  for (const item of rawList ?? []) {
    const eq = item.indexOf('=');
    if (eq <= 0) {
      throw new Error(`Invalid --resume format '${item}'. Expected <trackId>=<filePath>`);
    }
    const trackId = item.slice(0, eq).trim().toLowerCase();
    const filePath = item.slice(eq + 1).trim();
    if (!trackId || !filePath) {
      throw new Error(`Invalid --resume value '${item}'.`);
    }
    specs.push({ trackId, label: trackId.toUpperCase(), filePath });
  }
  return specs;
}

export async function runBacktestCli(argv = process.argv.slice(2), deps = {}) {
  const { values } = parseArgs({
    args: argv,
    options: {
      mode: { type: 'string', default: 'offline' },
      'offline-fixture': { type: 'string', default: 'tests/fixtures/backtest/offline-fixture.json' },
      'audit-corpus': { type: 'string', default: 'tests/fixtures/backtest/labeled-audit-100.json' },
      registry: { type: 'string', default: '.ashbyfilter/board-registry.json' },
      boards: { type: 'string' },
      discover: { type: 'boolean', default: false },
      'max-boards': { type: 'string', default: '30' },
      concurrency: { type: 'string', default: '6' },
      resume: { type: 'string', multiple: true },
      'confirmed-years': { type: 'string' },
      'entry-level-only': { type: 'boolean', default: false },
      'work-modes': { type: 'string' },
      location: { type: 'string' },
      'role-families': { type: 'string' },
      top: { type: 'string', default: '15' },
      'out-md': { type: 'string' },
      'out-json': { type: 'string' },
      force: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (values.help) {
    return { exitCode: 0, stdout: USAGE };
  }

  const mode = values.discover ? 'live' : values.mode === 'live' ? 'live' : 'offline';
  const resumeSpecs = parseResumeArgs(values.resume);
  const confirmedYears =
    values['confirmed-years'] !== undefined && values['confirmed-years'] !== ''
      ? Number(values['confirmed-years'])
      : null;

  const boards = values.boards
    ? values.boards.split(',').map(s => s.trim()).filter(Boolean)
    : [];
  const workModes = values['work-modes']
    ? values['work-modes'].split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    : [];
  const roleFamilies = values['role-families']
    ? values['role-families'].split(',').map(s => s.trim()).filter(Boolean)
    : [];

  const report = await runBacktest({
    mode,
    offlineFixturePath: values['offline-fixture'],
    auditCorpusPath: values['audit-corpus'],
    registryPath: values.registry,
    boards,
    maxBoards: Number(values['max-boards']) || 30,
    concurrency: Number(values.concurrency) || 6,
    resumeSpecs,
    confirmedYears,
    entryLevelOnly: values['entry-level-only'],
    workModes,
    locationQuery: values.location ?? '',
    roleFamilies,
    top: Number(values.top) || 15,
    force: values.force,
    fetchImpl: deps.fetchImpl ?? fetch,
    minDelayMs: deps.minDelayMs,
  });

  if (values['out-md'] || values['out-json']) {
    await writeBenchmarkReports(report, {
      outMd: values['out-md'],
      outJson: values['out-json'],
    });
  }

  const stdout = values.json
    ? scrubContactPii(JSON.stringify(report, null, 2) + '\n')
    : formatBenchmarkMarkdown(report) + '\n';

  return { exitCode: 0, stdout, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runBacktestCli()
    .then(res => {
      process.stdout.write(res.stdout);
      process.exitCode = res.exitCode;
    })
    .catch(error => {
      process.stderr.write(`Error: ${error?.message ?? error}\n`);
      process.exitCode = 1;
    });
}
