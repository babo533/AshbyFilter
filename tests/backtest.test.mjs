import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AUDIT_ACCURACY_TARGET,
  AUDIT_FALSE_HIDE_LIMIT,
  compareLegacyVsV2,
  evaluateAuditComparison,
  evaluateAuditCorpus,
} from '../src/backtest/audit.mjs';
import { formatBenchmarkMarkdown, scrubContactPii } from '../src/backtest/report.mjs';
import { runBacktest } from '../src/backtest/runner.mjs';
import { runBacktestCli } from '../src/cli/backtest.mjs';

test('Labeled >=100 audit corpus meets >=90% accuracy, <2% false-hide rate, and outperforms legacy v1', async () => {
  const raw = JSON.parse(await fs.readFile('tests/fixtures/backtest/labeled-audit-100.json', 'utf8'));
  const cases = raw.cases;
  assert.ok(cases.length >= 100, `Expected >=100 labeled cases, got ${cases.length}`);

  const { v1, v2 } = evaluateAuditComparison(cases, { limit: 2 });
  assert.equal(v2.passesTargets, true, `v2 failed targets: acc=${v2.explicitMinimumAccuracy}, fh=${v2.falseHideRate}, falseHides=${JSON.stringify(v2.falseHides)}`);
  assert.ok(v2.explicitMinimumAccuracy >= AUDIT_ACCURACY_TARGET);
  assert.ok(v2.falseHideRate < AUDIT_FALSE_HIDE_LIMIT);
  assert.equal(v2.falseHideCount, 0);
  assert.ok(
    v2.explicitMinimumAccuracy > v1.explicitMinimumAccuracy,
    `Expected v2 (${v2.explicitMinimumAccuracy}) > v1 (${v1.explicitMinimumAccuracy})`,
  );
});

test('evaluateAuditCorpus fails passesTargets when synthetic false-hide rate >= 2% or accuracy < 90%', () => {
  const syntheticFail = [
    {
      id: 'fh-1',
      board: 'demo',
      title: 'Role',
      description: '5+ years of backend engineering experience',
      expectedKind: 'stated',
      expectedMinimum: 5,
      suitableAtLimit2: true, // intentionally labeled suitable -> triggers false hide!
    },
    {
      id: 'miss-1',
      board: 'demo',
      title: 'Role',
      description: 'No experience mentioned',
      expectedKind: 'stated',
      expectedMinimum: 4,
      suitableAtLimit2: false,
    },
  ];
  const res = evaluateAuditCorpus(syntheticFail, { limit: 2 });
  assert.equal(res.passesTargets, false);
  assert.equal(res.falseHideCount, 1);
  assert.equal(res.falseHides[0].id, 'fh-1');
  assert.ok(res.explicitMinimumAccuracy < 0.9);
});

test('runBacktest offline mode runs deterministically, ranks long-tail entry-level startup first, and achieves 100% grounding pass rate', async () => {
  const report = await runBacktest({
    mode: 'offline',
    offlineFixturePath: 'tests/fixtures/backtest/offline-fixture.json',
    auditCorpusPath: 'tests/fixtures/backtest/labeled-audit-100.json',
    top: 10,
  });

  assert.equal(report.mode, 'offline');
  assert.equal(report.boardCount, 2);
  assert.equal(report.totalJobs, 5);
  assert.equal(report.audit.v2.passesTargets, true);

  // v2 resolves legacy review & missed-domain cases (Have 5+ or equivalent role, 3+ in field marketing, Minimum 7+ building)
  assert.ok(report.parserComparison.deltas.reviewToStatedCount >= 2);
  assert.ok(report.parserComparison.deltas.statedFilterableDelta >= 3);
  assert.ok(report.parserComparison.upgraded.statedFilterable > report.parserComparison.legacy.statedFilterable);

  // Entry-level ranking: lesser-known HN startup with 2 entry-level roles ranks above famous brand with 0
  assert.equal(report.discoveredBoards[0].slug, 'small-hn-ai-startup');
  assert.equal(report.discoveredBoards[0].entryLevelJobCount, 2);
  assert.equal(report.discoveredBoards[1].slug, 'famous-senior-brand');
  assert.equal(report.discoveredBoards[1].entryLevelJobCount, 0);

  // Track recommendations separate SWE vs PRODUCT cleanly
  assert.equal(report.tracks.swe.topRoles[0].title, 'New Grad Software Engineer');
  assert.equal(report.tracks.swe.topRoles[0].recommendedTrackId, 'swe');
  assert.equal(report.tracks.product.topRoles[0].title, 'Associate Product Manager');
  assert.equal(report.tracks.product.topRoles[0].recommendedTrackId, 'product');

  // 100% Overleaf grounding verification
  assert.ok(report.overleafTailoring.totalBullets > 0);
  assert.equal(report.overleafTailoring.groundingPassRate, 1);

  const md = formatBenchmarkMarkdown(report);
  assert.ok(md.includes('# AshbyFilter Benchmark & Backtest Report'));
  assert.ok(md.includes('small-hn-ai-startup'));
  assert.ok(md.includes('100.0%'));

  // PII scrubber removes accidental email/phone strings
  assert.equal(scrubContactPii('Contact a@b.com or 555-123-4567'), 'Contact [redacted-email] or [redacted-phone]');
});

