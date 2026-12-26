import { computeEntryDurationMonths, computeTenureSummary } from './profile.mjs';
import { extractCanonicalSkills, normalizeSkill } from './skills-taxonomy.mjs';

export const IMPORT_LIMITS = Object.freeze({
  maxInputBytes: 2 * 1024 * 1024,
  maxPdfPages: 10,
  maxTextChars: 100_000,
  minExtractedChars: 80,
});

const MAX_DECOMPRESSED_STREAM_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_DECOMPRESSED_BYTES = 10 * 1024 * 1024;
const MIN_PRINTABLE_RATIO = 0.55;

const DOMAIN_KEYWORD_PATTERNS = [
  { keyword: 'saas', pattern: /\bsaas\b/i },
  { keyword: 'b2b', pattern: /\bb2b\b/i },
  { keyword: 'fintech', pattern: /\b(?:fintech|payments?|banking|ledger|trading)\b/i },
  { keyword: 'aml', pattern: /\b(?:aml|anti-money laundering|kyc|fraud)\b/i },
  { keyword: 'cybersecurity', pattern: /\b(?:cybersecurity|security|infosec|threat|vulnerability)\b/i },
  { keyword: 'developer tools', pattern: /\b(?:developer tools?|devtools?|sdk|cli|api platform)\b/i },
  { keyword: 'llm', pattern: /\b(?:llms?|large language models?|generative ai|genai)\b/i },
  { keyword: 'ai agents', pattern: /\b(?:ai agents?|agentic|multi-agent)\b/i },
  { keyword: 'analytics', pattern: /\b(?:analytics|telemetry|metrics|experimentation|a\/b testing)\b/i },
  { keyword: 'cloud', pattern: /\b(?:cloud|distributed systems|infrastructure|kubernetes|aws|gcp)\b/i },
  { keyword: 'mobile', pattern: /\b(?:ios|android|mobile|swiftui|react native)\b/i },
  { keyword: 'healthcare', pattern: /\b(?:healthcare|clinical|medical|biotech|hipaa)\b/i },
  { keyword: 'enterprise', pattern: /\b(?:enterprise|fortune 500|b2b enterprise)\b/i },
  { keyword: 'e-commerce', pattern: /\b(?:e-?commerce|marketplace|retail|checkout)\b/i },
];

const NUMBER_TOKEN_PATTERN = /\b\d[\d,.]*(?:\s*[-–—]\s*\d[\d,.]*)?(?:\+|%|x|k|m|b)?/gi;
const ENTITY_PATTERN = /\b(?:[A-Z][A-Za-z0-9+#.-]{1,}(?:\s+[A-Z][A-Za-z0-9+#.-]{1,}){0,2}|[A-Z]{2,})\b/g;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+?\d{1,2}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
const URL_PATTERN = /\b(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/)/i;

const DATE_RANGE_PATTERN = /((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{4}|\d{4}-\d{2}|\d{4})\s*(?:[-–—]|to)\s*((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{4}|\d{4}-\d{2}|\d{4}|Present|Current|Ongoing)/i;

// --- Zero-Dependency Web Standard PDF Stream Extractor ---

async function inflateWithLimit(compressedBytes, format, maxBytes) {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const writePromise = writer
    .write(compressedBytes)
    .then(() => writer.close())
    .catch(() => {});

  const chunks = [];
  let total = 0;
  let failed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        failed = true;
        await reader.cancel().catch(() => {});
        throw new Error('decompressed_stream_too_large');
      }
      chunks.push(value);
    }
  } catch (error) {
    failed = true;
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    if (failed) {
      await writer.abort().catch(() => {});
    }
    await writePromise;
  }

  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

async function tryInflateStream(compressedBytes, maxBytes) {
  try {
    return await inflateWithLimit(compressedBytes, 'deflate', maxBytes);
  } catch (error) {
    if (error?.message === 'decompressed_stream_too_large') throw error;
    try {
      return await inflateWithLimit(compressedBytes, 'deflate-raw', maxBytes);
    } catch (rawError) {
      if (rawError?.message === 'decompressed_stream_too_large') throw rawError;
      return null;
    }
  }
}

function decodeHexToUnicode(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  if (padded.length >= 4 && padded.length % 4 === 0) {
    let out = '';
    for (let i = 0; i < padded.length; i += 4) {
      const code = parseInt(padded.slice(i, i + 4), 16);
      if (code === 0xfeff) continue;
      if (code > 0) out += String.fromCharCode(code);
    }
    return out;
  }
  let out = '';
  for (let i = 0; i < padded.length; i += 2) {
    const code = parseInt(padded.slice(i, i + 2), 16);
    if (code > 0) out += String.fromCharCode(code);
  }
  return out;
}

function parseToUnicodeCMap(streamText, cmap) {
  // Parse beginbfchar ... endbfchar
  for (const block of streamText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      cmap.set(pair[1].toUpperCase(), decodeHexToUnicode(pair[2]));
    }
  }
  // Parse beginbfrange ... endbfrange
  for (const block of streamText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const entry of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const start = parseInt(entry[1], 16);
      const end = parseInt(entry[2], 16);
      const destStart = parseInt(entry[3], 16);
      const width = entry[1].length;
      const span = Math.min(end - start, 256);
      for (let i = 0; i <= span; i += 1) {
        const key = (start + i).toString(16).toUpperCase().padStart(width, '0');
        cmap.set(key, String.fromCodePoint(destStart + i));
      }
    }
  }
}

function extractObjStmObjects(streamText, dictWindow, objToBaseFont) {
  const nMatch = dictWindow.match(/\/N\s+(\d+)/);
  const firstMatch = dictWindow.match(/\/First\s+(\d+)/);
  if (!nMatch || !firstMatch) return;
  const count = Math.min(Number(nMatch[1]), 1000);
  const first = Number(firstMatch[1]);
  if (!Number.isFinite(count) || !Number.isFinite(first) || first <= 0 || first >= streamText.length) return;

  const headerNums = streamText.slice(0, first).match(/\d+/g);
  if (!headerNums || headerNums.length < count * 2) return;

  for (let idx = 0; idx < count; idx += 1) {
    const objNum = headerNums[idx * 2];
    const relStart = Number(headerNums[idx * 2 + 1]);
    const relEnd = idx + 1 < count ? Number(headerNums[(idx + 1) * 2 + 1]) : streamText.length - first;
    if (!Number.isFinite(relStart) || !Number.isFinite(relEnd) || relEnd <= relStart) continue;
    const objSlice = streamText.slice(first + relStart, first + relEnd);
    const bf = objSlice.match(/\/BaseFont\s*\/([^\s/<>()[\]]+)/);
    if (bf) objToBaseFont.set(objNum, bf[1]);
  }
}

