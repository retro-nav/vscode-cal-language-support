// The meaning of names on large and damaged input (Q-COR-3). What names mean is in conformance/.
import { expect, test } from 'vitest';
import {
  formulaInWords,
  CalDocument,
  SyntaxKind,
  bindings,
  childrenOf,
  declarations,
  optionMembers,
} from '../src/index.ts';

const bind = (text: string) => {
  const doc = new CalDocument(text);
  const [object] = [...childrenOf({ node: doc.root, start: 0 })].filter(
    ({ node }) => node.kind === SyntaxKind.ObjectDecl,
  );
  return bindings(doc, object, declarations(doc)[0], { object: () => undefined, named: () => undefined });
};

test('thousands of fields and functions are not searched one by one (RES-001)', () => {
  const count = 4000;
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  const fields = numbers.map((i) => `    { ${i} ; ;Field${i} ;Integer }\r\n`).join('');
  const functions = numbers
    .map(
      (i) =>
        `    PROCEDURE Do${i}@${i}();\r\n    BEGIN\r\n      Field${i} := 1;\r\n      Do${count + 1 - i};\r\n    END;\r\n\r\n`,
    )
    .join('');
  const text = `OBJECT Table 50000 Wide\r\n{\r\n  FIELDS\r\n  {\r\n${fields}  }\r\n  CODE\r\n  {\r\n${functions}    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
  const started = performance.now();
  const used = bind(text).filter(({ declares }) => !declares);
  expect(used.filter(({ meaning }) => meaning.is === 'field').length).toBe(count);
  expect(used.filter(({ meaning }) => meaning.is === 'function').length).toBe(count);
  expect(performance.now() - started).toBeLessThan(5000); // it was 35 s
});

test('a long list of options is read once (PRP-054)', () => {
  const started = performance.now();
  expect(optionMembers(Array.from({ length: 40_000 }, (_, i) => `m${i}`).join(',')).length).toBe(40_000);
  expect(performance.now() - started).toBeLessThan(1000); // it was 6 s
  expect(optionMembers('a, ,"b,c",')).toEqual(['a', ' ', 'b,c', '']);
});

test('PRP-017: the upper limit of a filter means everything up to it', () => {
  expect(formulaInWords('CalcFormula', 'Sum(Fee.Amount WHERE (Day=FIELD(UPPERLIMIT(Date Filter))))')).toEqual([
    "Sum of Amount in Fee, where Day up to the upper limit of this record's Date Filter",
  ]);
});
