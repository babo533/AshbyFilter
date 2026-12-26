import { normalizeWorkMode } from './filters.mjs';
import { extractCanonicalSkills, matchesSkillTerm, normalizeSkill } from './skills-taxonomy.mjs';

export const OVERLEAF_VERSION = '1.0.0';

const ASHBY_ORIGIN = 'https://jobs.ashbyhq.com';
const SAFE_LATEX_ESCAPE_MAP = Object.freeze({
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  '$': '\\$',
  '#': '\\#',
  '_': '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '–': '--',
  '—': '---',
});

const DANGEROUS_TEX_COMMANDS = new Set([
  'write18',
  'immediate',
  'openin',
  'openout',
  'read',
  'write',
  'closein',
  'closeout',
  'input',
  'include',
  'includeonly',
  'catcode',
  'def',
  'edef',
  'gdef',
  'xdef',
  'let',
  'csname',
  'endcsname',
  'expandafter',
  'directlua',
  'luaexec',
  'shellescape',
  'special',
  'newwrite',
  'newread',
  'verbatiminput',
  'lstinputlisting',
]);

const ALLOWED_BULLET_COMMANDS = new Set([
  'item',
  'resumeItem',
  'resumeSubItem',
  'textbf',
  'emph',
  'textit',
  'textbackslash',
  'textasciitilde',
  'textasciicircum',
]);

const NUMBER_TOKEN_REGEX = /(?<![A-Za-z0-9_])[$€£]?\d+(?:[,.]\d+)*(?:(?:\+|%|x|k|m|b)?\s*[-–—]\s*[$€£]?\d+(?:[,.]\d+)*)?(?:\+|%|x|k|m|b)?(?![A-Za-z0-9_])/gi;
const PROPER_ENTITY_REGEX = /\b(?:[A-Z][A-Za-z0-9+#./-]{1,}|[A-Z]{2,})\b/g;
const WORD_TOKEN_REGEX = /[a-z0-9]{3,}/gi;

const ASHBY_JOB_PATH_REGEX = /^\/([a-z0-9][a-z0-9._-]{0,99})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i;
const ASHBY_APPLY_PATH_REGEX = /^\/([a-z0-9][a-z0-9._-]{0,99})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/application)?\/?$/i;

function sanitizeAshbyUrl(rawUrl, { allowApplicationSuffix = false } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.origin !== ASHBY_ORIGIN || parsed.username || parsed.password) return '';
    const pattern = allowApplicationSuffix ? ASHBY_APPLY_PATH_REGEX : ASHBY_JOB_PATH_REGEX;
    if (!pattern.test(parsed.pathname)) return '';
    return parsed.origin + parsed.pathname.replace(/\/$/, '');
  } catch {
    return '';
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isUnescapedPercent(source, idx) {
  if (source[idx] !== '%') return false;
  let slashes = 0;
  let j = idx - 1;
  while (j >= 0 && source[j] === '\\') {
    slashes += 1;
    j -= 1;
  }
  return slashes % 2 === 0;
}

function stripTexComments(source) {
  const str = String(source ?? '');
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (isUnescapedPercent(str, i)) {
      const nl = str.indexOf('\n', i);
      if (nl === -1) break;
      out += '\n';
      i = nl + 1;
      continue;
    }
    out += str[i];
    i += 1;
  }
  return out;
}