function extractFontMap(pdfSources, preloadedObjToBaseFont = null) {
  const objToBaseFont = new Map(preloadedObjToBaseFont ?? []);
  const fontMap = new Map();

  for (const text of pdfSources) {
    if (!text) continue;
    // Direct object definitions: "12 0 obj << ... /BaseFont /ABCDEF+CMSY10 ... >> endobj"
    for (const m of text.matchAll(/(\d+)\s+\d+\s+obj\b([\s\S]{0,1200}?)endobj/g)) {
      const bf = m[2].match(/\/BaseFont\s*\/([^\s/<>()[\]]+)/);
      if (bf) objToBaseFont.set(m[1], bf[1]);
    }
    // Inline font resource dictionaries: "/F19 << ... /BaseFont /CMSY10 ... >>"
    for (const m of text.matchAll(/\/([A-Za-z0-9_.-]+)\s*<<([\s\S]{0,400}?)>>/g)) {
      const bf = m[2].match(/\/BaseFont\s*\/([^\s/<>()[\]]+)/);
      if (bf && !fontMap.has(m[1])) fontMap.set(m[1], bf[1]);
    }
  }

  for (const text of pdfSources) {
    if (!text) continue;
    // Indirect font resource tables: "/Font << /F19 12 0 R /F8 7 0 R >>"
    for (const fontDict of text.matchAll(/\/Font\s*<<([\s\S]{0,4000}?)>>/g)) {
      for (const ref of fontDict[1].matchAll(/\/([A-Za-z0-9_.-]+)\s+(\d+)\s+\d+\s+R/g)) {
        const baseFont = objToBaseFont.get(ref[2]);
        if (baseFont) fontMap.set(ref[1], baseFont);
      }
    }
  }

  return fontMap;
}

function decodePdfLiteralString(content, startIdx, fontName, fontMap) {
  let i = startIdx + 1; // skip '('
  let depth = 1;
  const codes = [];

  while (i < content.length && depth > 0) {
    const ch = content[i];
    if (ch === '\\') {
      i += 1;
      if (i >= content.length) break;
      const esc = content[i];
      if (esc === 'n') codes.push(0x0a);
      else if (esc === 'r') codes.push(0x0d);
      else if (esc === 't') codes.push(0x09);
      else if (esc === 'b') codes.push(0x08);
      else if (esc === 'f') codes.push(0x0c);
      else if (esc === '(' || esc === ')' || esc === '\\') codes.push(esc.charCodeAt(0));
      else if (esc === '\r') {
        if (content[i + 1] === '\n') i += 1;
      } else if (esc === '\n') {
        // line continuation
      } else if (esc >= '0' && esc <= '7') {
        let oct = esc;
        if (i + 1 < content.length && content[i + 1] >= '0' && content[i + 1] <= '7') {
          oct += content[++i];
          if (i + 1 < content.length && content[i + 1] >= '0' && content[i + 1] <= '7') {
            oct += content[++i];
          }
        }
        codes.push(parseInt(oct, 8) & 0xff);
      } else {
        codes.push(esc.charCodeAt(0));
      }
      i += 1;
    } else if (ch === '(') {
      depth += 1;
      codes.push(0x28);
      i += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth > 0) codes.push(0x29);
      i += 1;
    } else {
      // Preserve full Unicode codepoints (e.g. WinAnsi 0x95/0x96/0x97 decoded by TextDecoder('latin1'))
      codes.push(ch.charCodeAt(0));
      i += 1;
    }
  }

  const resolvedFont = fontMap?.get(fontName) ?? fontName ?? '';
  const isCmsy = /(?:cmsy|msam|msbm|symbol|sym)/i.test(resolvedFont);
  const isCmOt1 = !isCmsy && /(?:^|\+)(?:cm[a-z]{1,4}\d*|lm[a-z]{1,4}\d*|ec[a-z]{2}\d*)/i.test(resolvedFont);

  let out = '';
  for (let bIdx = 0; bIdx < codes.length; bIdx += 1) {
    const code = codes[bIdx];
    if (code === 0x2022 || code === 0x95 || code === 0xb7) {
      out += '• ';
    } else if (code === 0x96) {
      out += '–';
    } else if (code === 0x97) {
      out += '—';
    } else if (code > 0xff) {
      out += String.fromCharCode(code);
    } else if (isCmsy && code === 0x6a && codes.length === 1) {
      out += ' | ';
    } else if (code === 0x0f) {
      out += isCmsy || (bIdx === 0 && codes.length === 1) ? '• ' : 'ffl';
    } else if (code === 0x0b) {
      out += 'ff';
    } else if (code === 0x0c) {
      out += 'fi';
    } else if (code === 0x0d) {
      out += 'fl';
    } else if (code === 0x0e) {
      out += 'ffi';
    } else if (isCmOt1 && code === 0x7b) {
      out += '–';
    } else if (isCmOt1 && code === 0x7c) {
      out += '—';
    } else if (code >= 0x20 || code === 0x09 || code === 0x0a) {
      out += String.fromCharCode(code);
    }
  }

  return { text: out, nextIdx: i };
}

function decodePdfHexString(content, startIdx, cmap) {
  const endIdx = content.indexOf('>', startIdx + 1);
  if (endIdx === -1) return { text: '', nextIdx: content.length };
  const hex = content.slice(startIdx + 1, endIdx).replace(/\s+/g, '').toUpperCase();
  if (!hex) return { text: '', nextIdx: endIdx + 1 };

  if (cmap.size > 0) {
    // Try 4-hex-digit then 2-hex-digit CMap lookups
    const keyWidth = cmap.keys().next().value?.length ?? 4;
    if (hex.length % keyWidth === 0) {
      let mapped = '';
      let hits = 0;
      for (let i = 0; i < hex.length; i += keyWidth) {
        const chunk = hex.slice(i, i + keyWidth);
        if (cmap.has(chunk)) {
          mapped += cmap.get(chunk);
          hits += 1;
        } else {
          mapped += decodeHexToUnicode(chunk);
        }
      }
      if (hits > 0) return { text: mapped, nextIdx: endIdx + 1 };
    }
  }

  return { text: decodeHexToUnicode(hex), nextIdx: endIdx + 1 };
}

