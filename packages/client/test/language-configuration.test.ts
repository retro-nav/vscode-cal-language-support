// F-EDT-3: the settings that VS Code uses while somebody types. They are plain patterns, so they are tried as VS Code does.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const config = JSON.parse(readFileSync('packages/client/language-configuration.json', 'utf8'));
const toRegExp = ({ pattern, flags }: { pattern: string; flags?: string }) => new RegExp(pattern, flags);

test.each([
  ['BEGIN', true],
  ['  IF a THEN', true],
  ['  IF a THEN BEGIN', true],
  ['  ELSE', true],
  ['  REPEAT', true],
  ['  WHILE a DO', true],
  ['  CASE a OF', true],
  ['VAR', true],
  ['  begin // why', true],
  ['  a := 1;', false],
  ['  IF a THEN b := 1;', false],
  ['  // BEGIN', false],
  ['  END;', false],
  ['  BeginTotal', false],
  ['  x := Begin1;', false],
])('F-EDT-3: the line after "%s" is indented: %s', (line, wanted) => {
  expect(toRegExp(config.indentationRules.increaseIndentPattern).test(line)).toBe(wanted);
});

test.each([
  ['END;', true],
  ['  END ELSE BEGIN', true],
  ['  UNTIL a;', true],
  ['  end', true],
  ['  EndDate := 1;', false],
  ['  x := END1;', false],
])('F-EDT-3: "%s" goes back: %s', (line, wanted) => {
  expect(toRegExp(config.indentationRules.decreaseIndentPattern).test(line)).toBe(wanted);
});

test('F-EDT-3: a double click selects a name as C/AL knows it, quoted names as a whole', () => {
  const words = [
    ...'"Cust. Ledger Entry".Größe := "No."::Item + x_1(10) + m²;'.matchAll(
      new RegExp(config.wordPattern.pattern, 'g'),
    ),
  ].map(([word]) => word);
  expect(words).toEqual(['"Cust. Ledger Entry"', 'Größe', '"No."', 'Item', 'x_1', '10', 'm²']);
});

test('F-EDT-3: pairs', () => {
  const pairs = config.autoClosingPairs.map(({ open, close }: { open: string; close: string }) => open + close);
  expect(pairs).toEqual(['()', '[]', "''", '""']);
  // A brace is structure outside code: closing it alone would open a comment over the code behind it (FMT-021).
  expect(pairs).not.toContain('{}');
  for (const pair of config.autoClosingPairs) {
    expect(pair.notIn).toEqual(['string', 'comment']);
  }
});