function extractBraceArg(source, openBraceIdx, limit = source.length) {
  if (source[openBraceIdx] !== '{') return null;
  let depth = 0;
  let i = openBraceIdx;
  while (i < limit) {
    const ch = source[i];
    if (isUnescapedPercent(source, i)) {
      const nl = source.indexOf('\n', i);
      i = nl === -1 || nl >= limit ? limit : nl + 1;
      continue;
    }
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

export function escapeLatex(text) {
  return String(text ?? '').replace(/[\\&%$#_{}~^–—]/g, ch => SAFE_LATEX_ESCAPE_MAP[ch] ?? ch);
}

function unwrapAllowedMacros(latex) {
  let current = String(latex ?? '').trim();

  // Strip outer \resumeItem{...} or \resumeSubItem{...}{...} or \item
  const resumeItemMatch = current.match(/^\\resumeItem\s*\{/);
  if (resumeItemMatch) {
    const arg = extractBraceArg(current, resumeItemMatch[0].length - 1);
    if (arg && arg.endIdx === current.length) {
      current = arg.content;
    }
  } else {
    const resumeSubItemMatch = current.match(/^\\resumeSubItem\s*\{/);
    if (resumeSubItemMatch) {
      const arg1 = extractBraceArg(current, resumeSubItemMatch[0].length - 1);
      if (arg1) {
        let cursor = arg1.endIdx;
        while (cursor < current.length && /\s/.test(current[cursor])) cursor += 1;
        const arg2 = extractBraceArg(current, cursor);
        if (arg2 && arg2.endIdx === current.length) {
          current = `${arg1.content}: ${arg2.content}`;
        }
      }
    } else {
      current = current.replace(/^\\item\b(?:\[[^\]]*\])?\s*/, '');
    }
  }

  // Iteratively unwrap brace-balanced \textbf{...}, \emph{...}, \textit{...}
  for (let pass = 0; pass < 6; pass += 1) {
    let changed = false;
    let out = '';
    let i = 0;
    while (i < current.length) {
      if (current[i] === '\\') {
        const macroMatch = current.slice(i, i + 12).match(/^\\(textbf|emph|textit)\s*\{/);
        if (macroMatch) {
          const arg = extractBraceArg(current, i + macroMatch[0].length - 1);
          if (arg) {
            out += arg.content;
            i = arg.endIdx;
            changed = true;
            continue;
          }
        }
      }
      out += current[i];
      i += 1;
    }
    current = out;
    if (!changed) break;
  }

  return current;
}

export function unescapeLatexToPlain(latex) {
  const withoutComments = stripTexComments(latex);
  const unwrapped = unwrapAllowedMacros(withoutComments);
  return unwrapped
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\textasciitilde\{\}/g, '~')
    .replace(/\\textasciicircum\{\}/g, '^')
    .replace(/\\([%&$#_{}])/g, '$1')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasSafeLatexSyntax(latex) {
  const reasons = [];
  if (typeof latex !== 'string' || !latex.trim()) {
    return { safe: false, reasons: ['unsafe_latex_syntax'] };
  }

  let depth = 0;
  let i = 0;
  let syntaxBroken = false;

  while (i < latex.length) {
    const ch = latex[i];
    if (ch === '\\') {
      const next = latex[i + 1];
      if (next === undefined) {
        syntaxBroken = true;
        break;
      }
      if ('%&$#_{}\\~^'.includes(next)) {
        i += 2;
        continue;
      }
      if (/[A-Za-z]/.test(next)) {
        let end = i + 2;
        while (end < latex.length && /[A-Za-z0-9]/.test(latex[end])) end += 1;
        const cmd = latex.slice(i + 1, end);
        const cmdLower = cmd.toLowerCase();
        if (DANGEROUS_TEX_COMMANDS.has(cmdLower)) {
          reasons.push(`dangerous_latex_command:\\${cmd}`);
          syntaxBroken = true;
        } else if (!ALLOWED_BULLET_COMMANDS.has(cmd)) {
          reasons.push(`disallowed_latex_command:\\${cmd}`);
          syntaxBroken = true;
        }
        i = end;
        continue;
      }
      syntaxBroken = true;
      i += 1;
      continue;
    }

    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth < 0) syntaxBroken = true;
    } else if ('%&$#_~^'.includes(ch)) {
      syntaxBroken = true;
    }
    i += 1;
  }

  if (depth !== 0) syntaxBroken = true;
  if (syntaxBroken && !reasons.includes('unsafe_latex_syntax')) {
    reasons.unshift('unsafe_latex_syntax');
  }

  return { safe: reasons.length === 0, reasons };
}

export function parseTexBullets(texSource, options = {}) {
  if (typeof texSource !== 'string' || !texSource) return [];

  const trackId = String(options.trackId ?? 'tex')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-') || 'tex';

  const docStartMarker = '\\begin{document}';
  const docEndMarker = '\\end{document}';
  const docStartIdx = texSource.indexOf(docStartMarker);
  const startOffset = docStartIdx !== -1 ? docStartIdx + docStartMarker.length : 0;
  const docEndIdx = texSource.indexOf(docEndMarker, startOffset);
  const endLimit = docEndIdx !== -1 ? docEndIdx : texSource.length;

  const resumeItemSticky = /\\(resumeItem|resumeSubItem)\s*\{/y;
  const itemSticky = /\\item\b(?:\[[^\]]*\])?\s*/y;
  const itemStopSticky =
    /\\item\b|\\resumeItem\b|\\resumeSubItem\b|\\end\{(?:itemize|enumerate|document|resumeItemList)\}|\\resumeItemListEnd\b|\\resumeSubheading\b|\\resumeProjectHeading\b|\\section\*?\{/y;

  const bullets = [];
  let i = startOffset;

  while (i < endLimit) {
    const ch = texSource[i];

    // Skip unescaped TeX comments to end of line
    if (isUnescapedPercent(texSource, i)) {
      const nl = texSource.indexOf('\n', i);
      i = nl === -1 || nl >= endLimit ? endLimit : nl + 1;
      continue;
    }

    if (ch === '\\') {
      resumeItemSticky.lastIndex = i;
      const rMatch = resumeItemSticky.exec(texSource);
      if (rMatch) {
        const macro = `\\${rMatch[1]}`;
        const arg1 = extractBraceArg(texSource, i + rMatch[0].length - 1, endLimit);
        if (arg1 && arg1.endIdx <= endLimit) {
          let endIdx = arg1.endIdx;
          if (rMatch[1] === 'resumeSubItem') {
            let cursor = endIdx;
            while (cursor < endLimit) {
              if (isUnescapedPercent(texSource, cursor)) {
                const nl = texSource.indexOf('\n', cursor);
                cursor = nl === -1 || nl >= endLimit ? endLimit : nl + 1;
                continue;
              }
              if (/\s/.test(texSource[cursor])) {
                cursor += 1;
                continue;
              }
              break;
            }
            const arg2 = extractBraceArg(texSource, cursor, endLimit);
            if (!arg2 || arg2.endIdx > endLimit) {
              i = endIdx;
              continue;
            }
            endIdx = arg2.endIdx;
          }
          const rawLatex = texSource.slice(i, endIdx);
          const plainText = unescapeLatexToPlain(rawLatex);
          if (plainText) {
            bullets.push({
              id: `${trackId}-tex-${String(bullets.length + 1).padStart(2, '0')}`,
              macro,
              rawLatex,
              plainText,
              startIndex: i,
              endIndex: endIdx,
            });
          }
          i = endIdx;
          continue;
        }
        // Unclosed brace -> skip safely past macro name
        i += rMatch[0].length;
        continue;
      }

      itemSticky.lastIndex = i;
      const iMatch = itemSticky.exec(texSource);
      if (iMatch) {
        const contentStart = i + iMatch[0].length;
        let cursor = contentStart;
        let lastCodeEnd = contentStart;
        let braceDepth = 0;

        while (cursor < endLimit) {
          if (isUnescapedPercent(texSource, cursor)) {
            const nl = texSource.indexOf('\n', cursor);
            cursor = nl === -1 || nl >= endLimit ? endLimit : nl + 1;
            continue;
          }
          if (braceDepth === 0 && texSource[cursor] === '\\') {
            itemStopSticky.lastIndex = cursor;
            if (itemStopSticky.exec(texSource)) {
              break;
            }
          }
          const curCh = texSource[cursor];
          if (curCh === '\\') {
            cursor = Math.min(endLimit, cursor + 2);
            lastCodeEnd = cursor;
            continue;
          }
          if (curCh === '{') braceDepth += 1;
          else if (curCh === '}' && braceDepth > 0) braceDepth -= 1;

          if (!/\s/.test(curCh)) {
            lastCodeEnd = cursor + 1;
          }
          cursor += 1;
        }

        const rawEnd = lastCodeEnd;
        const rawLatex = texSource.slice(i, rawEnd);
        const plainText = unescapeLatexToPlain(rawLatex);
        if (plainText) {
          bullets.push({
            id: `${trackId}-tex-${String(bullets.length + 1).padStart(2, '0')}`,
            macro: '\\item',
            rawLatex,
            plainText,
            startIndex: i,
            endIndex: rawEnd,
          });
        }
        i = cursor;
        continue;
      }
    }

    i += 1;
  }

  return bullets;
}

export function patchTexBullets(texSource, replacements, options = {}) {
  if (typeof texSource !== 'string') throw new Error('Invalid .tex source');
  const replacementMap =
    replacements instanceof Map
      ? replacements
      : replacements && typeof replacements === 'object'
        ? new Map(Object.entries(replacements))
        : new Map();

  if (replacementMap.size === 0) return texSource;

  const parsed = parseTexBullets(texSource, options);
  const targets = [];

  for (const bullet of parsed) {
    if (!replacementMap.has(bullet.id)) continue;
    const nextLatex = replacementMap.get(bullet.id);
    if (typeof nextLatex !== 'string' || !nextLatex.trim()) {
      throw new Error(`Invalid replacement LaTeX for bullet '${bullet.id}'`);
    }
    const syntax = hasSafeLatexSyntax(nextLatex);
    if (!syntax.safe) {
      throw new Error(`Unsafe replacement LaTeX for bullet '${bullet.id}': ${syntax.reasons.join(', ')}`);
    }
    targets.push({ bullet, nextLatex: nextLatex.trim() });
  }

  // Apply in reverse offset order so all preceding indices remain exact
  targets.sort((a, b) => b.bullet.startIndex - a.bullet.startIndex);
  let patched = texSource;
  for (const { bullet, nextLatex } of targets) {
    patched =
      patched.slice(0, bullet.startIndex) +
      nextLatex +
      patched.slice(bullet.endIndex);
  }
  return patched;
}

function normalizeNumberToken(token) {
  return String(token ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s*[–—-]\s*/g, '-');
}

export function extractVerifiedNumbers(text) {
  const out = [];
  for (const match of String(text ?? '').matchAll(NUMBER_TOKEN_REGEX)) {
    const token = match[0].trim();
    if (token) out.push(token);
  }
  return out;
}

export function extractVerifiedEntities(text) {
  const str = String(text ?? '');
  const seen = new Set();
  const out = [];
  const add = val => {
    const clean = String(val ?? '').trim().replace(/[.,;:!?)]+$/, '');
    const key = clean.toLowerCase();
    if (!clean || clean.length < 2 || seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  for (const skill of extractCanonicalSkills(str)) add(skill);
  for (const m of str.matchAll(PROPER_ENTITY_REGEX)) add(m[0]);
  return out;
}

function buildMultiset(tokens) {
  const counts = new Map();
  for (const token of tokens) {
    const key = normalizeNumberToken(token);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function extractWordTokens(text) {
  const words = new Set();
  for (const match of String(text ?? '').matchAll(WORD_TOKEN_REGEX)) {
    words.add(match[0].toLowerCase());
  }
  return words;
}

export function formatVerbatimLatex(sourceBullet) {
  const rawText = String(sourceBullet?.rawText ?? '').trim();
  const escaped = escapeLatex(rawText);
  const macro = typeof sourceBullet?.latexMacro === 'string' && sourceBullet.latexMacro.trim()
    ? sourceBullet.latexMacro.trim()
    : '\\item';

  if (macro === '\\resumeItem') {
    return `\\resumeItem{${escaped}}`;
  }
  if (macro === '\\resumeSubItem') {
    const colonIdx = rawText.indexOf(':');
    if (colonIdx > 0 && colonIdx < 60) {
      const head = escapeLatex(rawText.slice(0, colonIdx).trim());
      const body = escapeLatex(rawText.slice(colonIdx + 1).trim());
      return `\\resumeSubItem{${head}}{${body}}`;
    }
    return `\\resumeItem{${escaped}}`;
  }
  return `\\item ${escaped}`;
}

export function verifyGroundedBullet(sourceBullet, candidateLatex) {
  const reasons = [];
  const sourceText = String(sourceBullet?.rawText ?? '').trim();
  if (!sourceText) {
    return {
      verified: false,
      reasons: ['missing_source_bullet'],
      checkedNumbers: [],
      checkedEntities: [],
    };
  }

  // Check 1: Balanced braces, no unescaped special chars, no dangerous/disallowed TeX commands
  const syntax = hasSafeLatexSyntax(candidateLatex);
  if (!syntax.safe) {
    reasons.push(...syntax.reasons);
  }

  const candidatePlain = unescapeLatexToPlain(candidateLatex);
  if (!candidatePlain) {
    reasons.push('empty_candidate_text');
  }

  // Check 2: Numeric / Metric invariance (multiset containment strictly against sourceText)
  const sourceNumCounts = buildMultiset(extractVerifiedNumbers(sourceText));
  const candidateNumbers = extractVerifiedNumbers(candidatePlain);
  const candidateNumCounts = buildMultiset(candidateNumbers);

  for (const [numKey, count] of candidateNumCounts.entries()) {
    const allowedCount = sourceNumCounts.get(numKey) ?? 0;
    if (count > allowedCount) {
      const originalToken =
        candidateNumbers.find(t => normalizeNumberToken(t) === numKey) ?? numKey;
      reasons.push(`unverified_number:${originalToken}`);
    }
  }

  // Check 3: Entity & Technical Term invariance
  const sourceEntityKeys = new Set(
    [
      ...extractVerifiedEntities(sourceText),
      ...(Array.isArray(sourceBullet?.verifiedEntities) ? sourceBullet.verifiedEntities : []),
      ...(Array.isArray(sourceBullet?.skills) ? sourceBullet.skills : []),
    ].map(e => String(e).trim().toLowerCase()),
  );

  const candidateEntities = extractVerifiedEntities(candidatePlain);
  for (const entity of candidateEntities) {
    const key = entity.toLowerCase();
    if (sourceEntityKeys.has(key)) continue;
    if (matchesSkillTerm(sourceText, entity)) continue;
    const wordRx = new RegExp(`(?<![A-Za-z0-9_])${escapeRegex(entity)}(?![A-Za-z0-9_])`, 'i');
    if (!wordRx.test(sourceText)) {
      reasons.push(`unverified_entity:${entity}`);
    }
  }

  // Check 4: Strict lexical containment (every word len >= 3 in candidate must exist in source)
  const sourceWords = extractWordTokens(sourceText);
  const candidateWords = extractWordTokens(candidatePlain);
  for (const word of candidateWords) {
    if (!sourceWords.has(word)) {
      reasons.push(`unverified_claim_token:${word}`);
    }
  }

  return {
    verified: reasons.length === 0,
    reasons,
    checkedNumbers: candidateNumbers,
    checkedEntities: candidateEntities,
  };
}

export const verifyBulletGrounding = verifyGroundedBullet;

function buildEmphasizedLatex(bullet, matchedTerms, emphasizeMatches) {
  if (!emphasizeMatches || matchedTerms.length === 0) {
    return formatVerbatimLatex(bullet);
  }

  const rawText = String(bullet.rawText ?? '').trim();
  // Find up to 3 non-overlapping exact verbatim spans inside rawText (longest terms first)
  const sortedTerms = [...new Set(matchedTerms)]
    .filter(t => typeof t === 'string' && t.trim().length >= 2)
    .sort((a, b) => b.length - a.length);

  const spans = [];
  for (const term of sortedTerms) {
    if (spans.length >= 3) break;
    const rx = new RegExp(`(?<![A-Za-z0-9_])${escapeRegex(term.trim())}(?![A-Za-z0-9_])`, 'i');
    const match = rx.exec(rawText);
    if (!match) continue;
    const start = match.index;
    const end = start + match[0].length;
    const overlaps = spans.some(s => start < s.end && end > s.start);
    if (!overlaps) {
      spans.push({ start, end });
    }
  }

  if (spans.length === 0) {
    return formatVerbatimLatex(bullet);
  }

  spans.sort((a, b) => a.start - b.start);
  let body = '';
  let cursor = 0;
  for (const span of spans) {
    body += escapeLatex(rawText.slice(cursor, span.start));
    body += `\\textbf{${escapeLatex(rawText.slice(span.start, span.end))}}`;
    cursor = span.end;
  }
  body += escapeLatex(rawText.slice(cursor));

  const macro = typeof bullet?.latexMacro === 'string' && bullet.latexMacro.trim()
    ? bullet.latexMacro.trim()
    : '\\item';
  if (macro === '\\resumeItem') return `\\resumeItem{${body}}`;
  if (macro === '\\resumeSubItem') {
    const colonIdx = rawText.indexOf(':');
    if (colonIdx > 0 && colonIdx < 60 && spans.every(s => s.start > colonIdx)) {
      const head = escapeLatex(rawText.slice(0, colonIdx).trim());
      let subBody = '';
      let subCursor = colonIdx + 1;
      while (subCursor < rawText.length && /\s/.test(rawText[subCursor])) subCursor += 1;
      for (const span of spans) {
        subBody += escapeLatex(rawText.slice(subCursor, span.start));
        subBody += `\\textbf{${escapeLatex(rawText.slice(span.start, span.end))}}`;
        subCursor = span.end;
      }
      subBody += escapeLatex(rawText.slice(subCursor));
      return `\\resumeSubItem{${head}}{${subBody}}`;
    }
    return formatVerbatimLatex(bullet);
  }
  return `\\item ${body}`;
}

export function tailorBulletsForJob(job, track, options = {}) {
  const safeJob = job && typeof job === 'object' ? job : {};
  const bulletBank = Array.isArray(track?.bulletBank) ? track.bulletBank : [];
  if (bulletBank.length === 0) return [];

  const maxBullets =
    typeof options.maxBullets === 'number' && Number.isFinite(options.maxBullets) && options.maxBullets > 0
      ? Math.floor(options.maxBullets)
      : 6;
  const emphasizeMatches = options.emphasizeMatches !== false;
  const candidateTransformer = typeof options.candidateTransformer === 'function' ? options.candidateTransformer : null;

  const jobTitle = typeof safeJob.title === 'string' ? safeJob.title : '';
  const jobDesc = typeof safeJob.description === 'string' ? safeJob.description : '';
  const jobText = `${jobTitle}\n${jobDesc}`;
  const jobSkills = extractCanonicalSkills(jobText);
  const trackDomainKeywords = Array.isArray(track?.domainKeywords) ? track.domainKeywords : [];
  const trackProjectTags = Array.isArray(track?.projectTags) ? track.projectTags : [];

  // Score every verified bullet in track.bulletBank
  const scored = bulletBank.map((bullet, idx) => {
    const rawText = String(bullet?.rawText ?? '').trim();
    const matchedTerms = [];
    const seen = new Set();
    let score = 0;

    const addTerm = (term, weight) => {
      const key = term.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      matchedTerms.push(term);
      score += weight;
    };

    // Match canonical skills present in BOTH the job and the bullet
    for (const skill of jobSkills) {
      if (matchesSkillTerm(rawText, skill) || (bullet.skills ?? []).some(s => normalizeSkill(s).toLowerCase() === skill.toLowerCase())) {
        const inTitle = matchesSkillTerm(jobTitle, skill);
        addTerm(skill, inTitle ? 5 : 3);
      }
    }

    // Match project tags present in BOTH job and bullet
    for (const tag of trackProjectTags) {
      if (matchesSkillTerm(jobText, tag) && matchesSkillTerm(rawText, tag)) {
        addTerm(normalizeSkill(tag), 3);
      }
    }

    // Match domain keywords present in BOTH job and bullet
    for (const kw of trackDomainKeywords) {
      if (!kw) continue;
      const rx = new RegExp(`(?<![A-Za-z0-9_])${escapeRegex(kw)}(?![A-Za-z0-9_])`, 'i');
      if (rx.test(jobText) && rx.test(rawText)) {
        addTerm(kw, 2);
      }
    }

    // Mild quantitative-impact tie-break if bullet has verified metrics
    if ((bullet.verifiedNumbers?.length ?? 0) > 0 || extractVerifiedNumbers(rawText).length > 0) {
      score += 1;
    }

    return { bullet, idx, score, matchedTerms };
  });

  // Sort by score desc, then deterministic original index asc
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  // Select up to maxBullets with mild per-organization diversity cap (max 2 unless clearly dominant)
  const selected = [];
  const orgCounts = new Map();
  const deferred = [];

  for (const item of scored) {
    if (selected.length >= maxBullets) break;
    const orgKey = String(item.bullet.organization || item.bullet.roleOrProject || '').toLowerCase();
    const count = orgCounts.get(orgKey) ?? 0;
    if (orgKey && count >= 2 && item.score < 10) {
      deferred.push(item);
      continue;
    }
    selected.push(item);
    if (orgKey) orgCounts.set(orgKey, count + 1);
  }
  for (const item of deferred) {
    if (selected.length >= maxBullets) break;
    selected.push(item);
  }

  return selected.map(({ bullet, score, matchedTerms }) => {
    const proposedLatex = candidateTransformer
      ? candidateTransformer(bullet, matchedTerms)
      : buildEmphasizedLatex(bullet, matchedTerms, emphasizeMatches);

    let verification = verifyGroundedBullet(bullet, proposedLatex);
    let finalLatex = proposedLatex;
    let mode = 'grounded_emphasis';
    let fallbackUsed = false;

    if (!verification.verified) {
      finalLatex = formatVerbatimLatex(bullet);
      verification = verifyGroundedBullet(bullet, finalLatex);
      mode = 'verbatim_fallback';
      fallbackUsed = true;
    }

    return {
      sourceBulletId: bullet.id,
      organization: bullet.organization ?? '',
      roleOrProject: bullet.roleOrProject ?? '',
      dates: bullet.dates ?? '',
      relevanceScore: score,
      matchedTerms,
      mode,
      latex: finalLatex,
      plainText: unescapeLatexToPlain(finalLatex),
      verification,
      fallbackUsed,
    };
  });
}

export function buildApplyPrepBrief(job, matchResult, tailoredBullets = []) {
  const safeJob = job && typeof job === 'object' ? job : {};
  const workMode = normalizeWorkMode(safeJob).mode;
  const canonicalJobUrl = sanitizeAshbyUrl(safeJob.jobUrl, { allowApplicationSuffix: false });
  const rawApplyUrl = sanitizeAshbyUrl(safeJob.applyUrl, { allowApplicationSuffix: true });
  const applyMatchesJob =
    rawApplyUrl &&
    (!canonicalJobUrl ||
      rawApplyUrl.toLowerCase() === canonicalJobUrl.toLowerCase() ||
      rawApplyUrl.toLowerCase() === `${canonicalJobUrl.toLowerCase()}/application`);
  const canonicalApplyUrl =
    applyMatchesJob ? rawApplyUrl : (canonicalJobUrl ? `${canonicalJobUrl}/application` : '');

  const recTrackId = matchResult?.recommendedTrackId ?? '';
  const recTrackScore = recTrackId ? matchResult?.perTrack?.[recTrackId] : null;
  const bullets = Array.isArray(tailoredBullets) ? tailoredBullets : [];

  const overleafLines = [
    `% AshbyFilter Grounded Overleaf Block (${OVERLEAF_VERSION})`,
    `% Target Role: ${String(safeJob.title ?? 'Role').replace(/[\r\n%]/g, ' ')}`,
    `% Recommended Track: ${matchResult?.recommendedTrackLabel ?? (recTrackId.toUpperCase() || 'N/A')}`,
  ];
  for (const b of bullets) {
    const srcHeader = [b.sourceBulletId, b.organization, b.roleOrProject]
      .filter(Boolean)
      .join(' | ')
      .replace(/[\r\n%]/g, ' ');
    overleafLines.push(`% Source: ${srcHeader}`);
    overleafLines.push(b.latex);
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    job: {
      id: typeof safeJob.id === 'string' ? safeJob.id : '',
      board: typeof safeJob.board === 'string' ? safeJob.board : '',
      title: typeof safeJob.title === 'string' ? safeJob.title : '',
      location: typeof safeJob.location === 'string' ? safeJob.location : '',
      workMode,
      department: typeof safeJob.department === 'string' ? safeJob.department : '',
      employmentType: safeJob.employmentType ?? null,
      jobUrl: canonicalJobUrl,
      applyUrl: canonicalApplyUrl,
    },
    match: {
      recommendedTrackId: recTrackId,
      recommendedTrackLabel: matchResult?.recommendedTrackLabel ?? '',
      recommendedScore: typeof matchResult?.recommendedScore === 'number' ? matchResult.recommendedScore : 0,
      rationale: matchResult?.recommendationRationale ?? '',
      matchedSkills: [...(recTrackScore?.matchedSkills ?? [])],
      matchedProjects: [...(recTrackScore?.matchedProjects ?? [])],
      gaps: [...(recTrackScore?.gaps ?? [])],
    },
    tailoredBullets: bullets,
    overleafBlock: overleafLines.join('\n'),
    checklist: [
      `Select your ${matchResult?.recommendedTrackLabel || 'recommended'} resume track and verify every metric against your original experience.`,
      'Copy the verified Overleaf LaTeX block into your .tex project and compile to confirm formatting fits one page.',
      'Review informational skill gaps and prepare concrete examples from your existing projects where relevant (never claim unverified tools).',
      'Open the direct Ashby apply URL manually, complete employer questions in your own words, and submit yourself (no automated submission).',
    ],
  };
}

export function formatApplyPrepMarkdown(brief) {
  const safe = brief ?? {};
  const job = safe.job ?? {};
  const match = safe.match ?? {};
  const bullets = Array.isArray(safe.tailoredBullets) ? safe.tailoredBullets : [];
  const checklist = Array.isArray(safe.checklist) ? safe.checklist : [];

  const lines = [
    `# Apply-Prep Brief: ${job.title || 'Untitled Role'}`,
    '',
    `- **Board:** \`${job.board || 'unknown'}\``,
    `- **Location / Work Mode:** ${job.location || 'Not listed'} (${job.workMode || 'unknown'})`,
    `- **Department / Type:** ${job.department || 'Not listed'} / ${job.employmentType || 'Not listed'}`,
    `- **Direct Apply URL:** ${job.applyUrl || 'Unavailable'}`,
    `- **Posting URL:** ${job.jobUrl || 'Unavailable'}`,
    '',
    '## Role-Fit Summary',
    `- **Recommended Track:** **${match.recommendedTrackLabel || 'N/A'}** (${match.recommendedScore ?? 0}/100)`,
    `- **Rationale:** ${match.rationale || 'N/A'}`,
    `- **Matched Skills:** ${match.matchedSkills?.length ? match.matchedSkills.join(', ') : 'None'}`,
    `- **Matched Projects:** ${match.matchedProjects?.length ? match.matchedProjects.map(p => `${p.tag} (${p.projectName})`).join(', ') : 'None'}`,
    `- **Informational Gaps (never hides role):** ${match.gaps?.length ? match.gaps.join(', ') : 'None'}`,
    '',
    '## Verified Overleaf LaTeX Bullets',
    '```latex',
    safe.overleafBlock || '% No bullets available',
    '```',
    '',
    '## Grounding Traceability',
    ...bullets.map(
      b =>
        `- \`${b.sourceBulletId}\` (${b.mode}${b.fallbackUsed ? ', fallback used' : ''}, verified=${b.verification?.verified === true}): matched [${(b.matchedTerms ?? []).join(', ')}]`,
    ),
    '',
    '## Human-in-the-Loop Checklist',
    ...checklist.map(item => `- [ ] ${item}`),
    '',
  ];

  return lines.join('\n');
}