function extractTextFromContentStream(streamText, cmap, fontMap) {
  const lines = [];
  let currentLine = '';
  let currentFont = '';
  let lastY = null;

  const flushLine = () => {
    const cleaned = currentLine.replace(/[ \t]+/g, ' ').trim();
    if (cleaned) lines.push(cleaned);
    currentLine = '';
  };

  for (const btMatch of streamText.matchAll(/BT([\s\S]*?)ET/g)) {
    const block = btMatch[1];
    let i = 0;
    const operandStack = [];

    while (i < block.length) {
      const ch = block[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (ch === '%') {
        const nl = block.indexOf('\n', i);
        i = nl === -1 ? block.length : nl + 1;
        continue;
      }
      if (ch === '(') {
        const decoded = decodePdfLiteralString(block, i, currentFont, fontMap);
        operandStack.push({ type: 'str', value: decoded.text });
        i = decoded.nextIdx;
        continue;
      }
      if (ch === '<' && block[i + 1] !== '<') {
        const decoded = decodePdfHexString(block, i, cmap);
        operandStack.push({ type: 'str', value: decoded.text });
        i = decoded.nextIdx;
        continue;
      }
      if (ch === '[') {
        const arr = [];
        i += 1;
        while (i < block.length && block[i] !== ']') {
          if (/\s/.test(block[i])) {
            i += 1;
          } else if (block[i] === '(') {
            const decoded = decodePdfLiteralString(block, i, currentFont, fontMap);
            arr.push({ type: 'str', value: decoded.text });
            i = decoded.nextIdx;
          } else if (block[i] === '<' && block[i + 1] !== '<') {
            const decoded = decodePdfHexString(block, i, cmap);
            arr.push({ type: 'str', value: decoded.text });
            i = decoded.nextIdx;
          } else {
            const start = i;
            while (i < block.length && !/[\s()[\]<>]/.test(block[i])) i += 1;
            const num = Number(block.slice(start, i));
            if (Number.isFinite(num)) arr.push({ type: 'num', value: num });
          }
        }
        if (block[i] === ']') i += 1;
        operandStack.push({ type: 'arr', value: arr });
        continue;
      }

      // Read name, number, or operator token
      const start = i;
      if (ch === '/') i += 1;
      while (i < block.length && !/[\s()[\]<>/%]/.test(block[i])) i += 1;
      const token = block.slice(start, i);
      if (!token) {
        i += 1;
        continue;
      }

      if (token.startsWith('/')) {
        operandStack.push({ type: 'name', value: token.slice(1) });
      } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
        operandStack.push({ type: 'num', value: Number(token) });
      } else {
        // Operator
        if (token === 'Tf') {
          const fontOp = operandStack.findLast(op => op.type === 'name');
          if (fontOp) currentFont = fontOp.value;
        } else if (token === 'Td' || token === 'TD') {
          const nums = operandStack.filter(op => op.type === 'num').slice(-2);
          if (nums.length === 2) {
            const dx = nums[0].value;
            const dy = nums[1].value;
            if (Math.abs(dy) > 2) {
              flushLine();
            } else if (dx > 3 && currentLine && !currentLine.endsWith(' ')) {
              currentLine += ' ';
            }
          }
        } else if (token === 'Tm') {
          const nums = operandStack.filter(op => op.type === 'num').slice(-6);
          if (nums.length === 6) {
            const y = nums[5].value;
            if (lastY !== null && Math.abs(y - lastY) > 2) {
              flushLine();
            }
            lastY = y;
          }
        } else if (token === 'T*') {
          flushLine();
        } else if (token === 'Tj' || token === "'" || token === '"') {
          if (token === "'" || token === '"') flushLine();
          const strOp = operandStack.findLast(op => op.type === 'str');
          if (strOp) currentLine += strOp.value;
        } else if (token === 'TJ') {
          const arrOp = operandStack.findLast(op => op.type === 'arr');
          if (arrOp) {
            for (const item of arrOp.value) {
              if (item.type === 'str') {
                currentLine += item.value;
              } else if (item.type === 'num' && item.value <= -180 && currentLine && !currentLine.endsWith(' ')) {
                currentLine += ' ';
              }
            }
          }
        }
        operandStack.length = 0;
      }
    }
    flushLine();
  }

  return lines.join('\n');
}

function countPdfPages(latin1Text) {
  // Count individual /Type /Page dictionary entries (excluding /Type /Pages)
  const pageMatches = latin1Text.match(/\/Type\s*\/Page(?![A-Za-z0-9_])/g);
  const directCount = pageMatches ? pageMatches.length : 0;

  // Also check /Pages /Count N in case pages are stored inside compressed ObjStm
  let maxDeclaredCount = 0;
  for (const match of latin1Text.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g)) {
    const n = Number(match[1]);
    if (Number.isFinite(n) && n > maxDeclaredCount) maxDeclaredCount = n;
  }
  return Math.max(directCount, maxDeclaredCount);
}

