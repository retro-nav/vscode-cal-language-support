// What a project accepts is known again, and nothing else is (specs/005: E5 to E8).
import { expect, test } from 'vitest';
import {
  Baseline,
  CalDocument,
  type FindingKey,
  FindingKeys,
  Meanings,
  everyRule,
  problemsToReport,
  readBaseline,
  syntaxProblems,
} from '../src/index.ts';

const NOTHING_ELSE = { object: () => undefined, named: () => undefined };

/** The keys of all findings of one kind. */
function keysOf(text: string, code = 'commit-in-loop'): FindingKey[] {
  const doc = new CalDocument(text);
  const found = [
    ...syntaxProblems(doc),
    ...[...problemsToReport(doc, new Meanings(doc, NOTHING_ELSE), { rules: everyRule })].flat(),
  ];
  const keys = new FindingKeys(doc);
  return found.filter((problem) => problem.code === code).map((problem) => keys.of(problem));
}
function read(text: string): Baseline {
  const result = readBaseline(text);
  if (!('baseline' in result)) {
    throw new Error(result.mistakes.map(({ message }) => message).join('\n'));
  }
  return result.baseline;
}
function mistakesIn(text: string): [string, string][] {
  const result = readBaseline(text);
  return 'baseline' in result
    ? []
    : result.mistakes.map(({ start, end, message }) => [text.slice(start, end), message] as [string, string]);
}

const LOOP = 'REPEAT COMMIT; UNTIL FALSE;';
const codeunit = (functions: string, id = 50000) => `OBJECT Codeunit ${id} Case
{
  CODE
  {
${functions}
    BEGIN
    END.
  }
}
`;
const go = (code: string, name = 'Go') => `    PROCEDURE ${name}@1();
    BEGIN
      ${code}
    END;
`;

test('F-RUL-4: a finding is known by object, place, rule and code', () => {
  expect(keysOf(codeunit(go(LOOP)))).toEqual([
    { object: 'Codeunit 50000', place: 'go', code: 'commit-in-loop', text: 'commit' },
  ]);
  const table = `OBJECT Table 18 Case
{
  FIELDS
  {
    { 5   ;   ;Name                ;Text50        ;OnValidate=BEGIN
                                                                ${LOOP}
                                                              END;
                                                               }
  }
}
`;
  expect(keysOf(table).map(({ object, place }) => [object, place])).toEqual([['Table 18', 'fields 5 / onvalidate']]);
  const variable = codeunit(`    VAR
      "My  Boat"@1000 : Integer;

    LOCAL PROCEDURE "Set Sail"@1();
    VAR
      Wind@1001 : Integer;
    BEGIN
    END;
`);
  expect(keysOf(variable, 'unused-variable').map(({ place }) => place)).toContain('set sail / wind');
});

test('E5: blanks, comments, case and other lines change nothing', () => {
  const accepted = Baseline.of(keysOf(codeunit(go('REPEAT IF Rec.COUNT = 0 THEN COMMIT; UNTIL FALSE;'))));
  const moved = codeunit(
    `${go('EXIT;', 'Other')}${go(
      `// a comment
      repeat
        IF Rec.COUNT  =  0 THEN
          Commit { why } ;
      until FALSE;`,
      'GO',
    )}`,
  );
  expect(keysOf(moved)).toHaveLength(1);
  expect(accepted.compare(keysOf(moved))).toEqual({ isNew: [false], unneeded: 0 });
});

test('E5: the text of a finding has no blanks and no comments, but keeps words apart', () => {
  const written = go('IF NOT ISEMPTY AND ( COUNT { all }  = 0 ) THEN;');
  const [key] = keysOf(
    `OBJECT Table 50000 Case
{
  CODE
  {
${written}
    BEGIN
    END.
  }
}
`,
    'count-compared-with-zero',
  );
  expect(key.text).toBe('count=0');
});

test('E6: the same mistake once more is one new finding, and the last one is it', () => {
  const accepted = Baseline.of(keysOf(codeunit(go(LOOP))));
  expect(accepted.compare(keysOf(codeunit(go(`${LOOP} ${LOOP}`))))).toEqual({ isNew: [false, true], unneeded: 0 });
});

test('F-RUL-4: in another function, another object or of another rule it is new', () => {
  const accepted = Baseline.of(keysOf(codeunit(go(LOOP))));
  for (const other of [codeunit(go(LOOP, 'Other')), codeunit(go(LOOP), 50001)]) {
    expect(accepted.compare(keysOf(other))).toEqual({ isNew: [true], unneeded: 1 });
  }
  const [key] = keysOf(codeunit(go(LOOP)));
  expect(accepted.compare([{ ...key, code: 'filter-as-value' }]).isNew).toEqual([true]);
});

