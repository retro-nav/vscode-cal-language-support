// How hard a function is to follow (SEM-110, specs/007: H12).
import { expect, test } from 'vitest';
import { CalDocument, Meanings, problemsToReport, readRuleFile } from '../src/index.ts';

const codeunit = (body: string) => `OBJECT Codeunit 50000 Harbour
{
  PROPERTIES
  {
    OnRun=BEGIN
            Go(TRUE,TRUE,TRUE);
          END;

  }
  CODE
  {
    PROCEDURE Go@1(A@1000 : Boolean;B@1001 : Boolean;C@1002 : Boolean) : Boolean;
    VAR
      i@1003 : Integer;
    BEGIN
      ${body}
    END;

    BEGIN
    END.
  }
}
`;
function found(text: string, rules: string) {
  const result = readRuleFile(`{ "rules": { ${rules} } }`);
  if (!('file' in result)) {
    throw new Error(result.mistakes[0].message);
  }
  const doc = new CalDocument(text);
  const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
  return [...problemsToReport(doc, meanings, { rules: { ownNumbers: [], rules: result.file.rules } })]
    .flat()
    .filter(({ code }) => code === 'complex-function')
    .map(({ start, end, details = [] }) => ({ marked: text.slice(start, end), name: details[0], points: +details[1] }));
}
/** Two points stand before the code, because nothing with fewer than two can be found. */
const pointsOf = (body: string) =>
  found(codeunit(`IF A AND B THEN;\n${body}`), '"complex-function": { "limit": 1 }')[0].points - 2;

test.each<[string, number]>([
  ['i := 1;', 0],
  ['IF A THEN i := 1;', 1],
  ['IF A THEN i := 1 ELSE i := 2;', 1],
  ['IF A THEN i := 1 ELSE IF B THEN i := 2 ELSE IF C THEN i := 3 ELSE i := 4;', 3],
  ['IF A THEN i := 1 ELSE IF B THEN i := 2 ELSE IF C THEN IF A THEN i := 3;', 5],
  ['IF A THEN IF B THEN IF C THEN i := 1;', 6],
  ['IF A THEN BEGIN IF B THEN i := 1; IF C THEN i := 2; END;', 5],
  ['CASE i OF 1: i := 2; 2,3: i := 4; ELSE i := 5; END;', 1],
  ['CASE i OF 1: IF A THEN i := 2; ELSE IF B THEN i := 3; END;', 5],
  ['FOR i := 1 TO 3 DO WHILE A DO REPEAT i := 1; UNTIL B;', 6],
  ['REPEAT i += 1; UNTIL A AND B;', 2],
  ['A := B AND C AND A AND B;', 1],
  ['A := A AND B OR C;', 2],
  ['A := A OR B AND C OR A;', 2],
  ['A := A OR B XOR C;', 2],
  ['A := A AND NOT (B AND C);', 2],
  ['EXIT(A OR B);', 1],
  ['IF A THEN EXIT;', 0],
  ['IF A THEN BEGIN EXIT(TRUE); END;', 0],
  ["IF A THEN ERROR('No.');", 0],
  ['IF A THEN EXIT ELSE i := 1;', 1],
  ['IF A THEN BEGIN i := 1; EXIT; END;', 1],
  ['WHILE A DO IF B THEN BREAK;', 1],
  ['WHILE A DO BEGIN IF B THEN BREAK; IF C THEN i := 1; END;', 3],
  ['A := Go(A,B,C);', 1],
  ['A := Go(A,B,C) OR Go(B,A,C);', 2],
])('H12, SEM-110: %s', (body, points) => {
  expect(pointsOf(body)).toBe(points);
});

const NESTED = 'IF A THEN IF B THEN IF C THEN i := 1;';

test('H12, SEM-110: more than the limit is found, at the name of the function; without a limit it is 15', () => {
  const text = codeunit(NESTED);
  expect(found(text, '"complex-function": { "limit": 5 }')).toEqual([{ marked: 'Go', name: 'Go', points: 6 }]);
  expect(found(text, '"complex-function": { "limit": 6 }')).toEqual([]);
  expect(found(codeunit(`${NESTED} ${NESTED}`), '')).toEqual([]);
  expect(found(codeunit(`${NESTED} ${NESTED} ${NESTED}`), '')).toMatchObject([{ points: 18 }]);
  expect(found(text, '"complex-function": "off"')).toEqual([]);
});

test('H12, SEM-110: a trigger is known by its name, and a comment in it silences', () => {
  const text = codeunit('i := 1;').replace(
    'Go(TRUE,TRUE,TRUE);',
    'IF GUIALLOWED THEN IF GUIALLOWED THEN MESSAGE(COMPANYNAME);',
  );
  const rules = '"complex-function": { "limit": 1 }';
  expect(found(text, rules)).toEqual([{ marked: 'BEGIN', name: 'OnRun', points: 3 }]);
  const silenced = text.replace(
    'IF GUIALLOWED',
    '// cal-off complex-function: nobody wants to touch it\n            IF GUIALLOWED',
  );
  expect(found(silenced, rules)).toEqual([]);
});