export async function extractTextFromPdfBytes(inputBytes, options = {}) {
  const maxInputBytes =
    typeof options.maxInputBytes === 'number' && options.maxInputBytes > 0
      ? options.maxInputBytes
      : IMPORT_LIMITS.maxInputBytes;
  const maxPages =
    typeof options.maxPages === 'number' && options.maxPages > 0
      ? options.maxPages
      : IMPORT_LIMITS.maxPdfPages;
  const warnings = [];

  let bytes;
  if (inputBytes instanceof Uint8Array) {
    bytes = inputBytes;
  } else if (inputBytes instanceof ArrayBuffer) {
    bytes = new Uint8Array(inputBytes);
  } else if (ArrayBuffer.isView(inputBytes)) {
    bytes = new Uint8Array(inputBytes.buffer, inputBytes.byteOffset, inputBytes.byteLength);
  } else {
    return { ok: false, reason: 'invalid_pdf', fallback: 'paste_text', warnings: ['Input is not binary PDF bytes.'] };
  }

  if (bytes.byteLength === 0) {
    return { ok: false, reason: 'empty_input', fallback: 'paste_text', warnings: ['PDF file is empty.'] };
  }
  if (bytes.byteLength > maxInputBytes) {
    return {
      ok: false,
      reason: 'input_too_large',
      fallback: 'paste_text',
      warnings: [`PDF exceeds maximum size of ${Math.round(maxInputBytes / (1024 * 1024))} MB.`],
    };
  }

  const decoder = new TextDecoder('latin1');
  const headerSlice = decoder.decode(bytes.subarray(0, Math.min(1024, bytes.byteLength)));
  if (!headerSlice.includes('%PDF-')) {
    return { ok: false, reason: 'invalid_pdf', fallback: 'paste_text', warnings: ['Missing %PDF- header.'] };
  }

  const rawLatin1 = decoder.decode(bytes);
  const pageCount = countPdfPages(rawLatin1);
  if (pageCount > maxPages) {
    return {
      ok: false,
      reason: 'too_many_pages',
      pageCount,
      fallback: 'paste_text',
      warnings: [`PDF has ${pageCount} pages, exceeding limit of ${maxPages}.`],
    };
  }

  // Locate and decode streams with per-stream (5 MB) and cumulative (10 MB) caps
  const decodedStreams = [];
  const fontResourceSources = [rawLatin1];
  const objStmBaseFonts = new Map();
  const cmap = new Map();
  let totalDecompressedBytes = 0;
  let searchPos = 0;

  while (searchPos < rawLatin1.length) {
    const streamIdx = rawLatin1.indexOf('stream', searchPos);
    if (streamIdx === -1) break;

    // Ensure 'stream' is not part of 'endstream'
    if (streamIdx >= 3 && rawLatin1.slice(streamIdx - 3, streamIdx) === 'end') {
      searchPos = streamIdx + 6;
      continue;
    }

    let dataStart = streamIdx + 6;
    if (rawLatin1[dataStart] === '\r' && rawLatin1[dataStart + 1] === '\n') dataStart += 2;
    else if (rawLatin1[dataStart] === '\n') dataStart += 1;
    else {
      searchPos = streamIdx + 6;
      continue;
    }

    const endStreamIdx = rawLatin1.indexOf('endstream', dataStart);
    if (endStreamIdx === -1) break;
    searchPos = endStreamIdx + 9;

    const dictWindow = rawLatin1.slice(Math.max(0, streamIdx - 512), streamIdx);
    if (/\/Subtype\s*\/Image\b/.test(dictWindow)) continue;

    let dataEnd = endStreamIdx;
    while (dataEnd > dataStart && (bytes[dataEnd - 1] === 0x0a || bytes[dataEnd - 1] === 0x0d)) {
      dataEnd -= 1;
    }

    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const streamSlice = bytes.subarray(dataStart, dataEnd);
    let textStream = '';

    if (isFlate) {
      const remainingBudget = MAX_TOTAL_DECOMPRESSED_BYTES - totalDecompressedBytes;
      if (remainingBudget <= 0) {
        return {
          ok: false,
          reason: 'input_too_large',
          pageCount,
          fallback: 'paste_text',
          warnings: ['PDF streams exceeded safe cumulative decompression size limit.'],
        };
      }
      const streamLimit = Math.min(MAX_DECOMPRESSED_STREAM_BYTES, remainingBudget);
      try {
        const inflated = await tryInflateStream(streamSlice, streamLimit);
        if (inflated) {
          totalDecompressedBytes += inflated.byteLength;
          textStream = decoder.decode(inflated);
        }
      } catch (error) {
        if (error?.message === 'decompressed_stream_too_large') {
          return {
            ok: false,
            reason: 'input_too_large',
            pageCount,
            fallback: 'paste_text',
            warnings: ['PDF stream exceeded safe decompression size limit.'],
          };
        }
      }
    } else {
      textStream = decoder.decode(streamSlice);
    }

    if (!textStream) continue;
    if (/\/Type\s*\/ObjStm\b/.test(dictWindow)) {
      extractObjStmObjects(textStream, dictWindow, objStmBaseFonts);
      fontResourceSources.push(textStream);
    } else if (textStream.includes('/BaseFont') || textStream.includes('/Font')) {
      fontResourceSources.push(textStream);
    }
    if (textStream.includes('beginbfchar') || textStream.includes('beginbfrange')) {
      parseToUnicodeCMap(textStream, cmap);
    }
    if (textStream.includes('BT') && textStream.includes('ET')) {
      decodedStreams.push(textStream);
    }
  }

  const fontMap = extractFontMap(fontResourceSources, objStmBaseFonts);
  const extractedParts = [];
  for (const contentStream of decodedStreams) {
    const part = extractTextFromContentStream(contentStream, cmap, fontMap);
    if (part) extractedParts.push(part);
  }

  const text = extractedParts
    .join('\n')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const alnumCount = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  const nonWsCount = (text.match(/\S/g) ?? []).length;
  const printableCount = (text.match(/[\x20-\x7E\u2013\u2014\u2022]/g) ?? []).length;
  const printableRatio = nonWsCount > 0 ? printableCount / Math.max(1, text.replace(/\s+/g, '').length) : 0;

  if (alnumCount < IMPORT_LIMITS.minExtractedChars || printableRatio < MIN_PRINTABLE_RATIO) {
    warnings.push('Could not extract enough readable text from PDF; please paste resume text directly.');
    return {
      ok: false,
      reason: 'scanned_or_unreadable_pdf',
      pageCount,
      fallback: 'paste_text',
      warnings,
    };
  }

  return {
    ok: true,
    text,
    pageCount: Math.max(1, pageCount),
    warnings,
  };
}

// --- LaTeX .tex to Structured Text Converter ---

function extractBraceArg(source, openBraceIdx) {
  if (source[openBraceIdx] !== '{') return null;
  let depth = 0;
  let i = openBraceIdx;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: source.slice(openBraceIdx + 1, i), endIdx: i + 1 };
      }
    }
    i += 1;
  }
  return null;
}

