// The meaning of names on large and damaged input (Q-COR-3). What names mean is in conformance/.
import { expect, test } from 'vitest';
import { formulaInWords, CalDocument, K, bindings, childrenOf, declarations, members } from '../src/index.ts';

const bind = (text: string) => {
  const doc = new CalDocument(text);
  const [object] = [...childrenOf({ node: doc.root, start: 0 })].filter((p) => p.node.kind === K.ObjectDecl);
  return bindings(doc, object, declarations(doc)[0], { object: () => undefined, named: () => undefined });
};

test('thousands of fields and functions are not searched one by one (RES-001)', () => {
  const n = 4000;
  const all = Array.from({ length: n }, (_, i) => i + 1);
  const text = `OBJECT Table 50000 Wide\r\n{\r\n  FIELDS\r\n  {\r\n${all.map((i) => `    { ${i} ; ;Field${i} ;Integer }\r\n`).join('')}  }\r\n  CODE\r\n  {\r\n${all
    .map(
      (i) =>
        `    PROCEDURE Do${i}@${i}();\r\n    BEGIN\r\n      Field${i} := 1;\r\n      Do${n + 1 - i};\r\n    END;\r\n\r\n`,
    )
    .join('')}    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
  const started = performance.now();
  const found = bind(text).filter((b) => !b.declares);
  expect(found.map((b) => b.meaning.is).filter((is) => is === 'field').length).toBe(n);
  expect(found.filter((b) => b.meaning.is === 'function').length).toBe(n);
  expect(performance.now() - started).toBeLessThan(5000); // it was 35 s
});

test('a long list of options is read once (PRP-054)', () => {
  const started = performance.now();
  expect(members(Array.from({ length: 40_000 }, (_, i) => `m${i}`).join(',')).length).toBe(40_000);
  expect(performance.now() - started).toBeLessThan(1000); // it was 6 s
  expect(members('a, ,"b,c",')).toEqual(['a', ' ', 'b,c', '']);
});

test('PRP-017: the upper limit of a filter means everything up to it', () => {
  expect(formulaInWords('CalcFormula', 'Sum(Fee.Amount WHERE (Day=FIELD(UPPERLIMIT(Date Filter))))')).toEqual([
    "Sum of Amount in Fee, where Day up to the upper limit of this record's Date Filter",
  ]);
});
