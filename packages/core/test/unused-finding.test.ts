// What the rules of a project say about code that nothing uses (specs/006: G2, G4, G8; F-RUL-2, F-RUL-4).
import { expect, test } from 'vitest';
import {
  type RuleSettings,
  type Unused,
  codeRules,
  everyRule,
  messageOf,
  numberRanges,
  pageOf,
  severityInReport,
  unusedFinding,
  wantsUnused,
} from '../src/index.ts';
import { canBeSilenced } from '../src/features/reported/silencing.ts';

const harbour: Unused = {
  kind: 'object',
  identity: 'object Codeunit 50001',
  object: { type: 'Codeunit', id: 50001, name: 'Harbour' },
  id: 50001,
  name: 'Harbour',
  start: 0,
  end: 7,
  state: 'unnamed',
};
const moor: Unused = { ...harbour, kind: 'function', identity: 'function moor', id: undefined, name: 'Moor' };
const mast: Unused = {
  ...harbour,
  kind: 'field',
  identity: 'field 18 50010',
  object: { type: 'Table', id: 18, name: 'Customer' },
  id: 50010,
  name: 'Mast  Height',
};
const found = (thing: Unused, rules: RuleSettings | undefined = everyRule) => unusedFinding(thing, { rules });
const withRules = (rules: RuleSettings['rules'], own: string[] = []): RuleSettings => ({
  ownNumbers: numberRanges(own),
  rules,
});

test('RES-030, G2: the message says what was searched, and of an object also whether it is declared somewhere', () => {
  const words = (thing: Unused) => {
    const finding = found(thing);
    return finding && messageOf(finding);
  };
  expect(words(moor)).toBe("Nothing in this project uses function 'Moor'.");
  expect(words(mast)).toBe("Nothing in this project uses field 'Mast  Height'.");
  expect(words(harbour)).toBe("Nothing in this project uses Codeunit 50001 'Harbour'.");
  expect(words({ ...harbour, state: 'named only' })).toBe(
    "Nothing in this project uses Codeunit 50001 'Harbour': it is declared as a variable or stands in permissions, no more.",
  );
});

test('F-RUL-4: a baseline knows the thing itself, whatever its state is', () => {
  expect(found(moor)?.key).toEqual({ object: 'Codeunit 50001', place: 'moor', code: 'unused-function', text: 'moor' });
  expect(found(mast)?.key).toEqual({
    object: 'Table 18',
    place: 'fields 50010',
    code: 'unused-field',
    text: 'mast height',
  });
  expect(found({ ...harbour, state: 'named only' })?.key).toEqual(found(harbour)?.key);
});

test('G4, F-RUL-1: a reason to keep it silences the rule, and without a rule file there is none', () => {
  expect(found({ ...moor, kept: 'external' })).toBeUndefined();
  expect(unusedFinding(moor, {})).toBeUndefined();
});

test('F-RUL-2: a rule is a hint, is off, is something else, or counts only for some', () => {
  const finding = found(moor);
  expect(finding && severityInReport(finding)).toBe('hint');
  expect(found(moor, withRules({ 'unused-function': 'off' }))).toBeUndefined();
  expect(found(moor, withRules({ 'unused-function': { severity: 'error' } }))?.severity).toBe('error');
  expect(found(moor, withRules({ 'unused-function': { objectTypes: ['Table'] } }))).toBeUndefined();
  expect(found(moor, withRules({ 'unused-function': { numbers: [[1, 2]] } }))).toBeUndefined();
});

test('F-WSP-12, G8: only ours is reported, and so is a field of ours in a table of somebody else', () => {
  const ours = withRules({}, ['50000..50099']);
  expect(found(moor, ours)).toBeDefined();
  expect(found(mast, ours)).toBeDefined();
  expect(found({ ...mast, id: 5 }, ours)).toBeUndefined();
  expect(found({ ...moor, object: { type: 'Codeunit', id: 80, name: 'Post' } }, ours)).toBeUndefined();
});

test('the search is made only when a rule asks for it', () => {
  const off = { 'unused-object': 'off', 'unused-field': 'off', 'unused-function': 'off' } as const;
  expect(wantsUnused({})).toBe(false);
  expect(wantsUnused({ rules: everyRule })).toBe(true);
  expect(wantsUnused({ rules: withRules(off) })).toBe(false);
  expect(wantsUnused({ rules: withRules({ ...off, 'unused-field': { severity: 'hint' } }) })).toBe(true);
});

test('F-DIA-7: a comment in a function cannot silence what the whole project says; its page is that of the names', () => {
  expect(canBeSilenced('unused-function')).toBe(false);
  expect(pageOf('unused-function')).toContain('09-name-resolution.md');
});

test('RES-032, F-USE-3: the description of each rule names what nobody can see', () => {
  for (const code of ['unused-object', 'unused-field', 'unused-function'] as const) {
    expect(codeRules[code].finds).toMatch(/Web services, .*extensions are not seen$/);
  }
});