function cleanLatexInline(raw) {
  let text = String(raw ?? '');
  // Unwrap common formatting commands iteratively
  for (let pass = 0; pass < 4; pass += 1) {
    text = text.replace(
      /\\(?:textbf|textit|emph|underline|texttt|textsc|small|large|href\{[^}]*\}|textcolor\{[^}]*\})\{([^{}]*)\}/g,
      '$1',
    );
  }
  return text
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\textasciitilde\{\}/g, '~')
    .replace(/\\textasciicircum\{\}/g, '^')
    .replace(/\\([%&$#_{}])/g, '$1')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/\\(?:hfill|quad|qquad|vspace\{[^}]*\}|hspace\{[^}]*\}|smallskip|medskip|bigskip)/g, ' ')
    .replace(/\\\\/g, '\n')
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function parseTexToLinesAndBullets(texSource) {
  // Strip unescaped % comments
  const withoutComments = String(texSource ?? '')
    .split(/\r?\n/)
    .map(line => line.replace(/(?<!\\)%.*$/, ''))
    .join('\n');

  const bodyStart = withoutComments.indexOf('\\begin{document}');
  const bodyEnd = withoutComments.indexOf('\\end{document}');
  const body =
    bodyStart !== -1
      ? withoutComments.slice(bodyStart + '\\begin{document}'.length, bodyEnd !== -1 ? bodyEnd : undefined)
      : withoutComments;

  const lines = [];
  const texBulletMeta = new Map(); // normalized plainText -> { latexSource, latexMacro }

  const sectionSticky = /\\section\*?\{/y;
  const subheadingSticky = /\\resumeSubheading\s*\{/y;
  const projHeadingSticky = /\\resumeProjectHeading\s*\{/y;
  const resumeItemSticky = /\\(resumeItem|resumeSubItem)\s*\{/y;
  const itemSticky = /\\item\b(?:\[[^\]]*\])?\s*/y;
  const nextItemStopGlobal = /\\item\b|\\end\{(?:itemize|enumerate|resumeItemListEnd)\}|\\resumeItemListEnd\b|\\section\*?\{/g;

  const execSticky = (rx, index) => {
    rx.lastIndex = index;
    return rx.exec(body);
  };

  let i = 0;
  while (i < body.length) {
    if (body[i] === '\\') {
      const sectionMatch = execSticky(sectionSticky, i);
      if (sectionMatch) {
        const arg = extractBraceArg(body, i + sectionMatch[0].length - 1);
        if (arg) {
          lines.push(cleanLatexInline(arg.content).toUpperCase());
          i = arg.endIdx;
          continue;
        }
      }

      const subheadingMatch = execSticky(subheadingSticky, i);
      if (subheadingMatch) {
        let cursor = i + subheadingMatch[0].length - 1;
        const args = [];
        for (let a = 0; a < 4; a += 1) {
          while (cursor < body.length && /\s/.test(body[cursor])) cursor += 1;
          const arg = extractBraceArg(body, cursor);
          if (!arg) break;
          args.push(cleanLatexInline(arg.content));
          cursor = arg.endIdx;
        }
        if (args.length >= 2) {
          lines.push(`${args[0]} | ${args[1]}`);
          if (args[2] || args[3]) lines.push(`${args[2] ?? ''} | ${args[3] ?? ''}`.trim());
          i = cursor;
          continue;
        }
      }

      const projHeadingMatch = execSticky(projHeadingSticky, i);
      if (projHeadingMatch) {
        let cursor = i + projHeadingMatch[0].length - 1;
        const arg1 = extractBraceArg(body, cursor);
        if (arg1) {
          cursor = arg1.endIdx;
          while (cursor < body.length && /\s/.test(body[cursor])) cursor += 1;
          const arg2 = extractBraceArg(body, cursor);
          const heading = arg2
            ? `${cleanLatexInline(arg1.content)} | ${cleanLatexInline(arg2.content)}`
            : cleanLatexInline(arg1.content);
          lines.push(heading);
          i = arg2 ? arg2.endIdx : arg1.endIdx;
          continue;
        }
      }

      const resumeItemMatch = execSticky(resumeItemSticky, i);
      if (resumeItemMatch) {
        const macro = `\\${resumeItemMatch[1]}`;
        const arg = extractBraceArg(body, i + resumeItemMatch[0].length - 1);
        if (arg) {
          let endIdx = arg.endIdx;
          let combined = cleanLatexInline(arg.content);
          if (resumeItemMatch[1] === 'resumeSubItem') {
            let nextCursor = endIdx;
            while (nextCursor < body.length && /\s/.test(body[nextCursor])) nextCursor += 1;
            const arg2 = extractBraceArg(body, nextCursor);
            if (arg2) {
              combined = `${combined}: ${cleanLatexInline(arg2.content)}`;
              endIdx = arg2.endIdx;
            }
          }
          const rawLatex = body.slice(i, endIdx).trim();
          if (combined) {
            lines.push(`• ${combined}`);
            texBulletMeta.set(combined, { latexSource: rawLatex, latexMacro: macro });
          }
          i = endIdx;
          continue;
        }
      }

      const itemMatch = execSticky(itemSticky, i);
      if (itemMatch) {
        const start = i;
        const contentStart = i + itemMatch[0].length;
        nextItemStopGlobal.lastIndex = contentStart;
        const stopMatch = nextItemStopGlobal.exec(body);
        const end = stopMatch ? stopMatch.index : body.length;
        const rawLatex = body.slice(start, end).trim();
        const plain = cleanLatexInline(body.slice(contentStart, end));
        if (plain) {
          lines.push(`• ${plain}`);
          texBulletMeta.set(plain, { latexSource: rawLatex, latexMacro: '\\item' });
        }
        i = end;
        continue;
      }
    }

    // Plain line fallback
    const nl = body.indexOf('\n', i);
    const lineEnd = nl === -1 ? body.length : nl;
    const cleaned = cleanLatexInline(body.slice(i, lineEnd));
    if (cleaned) lines.push(cleaned);
    i = nl === -1 ? body.length : nl + 1;
  }

  return { plainText: lines.join('\n'), texBulletMeta };
}

// --- Resume Text -> Editable Multi-Track Draft Parser ---

function detectSectionHeading(line) {
  const cleaned = line.replace(/[:|•\-–—]+$/g, '').trim();
  if (cleaned.length < 3 || cleaned.length > 48) return null;
  if (/^(?:education|academic background)$/i.test(cleaned)) return 'education';
  if (/^(?:(?:work|professional|relevant|industry)\s+)?experience$/i.test(cleaned)) return 'experience';
  if (/^(?:selected\s+|technical\s+|personal\s+)?projects?$/i.test(cleaned)) return 'projects';
  if (/^(?:technical\s+)?skills(?:\s*(?:&|and)\s*(?:tools|technologies|interests))?$/i.test(cleaned)) return 'skills';
  if (/^(?:leadership|activities|awards|honors|publications|certifications|summary|objective)$/i.test(cleaned)) return 'other';
  return null;
}

const EMAIL_PATTERN_GLOBAL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PATTERN_GLOBAL = /(?:\+?\d{1,2}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g;
const URL_TOKEN_GLOBAL = /(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/)\S+/gi;

function isPiiContactLine(line) {
  return EMAIL_PATTERN.test(line) || PHONE_PATTERN.test(line) || URL_PATTERN.test(line);
}

function stripInlinePii(line) {
  return line
    .replace(EMAIL_PATTERN_GLOBAL, '')
    .replace(PHONE_PATTERN_GLOBAL, '')
    .replace(URL_TOKEN_GLOBAL, '')
    .replace(/\s*\|\s*(?=\||$)/g, '')
    .replace(/^\s*\|\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s*[|,;]\s*$/, '')
    .trim();
}

function classifyWorkCategory(roleAndOrg) {
  if (/\b(?:intern|internship|co-op|summer analyst|fellow)\b/i.test(roleAndOrg)) return 'internship';
  if (/\b(?:research assistant|undergraduate researcher|graduate researcher|lab assistant)\b/i.test(roleAndOrg)) return 'research';
  if (/\b(?:part[- ]time|teaching assistant|course assistant|tutor)\b/i.test(roleAndOrg)) return 'part_time';
  return 'full_time';
}

function extractNumbers(text) {
  const seen = new Set();
  const out = [];
  for (const m of String(text ?? '').matchAll(NUMBER_TOKEN_PATTERN)) {
    const token = m[0].trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

function extractEntities(text, skills) {
  const seen = new Set();
  const out = [];
  const add = val => {
    const clean = String(val ?? '').trim();
    const key = clean.toLowerCase();
    if (!clean || clean.length < 2 || seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  for (const s of skills) add(s);
  for (const m of String(text ?? '').matchAll(ENTITY_PATTERN)) {
    add(m[0]);
  }
  return out.slice(0, 40);
}

function inferRoleFamiliesForTrack(trackId, label, skills, text) {
  const hint = `${trackId} ${label}`.toLowerCase();
  if (/\b(?:product|pm|apm)\b/.test(hint)) return ['product', 'operations'];
  if (/\b(?:swe|eng|software|backend|frontend|fullstack|mobile|infra)\b/.test(hint)) {
    const families = ['engineering'];
    if (skills.some(s => ['LLMs', 'Machine Learning', 'PyTorch', 'TensorFlow', 'Spark', 'Snowflake'].includes(s))) {
      families.push('data_ml');
    }
    if (skills.some(s => ['Cybersecurity', 'OAuth', 'IAM', 'SOC 2'].includes(s))) {
      families.push('security');
    }
    return families;
  }
  if (/\b(?:data|ml|ai)\b/.test(hint)) return ['data_ml', 'engineering'];
  if (/\b(?:design|ux|ui)\b/.test(hint)) return ['design', 'product'];
  if (/\b(?:sec|security)\b/.test(hint)) return ['security', 'engineering'];

  const hasPm = /\b(?:product manager|roadmap|prd|a\/b testing)\b/i.test(text);
  const hasSwe = /\b(?:software engineer|backend|frontend|microservices|api)\b/i.test(text);
  if (hasPm && !hasSwe) return ['product', 'operations'];
  return ['engineering'];
}

export function parseResumeTextToDraft(rawText, options = {}, internalTexMeta = null) {
  const warnings = [];
  const sourceKind = options.sourceKind ?? 'text';
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      ok: false,
      sourceKind,
      reason: 'empty_input',
      fallback: 'paste_text',
      warnings: ['Resume text is empty.'],
    };
  }
  if (rawText.length > IMPORT_LIMITS.maxTextChars) {
    return {
      ok: false,
      sourceKind,
      reason: 'input_too_large',
      fallback: 'paste_text',
      warnings: [`Resume text exceeds maximum length of ${IMPORT_LIMITS.maxTextChars} characters.`],
    };
  }

  const trackId = String(options.trackId ?? 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'default';
  const label = typeof options.label === 'string' && options.label.trim()
    ? options.label.trim()
    : trackId.toUpperCase();

  const rawLines = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Strip top banner / contact PII lines before first section header; redact inline PII/URLs inside body sections
  const firstSectionIdx = rawLines.findIndex(line => detectSectionHeading(line) !== null);
  const contentLines = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    const inTopHeader = firstSectionIdx > 0 ? i < firstSectionIdx : (i < 3 && !/^[-•*▪◦‣]/.test(line));
    if (inTopHeader) {
      if (isPiiContactLine(line)) continue;
      if (firstSectionIdx > 0 && i < 3 && !/^[-•*▪◦‣]/.test(line)) continue;
    }
    const sanitizedLine = isPiiContactLine(line) ? stripInlinePii(line) : line;
    if (!sanitizedLine) continue;
    contentLines.push(sanitizedLine);
  }

  let currentSection = 'other';
  const education = [];
  const workHistory = [];
  const projects = [];
  const bulletBank = [];
  const projectTextLines = [];
  const skillSectionLines = [];

  let activeWork = null;
  let activeWorkHasBullets = false;
  let activeProject = null;
  let activeBullet = null;
  let expBulletCount = 0;
  let projBulletCount = 0;

  const appendToActiveBullet = continuation => {
    if (!activeBullet) return;
    const joined = activeBullet.rawText.endsWith('-') && /^[a-z]/.test(continuation)
      ? `${activeBullet.rawText.slice(0, -1)}${continuation}`
      : `${activeBullet.rawText} ${continuation}`;
    activeBullet.rawText = joined.replace(/\s+/g, ' ').trim();
    const updatedSkills = extractCanonicalSkills(activeBullet.rawText);
    activeBullet.skills = updatedSkills;
    activeBullet.verifiedNumbers = extractNumbers(activeBullet.rawText);
    activeBullet.verifiedEntities = extractEntities(activeBullet.rawText, updatedSkills);
    if (activeBullet.section === 'projects' && activeProject) {
      for (const s of updatedSkills) {
        if (!activeProject.techStack.includes(s)) activeProject.techStack.push(s);
      }
    }
  };

  for (const line of contentLines) {
    const heading = detectSectionHeading(line);
    if (heading) {
      currentSection = heading;
      activeWork = null;
      activeWorkHasBullets = false;
      activeProject = null;
      activeBullet = null;
      continue;
    }

    const isBullet = /^[-•*▪◦‣]\s*/.test(line);
    const strippedLine = line.replace(/^[-•*▪◦‣]\s*/, '').trim();
    if (!strippedLine) continue;

    if (currentSection === 'skills') {
      skillSectionLines.push(strippedLine);
      continue;
    }

    if (currentSection === 'education') {
      const gpaMatch = strippedLine.match(/\bGPA[:\s]*(\d\.\d{1,2}(?:\s*\/\s*\d\.\d{1,2})?)/i);
      const gradMatch = strippedLine.match(/\b(?:(?:Expected\s+)?(?:May|Jun(?:e)?|Aug(?:ust)?|Dec(?:ember)?)\s+\d{4}|\d{4}\s*[-–—]\s*\d{4})\b/i);
      const degreeMatch = strippedLine.match(/\b(?:B\.?S\.?|B\.?A\.?|M\.?S\.?|M\.?Eng\.?|MBA|Ph\.?D\.?|Bachelor(?:'s)?|Master(?:'s)?)\b[^|,;]*/i);
      if (/\b(?:University|College|Institute|School|Polytechnic)\b/i.test(strippedLine)) {
        education.push({
          id: `edu-${education.length + 1}`,
          institution: strippedLine.replace(gradMatch?.[0] ?? '', '').replace(/\s*[|–—-]\s*$/, '').trim().slice(0, 140),
          degree: degreeMatch ? degreeMatch[0].trim() : '',
          field: '',
          graduationDate: gradMatch ? gradMatch[0].trim() : '',
          gpa: gpaMatch ? gpaMatch[1].trim() : null,
        });
      } else if (education.length > 0 && (degreeMatch || gpaMatch)) {
        const lastEdu = education[education.length - 1];
        if (degreeMatch && !lastEdu.degree) lastEdu.degree = degreeMatch[0].trim();
        if (gpaMatch && !lastEdu.gpa) lastEdu.gpa = gpaMatch[1].trim();
        if (gradMatch && !lastEdu.graduationDate) lastEdu.graduationDate = gradMatch[0].trim();
      }
      continue;
    }

    if (currentSection === 'experience') {
      if (isBullet) {
        expBulletCount += 1;
        const bulletSkills = extractCanonicalSkills(strippedLine);
        const texMeta = internalTexMeta?.get(strippedLine) ?? null;
        const bullet = {
          id: `${trackId}-exp-${String(expBulletCount).padStart(2, '0')}`,
          trackId,
          section: 'experience',
          organization: activeWork?.organization ?? '',
          roleOrProject: activeWork?.role ?? '',
          dates: activeWork ? [activeWork.startDate, activeWork.endDate].filter(Boolean).join(' – ') : '',
          rawText: strippedLine,
          latexSource: texMeta?.latexSource ?? null,
          latexMacro: texMeta?.latexMacro ?? '\\item',
          verifiedNumbers: extractNumbers(strippedLine),
          verifiedEntities: extractEntities(strippedLine, bulletSkills),
          skills: bulletSkills,
        };
        bulletBank.push(bullet);
        activeBullet = bullet;
        activeWorkHasBullets = true;
        continue;
      }

      const dateMatch = DATE_RANGE_PATTERN.exec(strippedLine);

      // Wrapped bullet continuation line in PDF/plain-text extraction
      if (
        !dateMatch &&
        activeBullet &&
        (/^[a-z0-9,(%]/.test(strippedLine) || !/[.!?]$/.test(activeBullet.rawText))
      ) {
        appendToActiveBullet(strippedLine);
        continue;
      }

      activeBullet = null;

      if (dateMatch) {
        const startDate = dateMatch[1].trim();
        const endDate = dateMatch[2].trim();
        const headerWithoutDates = strippedLine.replace(dateMatch[0], '').replace(/\s*[|,–—-]+\s*$/, '').trim();
        const parts = headerWithoutDates.split(/\s*[|—–]\s*|\s+-\s+/).map(p => p.trim()).filter(Boolean);

        if (activeWork && !activeWork.startDate && !activeWorkHasBullets && parts.length <= 1) {
          activeWork.startDate = startDate;
          activeWork.endDate = endDate;
          activeWork.durationMonths = computeEntryDurationMonths(startDate, endDate);
          if (parts[0] && !activeWork.role) activeWork.role = parts[0];
          activeWork.category = classifyWorkCategory(`${activeWork.role} ${activeWork.organization}`);
        } else {
          const organization = parts.length >= 2 ? parts[1] : (parts[0] ?? headerWithoutDates);
          const role = parts.length >= 2 ? parts[0] : '';
          const entry = {
            id: `${trackId}-work-${workHistory.length + 1}`,
            organization,
            role,
            category: classifyWorkCategory(`${role} ${organization}`),
            startDate,
            endDate,
            durationMonths: computeEntryDurationMonths(startDate, endDate),
            location: parts[2] ?? '',
          };
          workHistory.push(entry);
          activeWork = entry;
          activeWorkHasBullets = false;
        }
      } else if (activeWork && !activeWorkHasBullets && !activeWork.role) {
        // Second line of Overleaf 2-line experience header: Role + optional Location
        const parts = strippedLine.split(/\s*[|—–]\s*|\s+-\s+/).map(p => p.trim()).filter(Boolean);
        activeWork.role = parts[0] ?? strippedLine;
        if (parts[1] && !activeWork.location) activeWork.location = parts[1];
        activeWork.category = classifyWorkCategory(`${activeWork.role} ${activeWork.organization}`);
      } else {
        const parts = strippedLine.split(/\s*[|—–]\s*|\s+-\s+/).map(p => p.trim()).filter(Boolean);
        const entry = {
          id: `${trackId}-work-${workHistory.length + 1}`,
          organization: parts[0] ?? strippedLine,
          role: parts[1] ?? '',
          category: classifyWorkCategory(strippedLine),
          startDate: '',
          endDate: '',
          durationMonths: 0,
          location: parts[2] ?? '',
        };
        workHistory.push(entry);
        activeWork = entry;
        activeWorkHasBullets = false;
      }
      continue;
    }

    if (currentSection === 'projects') {
      projectTextLines.push(strippedLine);
      if (isBullet) {
        projBulletCount += 1;
        const bulletSkills = extractCanonicalSkills(strippedLine);
        const texMeta = internalTexMeta?.get(strippedLine) ?? null;
        if (activeProject) {
          for (const s of bulletSkills) {
            if (!activeProject.techStack.includes(s)) activeProject.techStack.push(s);
          }
        }
        const bullet = {
          id: `${trackId}-proj-${String(projBulletCount).padStart(2, '0')}`,
          trackId,
          section: 'projects',
          organization: activeProject?.name ?? '',
          roleOrProject: activeProject?.name ?? '',
          dates: activeProject?.dates ?? '',
          rawText: strippedLine,
          latexSource: texMeta?.latexSource ?? null,
          latexMacro: texMeta?.latexMacro ?? '\\item',
          verifiedNumbers: extractNumbers(strippedLine),
          verifiedEntities: extractEntities(strippedLine, bulletSkills),
          skills: bulletSkills,
        };
        bulletBank.push(bullet);
        activeBullet = bullet;
      } else {
        const dateMatch = DATE_RANGE_PATTERN.exec(strippedLine);
        if (
          !dateMatch &&
          activeBullet &&
          (/^[a-z0-9,(%]/.test(strippedLine) || !/[.!?]$/.test(activeBullet.rawText))
        ) {
          appendToActiveBullet(strippedLine);
          continue;
        }
        activeBullet = null;
        const cleanHeader = dateMatch ? strippedLine.replace(dateMatch[0], '').trim() : strippedLine;
        const parts = cleanHeader.split(/\s*\|\s*/).map(p => p.trim()).filter(Boolean);
        const name = (parts[0] ?? cleanHeader).replace(/[–—|,-]+$/, '').trim();
        const techStack = extractCanonicalSkills(cleanHeader);
        const proj = {
          id: `${trackId}-proj-${projects.length + 1}`,
          name,
          techStack,
          dates: dateMatch ? dateMatch[0].trim() : '',
        };
        projects.push(proj);
        activeProject = proj;
      }
    }
  }

  // Extract canonical skills across sanitized content (excluding PII lines)
  const sanitizedBody = contentLines.join('\n');
  const suggestedSkillsSet = new Set(extractCanonicalSkills(sanitizedBody));
  for (const sLine of skillSectionLines) {
    for (const s of extractCanonicalSkills(sLine)) suggestedSkillsSet.add(s);
  }
  const suggestedSkills = [...suggestedSkillsSet];

  // Project tags come strictly from projects section + project techStacks (never inflate tenure)
  const projectTagsSet = new Set(extractCanonicalSkills(projectTextLines.join('\n')));
  for (const proj of projects) {
    for (const tech of proj.techStack) projectTagsSet.add(normalizeSkill(tech));
  }
  const suggestedProjectTags = [...projectTagsSet];

  // Domain keywords
  const suggestedDomainKeywords = [];
  for (const { keyword, pattern } of DOMAIN_KEYWORD_PATTERNS) {
    if (pattern.test(sanitizedBody)) suggestedDomainKeywords.push(keyword);
  }

  const suggestedRoleFamilies = inferRoleFamiliesForTrack(trackId, label, suggestedSkills, sanitizedBody);
  const tenure = computeTenureSummary(workHistory, projects);

  return {
    ok: true,
    sourceKind,
    warnings,
    draft: {
      trackId,
      label,
      suggestedSkills,
      suggestedProjectTags,
      suggestedDomainKeywords,
      suggestedRoleFamilies,
      suggestedFullTimeYears: tenure.suggestedFullTimeYears,
      internshipMonths: tenure.internshipMonths,
      education,
      workHistory,
      projects,
      bulletBank,
    },
  };
}

export async function importResumeInput(input, options = {}) {
  if (!input || typeof input !== 'object') {
    return {
      ok: false,
      sourceKind: 'text',
      reason: 'empty_input',
      fallback: 'paste_text',
      warnings: ['No resume input provided.'],
    };
  }

  if (input.kind === 'pdf') {
    const extracted = await extractTextFromPdfBytes(input.bytes, options);
    if (!extracted.ok) {
      return {
        ok: false,
        sourceKind: 'pdf',
        reason: extracted.reason,
        fallback: 'paste_text',
        warnings: extracted.warnings,
      };
    }
    const parsed = parseResumeTextToDraft(extracted.text, { ...options, sourceKind: 'pdf' });
    return {
      ...parsed,
      warnings: [...extracted.warnings, ...(parsed.warnings ?? [])],
    };
  }

  if (input.kind === 'tex') {
    if (typeof input.text !== 'string' || !input.text.trim()) {
      return {
        ok: false,
        sourceKind: 'tex',
        reason: 'empty_input',
        fallback: 'paste_text',
        warnings: ['LaTeX source is empty.'],
      };
    }
    if (new TextEncoder().encode(input.text).byteLength > IMPORT_LIMITS.maxInputBytes) {
      return {
        ok: false,
        sourceKind: 'tex',
        reason: 'input_too_large',
        fallback: 'paste_text',
        warnings: ['LaTeX source exceeds maximum 2 MB limit.'],
      };
    }
    const { plainText, texBulletMeta } = parseTexToLinesAndBullets(input.text);
    return parseResumeTextToDraft(plainText, { ...options, sourceKind: 'tex' }, texBulletMeta);
  }

  return parseResumeTextToDraft(input.text, { ...options, sourceKind: 'text' });
}
