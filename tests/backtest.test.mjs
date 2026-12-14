import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKTEST_BOARDS } from '../scripts/boards.mjs';
import {
  analyzeBacktest,
  findUnparsedYearLine,
  isSuspiciousFilterable,
  renderBacktestMarkdown,
} from '../scripts/backtest-core.mjs';

test('BACKTEST_BOARDS covers >=60 unique companies across at least 5 industry sectors', () => {
  assert.ok(BACKTEST_BOARDS.length >= 60, `Expected >=60 boards, got ${BACKTEST_BOARDS.length}`);
  const slugs = new Set();
  const sectors = new Set();
  for (const board of BACKTEST_BOARDS) {
    assert.equal(typeof board.slug, 'string');
    assert.ok(board.slug.trim().length > 0);
    assert.equal(typeof board.name, 'string');
    assert.ok(board.name.trim().length > 0);
    assert.equal(typeof board.sector, 'string');
    assert.ok(board.sector.trim().length > 0);
    const key = board.slug.toLowerCase();
    assert.ok(!slugs.has(key), `Duplicate board slug: ${board.slug}`);
    slugs.add(key);
    sectors.add(board.sector);
  }
  assert.ok(sectors.size >= 5, `Expected >=5 sectors, got ${sectors.size}`);
});

test('findUnparsedYearLine flags missed qualification lines and ignores benefits/company history', () => {
  assert.equal(
    findUnparsedYearLine('Benefits\n- Paid sabbatical after 4 years\n- 401(k) vesting over 4 years\nFounded 6 years ago.'),
    null,
  );
  const missed = findUnparsedYearLine('Qualifications\n- 5+ years of relevant software engineering experience');
  assert.ok(missed && missed.includes('5+ years'));
});

test('isSuspiciousFilterable flags extreme or soft-qualified filterables while accepting clean minima', () => {
  assert.equal(
    isSuspiciousFilterable({ filterable: true, minimum: 5, evidence: '5+ years of software engineering experience' }),
    null,
  );
  assert.equal(
    isSuspiciousFilterable({ filterable: false, minimum: 25, evidence: 'anything' }),
    null,
  );
  assert.equal(
    isSuspiciousFilterable({ filterable: true, minimum: 18, evidence: '18+ years of leadership experience' }),
    'high-min:18',
  );
  assert.equal(
    isSuspiciousFilterable({ filterable: true, minimum: 5, evidence: '5+ years of experience preferred' }),
    'soft-qualifier-in-evidence',
  );
});

test('analyzeBacktest and renderBacktestMarkdown produce accurate offline multi-sector summaries', () => {
  const snapshots = [
    {
      slug: 'acme-ai',
      name: 'Acme AI',
      sector: 'AI',
      jobs: [
        {
          id: '1',
          title: 'Senior ML Engineer',
          department: 'Engineering',
          description: [
            'What You Will Bring',
            '- 5+ years of Python, PyTorch, CUDA, LLMs, MCP, and Post-training experience.',
          ].join('\n'),
        },
        {
          id: '2',
          title: 'Early-Career Software Engineer',
          department: 'Engineering',
          description: [
            'Qualifications',
            '- 1+ years of TypeScript, React, Node.js, PostgreSQL, and Docker experience.',
          ].join('\n'),
        },
        {
          id: '3',
          title: 'Account Executive',
          department: 'Sales',
          description: [
            'Requirements',
            '- 3+ years of Enterprise Sales and Salesforce experience.',
            '- Preferred: 5+ years preferred.',
          ].join('\n'),
        },
      ],
    },
    {
      slug: 'acme-infra',
      name: 'Acme Infra',
      sector: 'DevTools',
      jobs: [
        {
          id: '4',
          title: 'Staff Distributed Systems Engineer',
          department: 'Infrastructure',
          description: [
            'Requirements',
            '- 8+ years (Staff) or 5+ years (Senior) of Go, Kubernetes, Helm, and Distributed Systems experience.',
          ].join('\n'),
        },
        {
          id: '5',
          title: 'Operations Coordinator',
          department: 'People',
          description: 'Help run office events and onboarding across teams.',
        },
      ],
    },
  ];

  const report = analyzeBacktest(snapshots);
  assert.equal(report.summary.boardsSucceeded, 2);
  assert.equal(report.summary.totalJobs, 5);
  assert.equal(report.summary.filterable, 3);
  assert.equal(report.summary.review, 1);
  assert.equal(report.summary.none, 1);
  assert.equal(report.summary.unparsedMissCount, 0);
  assert.equal(report.summary.techJobs, 3);
  assert.equal(report.summary.techJobsWithKeywords, 3);
  assert.equal(report.summary.techKeywordCoveragePct, 100);
  assert.equal(report.bySector.length, 2);
  assert.equal(report.personaStats.length, 3);

  const md = renderBacktestMarkdown(report);
  assert.match(md, /AshbyFilter Multi-Company Backtest Report/);
  assert.match(md, /2 live Ashby boards/);
  assert.match(md, /Breakdown by Sector/);
  assert.match(md, /Reference Persona Match Funnel/);
});
