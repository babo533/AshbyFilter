// Exact v1.0.0 experience parser snapshot preserved for reproducible before-vs-after backtesting (ADR-002).
export const LEGACY_EXPERIENCE_PARSER_VERSION = '1.0.0';

const yearCount = /\b\d{1,2}(?:\s*[-–—]\s*\d{1,2}|\+)?\s*[- ]?\s*(?:years?|yrs?)\b/i;
const experienceLine = /^(?:experience:\s*|(?:you have|we require)\s+)?(?:(at least|a minimum of|minimum of)\s+)?(\d{1,2})(\+|\s*[-–—]\s*(\d{1,2}))?\s*[- ]?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:[a-z]+(?:-[a-z]+)*\s+){0,5}experience\b(.*)$/i;
const preferredWording = /\b(?:preferred|preferably|nice to have|nice-to-have|bonus(?: points)?|ideally|desired|a plus|helpful|optional)\b/i;
const conditionalWording = /\b(?:or\b(?!\s+more\b)|equivalent|depending on|alternatively|alternatives?|alternatively qualified|waived|substitut\w*)\b/i;
const requiredWording = /\b(?:required|minimum|at least|must have|or more)\b/i;
const contextHeading = /^(?:[A-Z][A-Z\s&’'/-]{2,70}:?|[^.!?]{3,75}:)$/;
const optionalSection = /\b(?:preferred|nice to have|nice-to-haves?|bonus(?: points)?|ideal(?:ly)?|majority|desired)\b/i;
const requiredSection = /^(?:requirements|(?:required|minimum|basic|essential)\s+(?:requirements|qualifications|experience|skills)|must[ -]haves?)\s*:?$/i;

export function extractExperienceLegacy(description) {
  let context = 'neutral';
  const matches = [];
  let unclear = false;
  const lines = String(description ?? '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/^[-•*]\s+/, '').replace(/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+\s*/u, '').replace(/\s+/g, ' ');
    if (!line) continue;
    if (!yearCount.test(line)) {
      const optionalHeading = line.length <= 180 && line.endsWith(':') && optionalSection.test(line);
      if (optionalHeading || requiredSection.test(line) || contextHeading.test(line)) {
        if (optionalSection.test(line)) context = 'preferred';
        else if (requiredSection.test(line)) context = 'required';
        else if (context !== 'preferred') context = 'neutral';
      }
      const alternative = /\b(?:equivalent|waiv\w*|substitut\w*|alternativ\w*)\b/i;
      if ((/\b(?:experience|requirements?|qualifications?)\b/i.test(line) && alternative.test(line)) ||
          (matches.length && /^(?:or|alternatively)\b/i.test(line))) unclear = true;
      continue;
    }

    const match = experienceLine.exec(line);
    if (!match || conditionalWording.test(line) || /\b(?:up to|without|no more than|years? ago)\b/i.test(line)) {
      if (/\bexperience\b/i.test(line)) unclear = true;
      continue;
    }
    const minimum = Number(match[2]);
    const maximum = match[4] === undefined ? null : Number(match[4]);
    if (maximum !== null && maximum < minimum) {
      unclear = true;
      continue;
    }
    const preferred = preferredWording.test(line) || context === 'preferred';
    const explicit = /\b(?:required|must have)\b/i.test(line) || /^we require\b/i.test(line);
    const statedMinimum = Boolean(match[1] || match[3] || requiredWording.test(match[5]));
    matches.push({
      kind: preferred ? 'preferred' : 'stated',
      minimum,
      maximum,
      openEnded: match[3] === '+' || Boolean(match[1]) || /\bor more\b/i.test(match[5]),
      evidence: line.slice(0, 350),
      filterable: !preferred && (explicit || statedMinimum || context === 'required'),
    });
  }

  const requirements = matches.filter(match => match.kind === 'stated');
  const selected = requirements.length === 1 ? requirements[0] : matches.length === 1 ? matches[0] : null;
  if (selected && !unclear) return selected;
  return { kind: matches.length || unclear ? 'review' : 'unspecified', filterable: false };
}

export function assessExperienceLegacy(description, limit) {
  const result = extractExperienceLegacy(description);
  return { ...result, hidden: result.filterable && Number.isFinite(limit) && limit >= 0 && result.minimum > limit };
}
