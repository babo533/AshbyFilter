import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  extractTextFromPdf,
} from '../src/core/pdf.mjs';
import { extractResumeDraft } from '../src/core/skills.mjs';

function buildMinimalPdf({ streams, compress = false }) {
  const objects = [];
  // 1: Catalog, 2: Pages
  const pageIds = [];
  let nextId = 3;

  for (const rawContent of streams) {
    const pageId = nextId++;
    const contentId = nextId++;
    pageIds.push({ pageId, contentId, rawContent });
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const kids = pageIds.map(p => `${p.pageId} 0 R`).join(' ');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [ ${kids} ] /Count ${pageIds.length} >>\nendobj\n`);

  const chunks = [Buffer.from('%PDF-1.4\n', 'latin1')];
  for (const obj of objects) {
    chunks.push(Buffer.from(obj, 'latin1'));
  }

  for (const p of pageIds) {
    chunks.push(
      Buffer.from(
        `${p.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /Contents ${p.contentId} 0 R >>\nendobj\n`,
        'latin1',
      ),
    );
    const payload = compress ? zlib.deflateSync(Buffer.from(p.rawContent, 'latin1')) : Buffer.from(p.rawContent, 'latin1');
    const filter = compress ? ' /Filter /FlateDecode' : '';
    chunks.push(
      Buffer.from(
        `${p.contentId} 0 obj\n<< /Length ${payload.length}${filter} >>\nstream\n`,
        'latin1',
      ),
    );
    chunks.push(payload);
    chunks.push(Buffer.from('\nendstream\nendobj\n', 'latin1'));
  }

  chunks.push(Buffer.from('%%EOF\n', 'latin1'));
  return Buffer.concat(chunks);
}

test('Rejects non-PDF headers and oversized payloads', async () => {
  const invalid = await extractTextFromPdf(Buffer.from('<html>Not a PDF</html>', 'utf8'));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.reason, 'invalid');

  const big = new Uint8Array(MAX_PDF_BYTES + 10);
  big.set(Buffer.from('%PDF-1.4', 'latin1'), 0);
  const tooLarge = await extractTextFromPdf(big);
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.reason, 'too_large');
});

test('Extracts uncompressed and FlateDecode text streams cleanly', async () => {
  const stream =
    'BT /F1 12 Tf 72 720 Td (Experience: Jan 2021 - Present) Tj ' +
    '0 -16 Td (Built systems with TypeScript, Python, PostgreSQL, and AWS.) Tj ET';

  for (const compress of [false, true]) {
    const pdf = buildMinimalPdf({ streams: [stream], compress });
    const res = await extractTextFromPdf(pdf);
    assert.equal(res.ok, true);
    assert.equal(res.pageCount, 1);
    assert.equal(res.truncated, false);
    assert.ok(res.text.includes('TypeScript'));
    assert.ok(res.text.includes('PostgreSQL'));
  }
});

test('Detects scanned/image-only PDFs cleanly', async () => {
  const emptyPage = 'BT /F1 12 Tf ( ) Tj ET';
  const scannedPdf = buildMinimalPdf({ streams: [emptyPage] });
  const res = await extractTextFromPdf(scannedPdf);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'scanned');
});

test('Enforces MAX_PDF_PAGES limit', async () => {
  const streams = Array.from({ length: MAX_PDF_PAGES + 2 }, (_, idx) =>
    `BT /F1 12 Tf 72 720 Td (Page ${idx + 1} engineering experience with Rust and Kubernetes) Tj ET`,
  );
  const pdf = buildMinimalPdf({ streams, compress: true });
  const res = await extractTextFromPdf(pdf);
  assert.equal(res.ok, true);
  assert.equal(res.pageCount, MAX_PDF_PAGES + 2);
  assert.equal(res.truncated, true);
  assert.ok(res.text.includes(`Page ${MAX_PDF_PAGES}`));
  assert.ok(!res.text.includes(`Page ${MAX_PDF_PAGES + 1}`));
});

test('Extracts Skia Chromium generated PDF resume when available', { skip: !fs.existsSync('/tmp/test_resume_skia.pdf') }, async () => {
  const bytes = fs.readFileSync('/tmp/test_resume_skia.pdf');
  const res = await extractTextFromPdf(bytes);
  assert.equal(res.ok, true);
  const draft = extractResumeDraft(res.text);
  assert.ok(draft.skills.includes('TypeScript'));
  assert.ok(draft.skills.includes('AWS'));
});