test('E7: what was repaired is not needed any more; update removes it and adds nothing, accept adds and removes nothing', () => {
  const two = keysOf(codeunit(go(LOOP) + go(`${LOOP} ${LOOP}`, 'Other')));
  const accepted = Baseline.of(two);
  expect(accepted.size).toBe(3);
  const now = keysOf(codeunit(go(LOOP, 'New') + go(LOOP, 'Other')));
  expect(accepted.compare(now)).toEqual({ isNew: [true, false], unneeded: 2 });
  expect(accepted.updated(now).size).toBe(1);
  expect(accepted.updated(now).compare(now)).toEqual({ isNew: [true, false], unneeded: 0 });
  expect(accepted.extended(now).size).toBe(4);
  expect(accepted.extended(now).compare(now)).toEqual({ isNew: [false, false], unneeded: 2 });
});

test('F-RUL-4: long dead code stays accepted when its end changes', () => {
  const dead = (end: string) => codeunit(go(`EXIT; ${'MESSAGE(FORMAT(1)); '.repeat(20)}${end}`));
  const accepted = Baseline.of(keysOf(dead(''), 'unreachable-code'));
  expect(accepted.size).toBe(1);
  expect(accepted.compare(keysOf(dead('BEEP(1,1);'), 'unreachable-code'))).toEqual({ isNew: [false], unneeded: 0 });
});

test('the file gives back what was written, whatever stands in it, always in the same order', () => {
  const keys: FindingKey[] = [
    { object: 'Table 18', place: 'fields 5 / onvalidate', code: 'commit-in-loop', text: 'commit' },
    { object: 'Table 9', place: '__proto__', code: 'filter-as-value', text: `'"a\\b"..€'` },
    { object: 'Codeunit 80', place: '', code: 'unexpected', text: '' },
    { object: '', place: '', code: 'unexpected', text: '}' },
    { object: 'Table 18', place: 'fields 5 / onvalidate', code: 'commit-in-loop', text: 'commit' },
  ];
  const text = Baseline.of(keys).toText();
  expect(Baseline.of(keys.toReversed()).toText()).toBe(text);
  expect(read(text).toText()).toBe(text);
  expect(read(text).compare(keys)).toEqual({ isNew: keys.map(() => false), unneeded: 0 });
  expect(text.indexOf('Table 9')).toBeLessThan(text.indexOf('Table 18'));
  expect(text).toContain('          "commit": 2\n');
  expect(read(new Baseline().toText()).size).toBe(0);
});

test('a mistake in the file, as after a merge, is marked at its place, and then nothing of it counts', () => {
  const inPlace = (counts: string) => `{ "version": 1, "accepted": { "Table 18": { "go": { "x": ${counts} } } } }`;
  expect(mistakesIn(inPlace('{ "a": 1 }'))).toEqual([]);
  expect(mistakesIn(inPlace('{ "a": 1, "a": 2 }'))).toEqual([['"a"', "'a' stands here twice."]]);
  for (const count of ['0', '1.5', '"1"', '-1']) {
    expect(mistakesIn(inPlace(`{ "a": ${count} }`)).map(([place]) => place)).toEqual([count]);
  }
  expect(mistakesIn('{ "accepted": {} }')).toHaveLength(1);
  expect(mistakesIn('{ "version": 2, "accepted": {} }').map(([place]) => place)).toEqual(['2']);
  expect(mistakesIn('<<<<<<< HEAD')).toHaveLength(1);
});

test('F-RUL-4: of findings about a comment the comment tells one from another', () => {
  const [first] = keysOf(codeunit(go('// cal-off commit-in-loop: a\n      EXIT;')), 'useless-silencing');
  const [second] = keysOf(codeunit(go('// cal-off  filter-as-value:  A\n      EXIT;')), 'useless-silencing');
  expect([first.text, second.text]).toEqual(['// cal-off commit-in-loop: a', '// cal-off filter-as-value: a']);
});

test('F-RUL-4: a translation that loses one more placeholder is new', () => {
  const constant = (danish: string) =>
    codeunit(`    VAR
      Text001@1000 : TextConst 'DAN=${danish};ENU=%1 of %2';
`);
  const [accepted] = keysOf(constant('%1'), 'placeholders-differ');
  expect(accepted).toMatchObject({ place: 'text001', text: 'dan lacks %2 dan' });
  expect(Baseline.of([accepted]).compare(keysOf(constant('ingen'), 'placeholders-differ')).isNew).toEqual([true]);
});

test('F-RUL-4, SEM-057: another value that is missing in the same text is new', () => {
  const message = (values: string) =>
    keysOf(codeunit(go(`      MESSAGE('a %1 b %2'${values});\n`)), 'placeholder-without-value');
  const [accepted] = message(',1');
  expect(Baseline.of([accepted]).compare(message('')).isNew).toEqual([true]);
});

test('Q-PER-1: a baseline is asked quickly whether it accepts anything of a kind in an object', () => {
  const [key] = keysOf(codeunit(go(LOOP)));
  const accepted = Baseline.of([key]);
  expect(accepted.mayAccept('Codeunit 50000', 'commit-in-loop')).toBe(true);
  expect(accepted.mayAccept('Codeunit 50001', 'commit-in-loop')).toBe(false);
  expect(accepted.mayAccept('Codeunit 50000', 'unknown-name')).toBe(false);
});
