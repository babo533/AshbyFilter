export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 10;

async function inflateBytes(bytes) {
  if (typeof DecompressionStream === 'function') {
    for (const fmt of ['deflate', 'deflate-raw']) {
      try {
        const ds = new DecompressionStream(fmt);
        const writer = ds.writable.getWriter();
        writer.write(bytes);
        writer.close();
        const buf = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(buf);
      } catch {
        // Try next format or trimmed stream
      }
    }
    return null;
  }
  const zlib = await import('node:zlib');
  try {
    return new Uint8Array(zlib.inflateSync(bytes));
  } catch {
    try {
      return new Uint8Array(zlib.inflateRawSync(bytes));
    } catch {
      return null;
    }
  }
}

function bytesToLatin1(bytes) {
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return parts.join('');
}

function trimStreamWhitespace(slice) {
  let start = 0;
  let end = slice.length;
  if (slice[start] === 13 && slice[start + 1] === 10) start += 2;
  else if (slice[start] === 10 || slice[start] === 13) start += 1;
  while (end > start && (slice[end - 1] === 10 || slice[end - 1] === 13 || slice[end - 1] === 32)) {
    end -= 1;
  }
  return slice.subarray(start, end);
}

function decodeHexToUnicode(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? clean + '0' : clean;
  if (padded.length >= 4 && padded.length % 4 === 0) {
    let out = '';
    for (let i = 0; i < padded.length; i += 4) {
      const code = parseInt(padded.slice(i, i + 4), 16);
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

function parseToUnicodeCMap(cmapText) {
  const map = new Map();
  let maxKeyLen = 2;

  const bfCharRe = /beginbfchar\s*([\s\S]*?)endbfchar/g;
  let block;
  while ((block = bfCharRe.exec(cmapText)) !== null) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let m;
    while ((m = pairRe.exec(block[1])) !== null) {
      const src = m[1].toLowerCase();
      maxKeyLen = Math.max(maxKeyLen, src.length);
      map.set(src, decodeHexToUnicode(m[2]));
    }
  }

  const bfRangeRe = /beginbfrange\s*([\s\S]*?)endbfrange/g;
  while ((block = bfRangeRe.exec(cmapText)) !== null) {
    const rangeArrayRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/g;
    let m;
    while ((m = rangeArrayRe.exec(block[1])) !== null) {
      const start = parseInt(m[1], 16);
      const end = parseInt(m[2], 16);
      const keyLen = m[1].length;
      maxKeyLen = Math.max(maxKeyLen, keyLen);
      const targets = [...m[3].matchAll(/<([0-9a-fA-F]+)>/g)];
      for (let idx = 0; idx <= end - start && idx < targets.length && idx < 4096; idx++) {
        const key = (start + idx).toString(16).padStart(keyLen, '0');
        map.set(key, decodeHexToUnicode(targets[idx][1]));
      }
    }

    const cleaned = block[1].replace(rangeArrayRe, '');
    const rangeScalarRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    while ((m = rangeScalarRe.exec(cleaned)) !== null) {
      const start = parseInt(m[1], 16);
      const end = parseInt(m[2], 16);
      const keyLen = m[1].length;
      maxKeyLen = Math.max(maxKeyLen, keyLen);
      const baseDst = parseInt(m[3], 16);
      for (let idx = 0; idx <= end - start && idx < 4096; idx++) {
        const key = (start + idx).toString(16).padStart(keyLen, '0');
        map.set(key, String.fromCodePoint(baseDst + idx));
      }
    }
  }

  return map.size ? { map, keyLen: maxKeyLen >= 4 ? 4 : 2 } : null;
}

function decodeLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[++i];
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else if (next === 'b' || next === 'f') out += '';
      else if (next === '\r') {
        if (raw[i + 1] === '\n') i++;
      } else if (next === '\n') {
        // escaped newline continuation
      } else if (next >= '0' && next <= '7') {
        let oct = next;
        if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
        if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else {
        out += next;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodeHexString(hex, cmap) {
  const clean = hex.replace(/\s+/g, '').toLowerCase();
  if (!clean) return '';
  if (clean.startsWith('feff') && clean.length >= 8) {
    return decodeHexToUnicode(clean.slice(4));
  }
  if (cmap) {
    const step = cmap.keyLen;
    let out = '';
    for (let i = 0; i + step <= clean.length; i += step) {
      const code = clean.slice(i, i + step);
      if (cmap.map.has(code)) {
        out += cmap.map.get(code);
      } else if (step === 4 && cmap.map.has(code.slice(2))) {
        out += cmap.map.get(code.slice(2));
      } else {
        const val = parseInt(code, 16);
        if (val >= 32 && val <= 126) out += String.fromCharCode(val);
      }
    }
    return out;
  }
  let out = '';
  for (let i = 0; i + 2 <= clean.length; i += 2) {
    const val = parseInt(clean.slice(i, i + 2), 16);
    if (val >= 32 && val !== 127) out += String.fromCharCode(val);
  }
  return out;
}

function extractTextFromContentStream(streamText, fontMaps, fallbackCMap) {
  const lines = [];
  let curLine = '';
  let inText = false;
  let currentFont = null;
  let currentFontSize = 12;
  let lastEmitChars = 0;
  let lastY = null;

  const pushLine = () => {
    const trimmed = curLine.replace(/\s+/g, ' ').trim();
    if (trimmed) lines.push(trimmed);
    curLine = '';
    lastEmitChars = 0;
  };

  let i = 0;
  const len = streamText.length;
  const tokens = [];

  while (i < len) {
    const ch = streamText[i];
    if (ch <= ' ') {
      i++;
      continue;
    }
    if (ch === '%') {
      while (i < len && streamText[i] !== '\n' && streamText[i] !== '\r') i++;
      continue;
    }
    if (ch === '(') {
      let depth = 1;
      let start = ++i;
      while (i < len && depth > 0) {
        if (streamText[i] === '\\') {
          i += 2;
          continue;
        }
        if (streamText[i] === '(') depth++;
        else if (streamText[i] === ')') depth--;
        i++;
      }
      tokens.push({ type: 'str', val: decodeLiteralString(streamText.slice(start, Math.max(start, i - 1))) });
      continue;
    }
    if (ch === '<') {
      if (streamText[i + 1] === '<') {
        let depth = 1;
        i += 2;
        while (i < len && depth > 0) {
          if (streamText[i] === '<' && streamText[i + 1] === '<') {
            depth++;
            i += 2;
          } else if (streamText[i] === '>' && streamText[i + 1] === '>') {
            depth--;
            i += 2;
          } else {
            i++;
          }
        }
        continue;
      }
      const start = ++i;
      while (i < len && streamText[i] !== '>') i++;
      tokens.push({ type: 'hex', val: streamText.slice(start, i) });
      i++;
      continue;
    }
    if (ch === '[' || ch === ']') {
      tokens.push({ type: ch });
      i++;
      continue;
    }
    if (ch === '/') {
      const start = i++;
      while (i < len && streamText[i] > ' ' && !'()<>[]{}/%'.includes(streamText[i])) i++;
      tokens.push({ type: 'name', val: streamText.slice(start, i) });
      continue;
    }
    const start = i;
    while (i < len && streamText[i] > ' ' && !'()<>[]{}/%'.includes(streamText[i])) i++;
    const word = streamText.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'num', val: Number(word) });
    } else {
      tokens.push({ type: 'op', val: word });
    }
  }

  const getCMap = () => (currentFont && fontMaps.get(currentFont)) || fallbackCMap;

  const appendText = text => {
    if (!text) return;
    curLine += text;
    lastEmitChars += text.length;
  };

  const stack = [];
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.type === 'str' || tok.type === 'hex' || tok.type === 'num' || tok.type === 'name') {
      stack.push(tok);
      continue;
    }
    if (tok.type === '[') {
      const arr = [];
      t++;
      while (t < tokens.length && tokens[t].type !== ']') {
        arr.push(tokens[t]);
        t++;
      }
      stack.push({ type: 'arr', val: arr });
      continue;
    }
    if (tok.type !== 'op') continue;

    const op = tok.val;
    if (op === 'BT') {
      inText = true;
      lastY = null;
      lastEmitChars = 0;
    } else if (op === 'ET') {
      pushLine();
      inText = false;
    } else if (inText) {
      if (op === 'Tf' && stack.length >= 2) {
        const fontTok = stack[stack.length - 2];
        const sizeTok = stack[stack.length - 1];
        if (fontTok?.type === 'name') currentFont = fontTok.val;
        if (sizeTok?.type === 'num' && sizeTok.val > 0) currentFontSize = sizeTok.val;
      } else if ((op === 'Td' || op === 'TD') && stack.length >= 2) {
        const dx = stack[stack.length - 2]?.val;
        const dy = stack[stack.length - 1]?.val;
        if (typeof dy === 'number' && Math.abs(dy) > 2) {
          pushLine();
        } else if (
          typeof dx === 'number' &&
          lastEmitChars > 0 &&
          curLine &&
          !curLine.endsWith(' ') &&
          dx > lastEmitChars * currentFontSize * 0.72 + currentFontSize * 0.45
        ) {
          curLine += ' ';
        }
        lastEmitChars = 0;
      } else if (op === 'T*') {
        pushLine();
      } else if (op === 'Tm' && stack.length >= 6) {
        const y = stack[stack.length - 1]?.val;
        if (typeof y === 'number') {
          if (lastY !== null && Math.abs(y - lastY) > 2) pushLine();
          else if (curLine && !curLine.endsWith(' ')) curLine += ' ';
          lastY = y;
        }
        lastEmitChars = 0;
      } else if (op === 'Tj' && stack.length >= 1) {
        const arg = stack[stack.length - 1];
        if (arg?.type === 'str') appendText(arg.val);
        else if (arg?.type === 'hex') appendText(decodeHexString(arg.val, getCMap()));
      } else if ((op === "'" || op === '"') && stack.length >= 1) {
        pushLine();
        const arg = stack[stack.length - 1];
        if (arg?.type === 'str') appendText(arg.val);
        else if (arg?.type === 'hex') appendText(decodeHexString(arg.val, getCMap()));
      } else if (op === 'TJ' && stack.length >= 1) {
        const arg = stack[stack.length - 1];
        if (arg?.type === 'arr') {
          const cmap = getCMap();
          for (const item of arg.val) {
            if (item.type === 'str') appendText(item.val);
            else if (item.type === 'hex') appendText(decodeHexString(item.val, cmap));
            else if (item.type === 'num' && item.val <= -200 && curLine && !curLine.endsWith(' ')) {
              curLine += ' ';
            }
          }
        }
      }
    }
    stack.length = 0;
  }

  pushLine();
  return lines.join('\n');
}