test('backtest CLI supports --help, --mode offline, --out-md, and --out-json cleanly', async () => {
  const help = await runBacktestCli(['--help']);
  assert.equal(help.exitCode, 0);
  assert.ok(help.stdout.includes('Usage: node src/cli/backtest.mjs'));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-bt-'));
  const outMd = path.join(tmpDir, 'report.md');
  const outJson = path.join(tmpDir, 'report.json');
  try {
    const res = await runBacktestCli([
      '--mode', 'offline',
      '--out-md', outMd,
      '--out-json', outJson,
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    const parsed = JSON.parse(await fs.readFile(outJson, 'utf8'));
    const md = await fs.readFile(outMd, 'utf8');
    assert.equal(parsed.audit.v2.passesTargets, true);
    assert.ok(md.includes('## 6. Grounded Overleaf Bullet Tailoring Verification'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('compareLegacyVsV2 measures false-review reduction accurately', () => {
  const diff = compareLegacyVsV2([
    {
      board: 'demo',
      title: 'Solutions Engineer',
      description: 'Have 5+ years of customer-facing, technical experience as a solutions engineer, sales engineer, or equivalent role',
    },
    {
      board: 'demo',
      title: 'Backend Engineer',
      description: 'Minimum 4+ years building distributed backend systems in Go or Rust',
    },
  ]);
  assert.equal(diff.legacy.review, 1);
  assert.equal(diff.upgraded.statedFilterable, 2);
  assert.equal(diff.upgraded.review, 0);
  assert.equal(diff.deltas.reviewToStatedCount, 1);
});

// --- REV-008 Regression Tests ---

test('REV-008 MAJOR #1 & MINOR #3: scrubContactPii preserves Ashby UUIDs with 10+ digits while scrubbing formatted phones, and Markdown escapes pipes/newlines', () => {
  const uuidUrl = 'https://jobs.ashbyhq.com/demo/a1b2c3d4-e5f6-4789-abcd-1234567890ef/application';
  const scrubbed = scrubContactPii(`Apply: ${uuidUrl} | Call 555-123-4567 or (415) 555.8899 or +1 800-555-0199`);
  assert.ok(scrubbed.includes(uuidUrl), 'UUID with 10 consecutive digits must NOT be corrupted');
  assert.equal(scrubbed.includes('555-123-4567'), false);
  assert.equal(scrubbed.includes('(415) 555.8899'), false);
  assert.equal(scrubbed.includes('800-555-0199'), false);

  const md = formatBenchmarkMarkdown({
    mode: 'offline',
    discoveredBoards: [
      {
        slug: 'pipe-co',
        discoverySources: ['hn_algolia'],
        entryLevelJobCount: 1,
        jobCount: 1,
        remoteCount: 1,
        sampleEntryLevelTitles: ['Engineer | AI\nPlatform'],
      },
    ],
    tracks: {
      swe: {
        label: 'SWE',
        recommendedCount: 1,
        topRoles: [
          {
            score: 88,
            board: 'pipe-co',
            title: 'Engineer | Backend\nCore',
            location: 'SF | Remote',
            workMode: 'remote',
            recommendedTrackLabel: 'SWE',
            matchedSkills: ['TypeScript'],
            applyUrl: uuidUrl,
          },
        ],
      },
    },
  });
  assert.ok(md.includes('Engineer \\| AI Platform'));
  assert.ok(md.includes('Engineer \\| Backend Core'));
  assert.ok(md.includes('SF \\| Remote'));
  assert.ok(md.includes(uuidUrl));
});

test('REV-008 MAJOR #2: live mode with explicit --boards scopes strictly to requested boards and avoids duplicate fetches', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-live-'));
  const regPath = path.join(tmpDir, 'registry.json');
  const UUID_A = 'a1b2c3d4-e5f6-4789-abcd-1234567890ef';

  try {
    // Seed registry with an unrelated cached active board that MUST NOT appear when --boards target-co is passed
    await fs.writeFile(
      regPath,
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        boards: {
          'unrelated-cached-co': {
            slug: 'unrelated-cached-co',
            status: 'active',
            jobCount: 50,
            entryLevelJobCount: 20,
            internJobCount: 0,
            remoteCount: 50,
            discoverySources: ['curated_seed'],
            lastCheckedAt: new Date().toISOString(),
          },
        },
      }),
      'utf8',
    );

    const fetchCounts = new Map();
    const fetchImpl = async url => {
      const slug = decodeURIComponent(url.split('/').pop());
      fetchCounts.set(slug, (fetchCounts.get(slug) ?? 0) + 1);
      const bodyText = JSON.stringify({
        jobs: [
          {
            isListed: true,
            title: 'New Grad Software Engineer',
            location: 'Remote - US',
            isRemote: true,
            workplaceType: 'Remote',
            department: 'Engineering',
            employmentType: 'FullTime',
            jobUrl: `https://jobs.ashbyhq.com/${slug}/${UUID_A}`,
            descriptionPlain: '0-2 years of TypeScript and PostgreSQL experience.',
          },
        ],
      });
      const bytes = new TextEncoder().encode(bodyText);
      let sent = false;
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        body: new ReadableStream({
          pull(controller) {
            if (sent) {
              controller.close();
              return;
            }
            sent = true;
            controller.enqueue(bytes);
          },
        }),
      };
    };

    const report = await runBacktest({
      mode: 'live',
      registryPath: regPath,
      boards: ['target-co'],
      auditCorpusPath: 'tests/fixtures/backtest/labeled-audit-100.json',
      fetchImpl,
      minDelayMs: 0,
    });

    assert.deepEqual(
      report.discoveredBoards.map(b => b.slug),
      ['target-co'],
      'Explicit --boards must exclude unrelated cached registry boards',
    );
    assert.equal(fetchCounts.get('target-co'), 1, 'Freshly probed board must not be fetched twice');
    assert.equal(fetchCounts.get('unrelated-cached-co') ?? 0, 0);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
