// What a snippet inserts must be C/AL without problems once its gaps are filled (F-CMP-7).
import { expect, test } from 'vitest';
import { CalDocument, type FunctionDeclaration, type ObjectDeclaration, STATEMENTS, declarations, functionSnippets, subscriber } from '../src/index.ts';

const fill = (text: string, gap: string) => text.replace(/\$\{\d+:((?:\\.|[^}\\])*)\}/g, '$1').replace(/\$[1-9]/g, gap).replaceAll('$0', '').replace(/\\([\\$}])/g, '$1');
const unit = (functions: string) => `OBJECT Codeunit 50000 x\n{\n  CODE\n  {\n${functions}\n    BEGIN\n    END.\n  }\n}\n`;
const problems = (text: string) => { const doc = new CalDocument(text); return [...doc.problems().map(p => p.code), ...(doc.gaps() ? ['gap'] : [])]; };

test.each(STATEMENTS)('$label', ({ text }) => {
  expect(problems(unit(`    PROCEDURE A@1();\n    BEGIN\n${fill(text, 'a')}\n    END;\n`))).toEqual([]);
});
test.each([...functionSnippets('Codeunit', 7)])('DCL-048: $label', ({ text }) => {
  const source = unit(fill(text, ''));
  expect(problems(source)).toEqual([]);
  expect(declarations(new CalDocument(source))[0].functions).toHaveLength(1);
});
test('DCL-041: a subscriber links to its publisher, with awkward names too', () => {
  const event = { name: 'On $Post}', parameters: [{ name: 'To Date', byReference: true, type: 'Date' }], publishes: { kind: 'Integration', sender: false, globals: false } } as unknown as FunctionDeclaration;
  const source = unit(fill(subscriber({ type: 'Codeunit', id: 80, name: 'x' } as ObjectDeclaration, event, 3).text, ''));
  expect(problems(source)).toEqual([]);
  const [f] = declarations(new CalDocument(source))[0].functions;
  expect(f.subscribes).toEqual({ type: 'Codeunit', object: '80', event: 'On $Post}', element: '' });
  expect(f.parameters).toEqual(event.parameters);
});