function parseIndirectObjects(rawLatin1, bytes) {
  const objects = new Map();
  const objRe = /(?:^|[\r\n])\s*(\d+)\s+(\d+)\s+obj\b/g;
  const matches = [];
  let m;
  while ((m = objRe.exec(rawLatin1)) !== null) {
    matches.push({ id: `${m[1]} ${m[2]}`, bodyStart: m.index + m[0].length });
  }

  for (let idx = 0; idx < matches.length; idx++) {
    const start = matches[idx].bodyStart;
    const endLimit = idx + 1 < matches.length ? matches[idx + 1].bodyStart : rawLatin1.length;
    const slice = rawLatin1.slice(start, endLimit);
    const endObjPos = slice.search(/\bendobj\b/);
    const body = endObjPos !== -1 ? slice.slice(0, endObjPos) : slice;

    const streamTag = body.search(/<<[\s\S]*?>>\s*stream\r?\n?/);
    if (streamTag !== -1) {
      const streamMatch = /stream(?:\r\n|\n|\r)/.exec(body);
      const endStreamPos = body.lastIndexOf('endstream');
      if (streamMatch && endStreamPos > streamMatch.index) {
        const dict = body.slice(0, streamMatch.index);
        const absStreamStart = start + streamMatch.index + streamMatch[0].length;
        const absStreamEnd = start + endStreamPos;
        const rawStream = trimStreamWhitespace(bytes.subarray(absStreamStart, absStreamEnd));
        objects.set(matches[idx].id, { dict, rawStream, body: dict });
        continue;
      }
    }
    objects.set(matches[idx].id, { dict: body, rawStream: null, body });
  }
  return objects;
}

