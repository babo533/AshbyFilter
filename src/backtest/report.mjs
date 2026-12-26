import fs from 'node:fs/promises';
import path from 'node:path';

const EMAIL_SCRUB = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_SCRUB = /(?<![A-Za-z0-9])(?:\+?\d{1,2}[\s.-])?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}(?![A-Za-z0-9])/g;

function pct(value) {
  return `${(Number(value ?? 0) * 100).toFixed(1)}%`;
}

function escapeMdCell(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

export function scrubContactPii(text) {
  return String(text ?? '')
    .replace(EMAIL_SCRUB, '[redacted-email]')
    .replace(PHONE_SCRUB, '[redacted-phone]');
}

export function formatBenchmarkMarkdown(report) {
  const safe = report ?? {};
  const parser = safe.parserComparison ?? {};
  const auditV2 = safe.audit?.v2 ?? {};
  const auditV1 = safe.audit?.v1 ?? {};
  const filters = safe.filterBreakdown ?? {};
  const boards = Array.isArray(safe.discoveredBoards) ? safe.discoveredBoards : [];
  const trackReports = safe.tracks ?? {};
  const tailoring = safe.overleafTailoring ?? {};

  const lines = [
    '# AshbyFilter Benchmark & Backtest Report',
    '',
    `- **Generated At:** ${safe.generatedAt || new Date().toISOString()}`,
    `- **Mode:** \`${safe.mode || 'offline'}\``,
    `- **Boards Evaluated:** ${safe.boardCount ?? boards.length} | **Total Listed Jobs:** ${safe.totalJobs ?? 0}`,
    `- **Confirmed Full-Time Years Used:** ${safe.profileSummary?.confirmedYears ?? 0} (Internships tracked separately: ${safe.profileSummary?.internshipMonths ?? 0} mo)`,
    '',
    '## 1. Before vs. After Experience Parser Distribution (v1.0.0 vs. v2.0.0)',
    '',
    '| Metric | Legacy v1.0.0 | Upgraded v2.0.0 | Delta |',
    '|---|---:|---:|---:|',
    `| Stated (filterable) | ${parser.legacy?.statedFilterable ?? 0} | ${parser.upgraded?.statedFilterable ?? 0} | ${(parser.deltas?.statedFilterableDelta ?? 0) >= 0 ? '+' : ''}${parser.deltas?.statedFilterableDelta ?? 0} |`,
    `| Stated (all) | ${parser.legacy?.stated ?? 0} | ${parser.upgraded?.stated ?? 0} | ${(parser.deltas?.statedDelta ?? 0) >= 0 ? '+' : ''}${parser.deltas?.statedDelta ?? 0} |`,
    `| Preferred | ${parser.legacy?.preferred ?? 0} | ${parser.upgraded?.preferred ?? 0} | ${(parser.upgraded?.preferred ?? 0) - (parser.legacy?.preferred ?? 0)} |`,
    `| Review (ambiguous/unparsed) | ${parser.legacy?.review ?? 0} | ${parser.upgraded?.review ?? 0} | ${parser.deltas?.reviewDelta ?? 0} |`,
    `| Unspecified | ${parser.legacy?.unspecified ?? 0} | ${parser.upgraded?.unspecified ?? 0} | ${(parser.upgraded?.unspecified ?? 0) - (parser.legacy?.unspecified ?? 0)} |`,
    '',
    `- **False-Review Reduction:** ${parser.deltas?.falseReviewReductionCount ?? 0} postings (${pct(parser.deltas?.falseReviewReductionRate)}) moved out of \`review\` (${parser.deltas?.reviewToStatedCount ?? 0} recovered as filterable \`stated\` minimums).`,
    '',
    '## 2. Labeled Accuracy & False-Hide Audit (>= 100 Postings)',
    '',
    '| Audit Check | Legacy v1.0.0 | Upgraded v2.0.0 | Target | Pass |',
    '|---|---:|---:|---:|:---:|',
    `| Explicit-Minimum Accuracy | ${auditV1.explicitMinimumCorrect ?? 0}/${auditV1.explicitMinimumTotal ?? 0} (${pct(auditV1.explicitMinimumAccuracy)}) | ${auditV2.explicitMinimumCorrect ?? 0}/${auditV2.explicitMinimumTotal ?? 0} (${pct(auditV2.explicitMinimumAccuracy)}) | >= 90.0% | ${auditV2.explicitMinimumAccuracy >= 0.9 ? 'PASS' : 'FAIL'} |`,
    `| False-Hide Rate (at limit = 2) | ${auditV1.falseHideCount ?? 0}/${auditV1.suitableTotal ?? 0} (${pct(auditV1.falseHideRate)}) | ${auditV2.falseHideCount ?? 0}/${auditV2.suitableTotal ?? 0} (${pct(auditV2.falseHideRate)}) | < 2.0% | ${auditV2.falseHideRate < 0.02 ? 'PASS' : 'FAIL'} |`,
    `| Total Labeled Cases | ${auditV1.totalLabeled ?? 0} | ${auditV2.totalLabeled ?? 0} | >= 100 | ${(auditV2.totalLabeled ?? 0) >= 100 ? 'PASS' : 'FAIL'} |`,
    '',
  ];

  if (Array.isArray(auditV2.falseHides) && auditV2.falseHides.length > 0) {
    lines.push('### False Hides Detected (v2.0.0)');
    for (const fh of auditV2.falseHides) {
      lines.push(`- \`${fh.id}\` (${fh.board} — ${fh.title}): parsed \`${fh.parsedMinimum}+\` via \`${fh.ruleId}\` — "${fh.evidence}"`);
    }
    lines.push('');
  } else {
    lines.push('- **False Hides Detected (v2.0.0):** 0 (none).', '');
  }

  lines.push(
    '## 3. Discovered Ashby Companies Ranked by Entry-Level Availability',
    '',
    '| Rank | Board | Sources | Entry-Level Jobs | Total Jobs | Early-Career Ratio | Remote | Sample Entry-Level Titles |',
    '|---:|---|---|---:|---:|---:|---:|---|',
    ...boards.slice(0, 25).map((b, i) => {
      const ratio = b.jobCount > 0 ? b.entryLevelJobCount / b.jobCount : 0;
      const titles = escapeMdCell((b.sampleEntryLevelTitles ?? []).slice(0, 2).join('; ') || '—');
      const sources = escapeMdCell((b.discoverySources ?? []).join(', ') || 'manual');
      return `| ${i + 1} | \`${escapeMdCell(b.slug)}\` | ${sources} | ${b.entryLevelJobCount ?? 0} | ${b.jobCount ?? 0} | ${pct(ratio)} | ${b.remoteCount ?? 0} | ${titles} |`;
    }),
    '',
    '## 4. Innate Multi-Dimensional Filter Breakdown',
    '',
    `- **Active Filter Criteria:** \`${JSON.stringify(filters.criteria ?? {})}\``,
    `- **Visible:** ${filters.visibleCount ?? 0} | **Hidden:** ${filters.hiddenCount ?? 0}`,
    ...Object.entries(filters.hiddenByDimension ?? {}).map(
      ([dim, count]) => `- Hidden by \`${dim}\`: ${count}`,
    ),
    '',
  );

  lines.push('## 5. Top Matched Roles by Resume Track', '');
  for (const [trackId, data] of Object.entries(trackReports)) {
    lines.push(
      `### Track: ${data.label || trackId.toUpperCase()} (Recommended for ${data.recommendedCount ?? 0} roles)`,
      '',
      '| Rank | Score | Board | Role | Location | Mode | Recommended | Matched Skills | Apply |',
      '|---:|---:|---|---|---|---|---|---|---|',
      ...(data.topRoles ?? []).map((r, i) => {
        const skills = escapeMdCell((r.matchedSkills ?? []).slice(0, 4).join(', ') || '—');
        const link = r.applyUrl ? `[Apply](${r.applyUrl})` : '—';
        return `| ${i + 1} | **${r.score}** | \`${escapeMdCell(r.board)}\` | ${escapeMdCell(r.title)} | ${escapeMdCell(r.location || '—')} | ${escapeMdCell(r.workMode || 'unknown')} | ${escapeMdCell(r.recommendedTrackLabel)} | ${skills} | ${link} |`;
      }),
      '',
    );
  }

  lines.push(
    '## 6. Grounded Overleaf Bullet Tailoring Verification',
    '',
    `- **Sampled Bullets:** ${tailoring.totalBullets ?? 0} | **Verified:** ${tailoring.verifiedBullets ?? 0} | **Grounding Pass Rate:** ${pct(tailoring.groundingPassRate)} | **Verbatim Fallbacks:** ${tailoring.fallbackCount ?? 0}`,
    '',
  );

  for (const sample of tailoring.samples ?? []) {
    lines.push(
      `### Sample Brief: ${sample.jobTitle} (\`${sample.board}\` — ${sample.recommendedTrackLabel}, ${sample.recommendedScore}/100)`,
      `- **Direct Apply URL:** ${sample.applyUrl || 'Unavailable'}`,
      '```latex',
      sample.overleafBlock || '% No bullets',
      '```',
      '',
    );
  }

  return scrubContactPii(lines.join('\n'));
}

export async function writeBenchmarkReports(report, { outMd, outJson } = {}) {
  const written = {};
  if (outJson) {
    await fs.mkdir(path.dirname(outJson), { recursive: true });
    const sanitizedJson = scrubContactPii(JSON.stringify(report, null, 2) + '\n');
    await fs.writeFile(outJson, sanitizedJson, 'utf8');
    written.json = outJson;
  }
  if (outMd) {
    await fs.mkdir(path.dirname(outMd), { recursive: true });
    const md = formatBenchmarkMarkdown(report);
    await fs.writeFile(outMd, md, 'utf8');
    written.md = outMd;
  }
  return written;
}
