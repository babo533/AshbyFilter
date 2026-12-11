import test from 'node:test';
import assert from 'node:assert/strict';
import { assessExperience, extractExperience } from '../src/core/experience.mjs';

for (const [description, hidden] of [
  ['At least 4 years of professional experience required', true],
  ['2–4 years of experience', false],
  ['4 years of experience preferred', false],
  ['BS and 5 years or MS and 2 years', false],
  ['Our company has 12 years of experience.', false],
  ['5 years of experience required\nEquivalent project experience accepted over 2 years', false],
  ['', false],
]) {
  test(description || 'Missing requirement', () => {
    assert.equal(assessExperience(description, 2).hidden, hidden);
  });
}

test('A range filters on the lower bound', () => {
  const result = assessExperience('3–5 years of professional experience', 2);
  assert.equal(result.minimum, 3);
  assert.equal(result.maximum, 5);
  assert.equal(result.hidden, true);
});

test('A plain number can be required under a requirements heading', () => {
  assert.equal(assessExperience('Minimum Qualifications\n- 4 years of professional experience', 2).hidden, true);
});

test('A preference heading takes precedence over the numeric threshold', () => {
  const result = assessExperience('Preferred qualifications:\n- 4+ years of experience in sales', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.hidden, false);
});

test('A list of optional qualifications can contain a specific number of years', () => {
  const result = assessExperience('If you have the majority of these skills, you could be a strong candidate:\n- 5+ years of experience', 2);
  assert.equal(result.kind, 'preferred');
  assert.equal(result.hidden, false);
});

test('An emoji and a specialization can qualify a stated minimum', () => {
  const result = extractExperience('- 🤝 You have 5+ years of full-cycle closing experience');
  assert.equal(result.minimum, 5);
  assert.equal(result.filterable, true);
});

test('Different numeric requirements stay visible for review', () => {
  const result = assessExperience('5+ years of relevant experience\n2+ years of management experience', 1);
  assert.equal(result.kind, 'review');
  assert.equal(result.hidden, false);
});

test('An alternative qualification on the following line keeps the role visible', () => {
  assert.equal(assessExperience('5+ years of experience required\nOr a relevant graduate degree.', 2).hidden, false);
});