async function resolveStreamText(obj) {
  if (!obj?.rawStream) return '';
  const isFlate = /\/Filter\s*(?:\[[^\]]*\/FlateDecode|\/FlateDecode\b)/i.test(obj.dict);
  if (isFlate) {
    const inflated = await inflateBytes(obj.rawStream);
    return inflated ? bytesToLatin1(inflated) : '';
  }
  return bytesToLatin1(obj.rawStream);
}

export async function extractTextFromPdf(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input ?? 0);
  if (bytes.byteLength > MAX_PDF_BYTES) {
    return {
      ok: false,
      reason: 'too_large',
      message: 'PDF exceeds the 5 MB limit. Paste your resume text instead.',
    };
  }
  const headText = bytesToLatin1(bytes.subarray(0, Math.min(1024, bytes.byteLength)));
  if (!headText.includes('%PDF-')) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'This file is not a valid PDF document.',
    };
  }

  const rawLatin1 = bytesToLatin1(bytes);
  const objects = parseIndirectObjects(rawLatin1, bytes);

  // Unpack PDF 1.5+ /ObjStm object streams
  for (const obj of [...objects.values()]) {
    if (!obj.rawStream || !/\/Type\s*\/ObjStm\b/.test(obj.dict)) continue;
    const firstMatch = obj.dict.match(/\/First\s+(\d+)/);
    const nMatch = obj.dict.match(/\/N\s+(\d+)/);
    if (!firstMatch || !nMatch) continue;
    const first = Number(firstMatch[1]);
    const count = Number(nMatch[1]);
    const unpacked = await resolveStreamText(obj);
    if (!unpacked || unpacked.length <= first) continue;
    const headerNums = unpacked.slice(0, first).trim().split(/\s+/).map(Number);
    for (let k = 0; k < count && 2 * k + 1 < headerNums.length; k++) {
      const objNum = headerNums[2 * k];
      const relOffset = headerNums[2 * k + 1];
      const bodyStart = first + relOffset;
      const bodyEnd = 2 * k + 3 < headerNums.length ? first + headerNums[2 * k + 3] : unpacked.length;
      const body = unpacked.slice(bodyStart, bodyEnd).trim();
      objects.set(`${objNum} 0`, { dict: body, rawStream: null, body });
    }
  }

  // Decode all streams once and collect CMaps
  const decodedStreams = new Map();
  const cmapsById = new Map();
  const mergedCMapEntries = new Map();
  let mergedKeyLen = 2;

  for (const [id, obj] of objects) {
    if (!obj.rawStream || /\/Type\s*\/ObjStm\b/.test(obj.dict) || /\/Subtype\s*\/Image\b/.test(obj.dict)) continue;
    const text = await resolveStreamText(obj);
    if (!text) continue;
    decodedStreams.set(id, text);
    if (text.includes('begincmap') || text.includes('beginbfchar') || text.includes('beginbfrange')) {
      const parsed = parseToUnicodeCMap(text);
      if (parsed) {
        cmapsById.set(id, parsed);
        mergedKeyLen = Math.max(mergedKeyLen, parsed.keyLen);
        for (const [k, v] of parsed.map) mergedCMapEntries.set(k, v);
      }
    }
  }

  const fallbackCMap = mergedCMapEntries.size
    ? { map: mergedCMapEntries, keyLen: mergedKeyLen >= 4 ? 4 : 2 }
    : null;

  // Map font resource names -> ToUnicode CMap
  const fontMaps = new Map();
  const resolveFontDict = refId => {
    const fontObj = objects.get(refId);
    if (!fontObj) return null;
    const tu = fontObj.body.match(/\/ToUnicode\s+(\d+\s+\d+)\s+R/);
    if (tu && cmapsById.has(tu[1])) return cmapsById.get(tu[1]);
    return null;
  };

  for (const obj of objects.values()) {
    const fontBlock = obj.body.match(/\/Font\s*<<([\s\S]*?)>>/);
    if (fontBlock) {
      for (const fm of fontBlock[1].matchAll(/(\/[A-Za-z0-9_.-]+)\s+(\d+\s+\d+)\s+R/g)) {
        const cmap = resolveFontDict(fm[2]);
        if (cmap) fontMaps.set(fm[1], cmap);
      }
    }
  }

  // Collect page content stream lists
  const pageContentLists = [];
  for (const obj of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(obj.body) || /\/Type\s*\/Pages\b/.test(obj.body)) continue;
    const arrMatch = obj.body.match(/\/Contents\s*\[([\s\S]*?)\]/);
    if (arrMatch) {
      const refs = [...arrMatch[1].matchAll(/(\d+\s+\d+)\s+R/g)].map(m => m[1]);
      if (refs.length) pageContentLists.push(refs);
      continue;
    }
    const singleMatch = obj.body.match(/\/Contents\s+(\d+\s+\d+)\s+R/);
    if (singleMatch) pageContentLists.push([singleMatch[1]]);
  }

  if (!pageContentLists.length) {
    for (const [id, text] of decodedStreams) {
      if (!cmapsById.has(id) && /\bBT\b[\s\S]*?\b(?:Tj|TJ)\b/.test(text)) {
        pageContentLists.push([id]);
      }
    }
  }

  const totalPages = pageContentLists.length;
  const limitedPages = pageContentLists.slice(0, MAX_PDF_PAGES);
  const pageTexts = [];
  for (const refs of limitedPages) {
    const combinedStream = refs.map(ref => decodedStreams.get(ref) ?? '').join('\n');
    const extracted = extractTextFromContentStream(combinedStream, fontMaps, fallbackCMap);
    if (extracted) pageTexts.push(extracted);
  }

  const text = pageTexts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const alphaCount = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  if (alphaCount < 40) {
    return {
      ok: false,
      reason: 'scanned',
      message: 'No selectable text found — this PDF may be scanned or image-only. Paste your resume text instead.',
    };
  }

  return {
    ok: true,
    text,
    pageCount: totalPages || 1,
    truncated: totalPages > MAX_PDF_PAGES,
  };
}
