// What a snippet inserts must be C/AL without problems once its gaps are filled (F-CMP-7).
import { expect, test } from 'vitest';
import {
  CalDocument,
  type FunctionDeclaration,
  type ObjectDeclaration,
  STATEMENTS,
  declarations,
  functionSnippets,
  subscriber,
  typeAt,
} from '../src/index.ts';

const fill = (text: string, gap: string) =>
  text
    .replace(/\$\{\d+:((?:\\.|[^}\\])*)\}/g, '$1')
    .replace(/\$[1-9]/g, gap)
    .replaceAll('$0', '')
    .replace(/\\([\\$}])/g, '$1');
const unit = (functions: string) =>
  `OBJECT Codeunit 50000 x\n{\n  CODE\n  {\n${functions}\n    BEGIN\n    END.\n  }\n}\n`;
const problems = (text: string) => {
  const doc = new CalDocument(text);
  return [...doc.problems().map((p) => p.code), ...(doc.gaps() ? ['gap'] : [])];
};

test.each(STATEMENTS)('$label', ({ text }) => {
  expect(problems(unit(`    PROCEDURE A@1();\n    BEGIN\n${fill(text, 'a')}\n    END;\n`))).toEqual([]);
});
test.each([...functionSnippets('Codeunit', 7)])('DCL-048: $label', ({ text }) => {
  const source = unit(fill(text, ''));
  expect(problems(source)).toEqual([]);
  expect(declarations(new CalDocument(source))[0].functions).toHaveLength(1);
});
test('DCL-048: handlers have the parameters that C/SIDE asks for', () => {
  const given = Object.fromEntries(
    [...functionSnippets('Codeunit', 7)]
      .filter((s) => /Handler\]$/.test(s.label))
      .map((s) => {
        const [f] = declarations(new CalDocument(unit(fill(s.text, ''))))[0].functions;
        return [
          s.label.slice(1, -1),
          `${f.parameters.map((p) => `${p.byReference ? 'VAR ' : ''}${p.type.replace(/ \d+$/, '')}`).join(';')}${f.returns ? ` : ${f.returns}` : ''}`,
        ];
      }),
  );
  expect(given).toEqual({
    MessageHandler: 'Text[1024]',
    HyperlinkHandler: 'Text[1024]',
    ConfirmHandler: 'Text[1024];VAR Boolean',
    StrMenuHandler: 'Text[1024];VAR Integer;Text[1024]',
    PageHandler: 'VAR TestPage',
    ModalPageHandler: 'VAR TestPage',
    ReportHandler: 'VAR Report',
    RequestPageHandler: 'VAR TestRequestPage',
    FilterPageHandler: 'VAR RecordRef : Boolean',
    SendNotificationHandler: 'VAR Notification : Boolean',
    RecallNotificationHandler: 'VAR Notification : Boolean',
    SessionSettingsHandler: 'VAR SessionSettings : Boolean',
  });
});
test('Q-COR-3: a long line of blanks costs no time', () => {
  const doc = new CalDocument(unit(`    VAR\n${' '.repeat(100_000)}\n`));
  // The best of three: other programs may take the processor meanwhile.
  const once = () => {
    const from = performance.now();
    typeAt(doc, doc.text.indexOf('VAR') + 100_000);
    return performance.now() - from;
  };
  expect(Math.min(once(), once(), once())).toBeLessThan(500);
});
test('DCL-041: a subscriber links to its publisher, with awkward names too', () => {
  const event = {
    name: 'On $Post}',
    parameters: [{ name: 'To Date', byReference: true, type: 'Date' }],
    publishes: { kind: 'Integration', sender: false, globals: false },
  } as unknown as FunctionDeclaration;
  const source = unit(
    fill(subscriber({ type: 'Codeunit', id: 80, name: 'x' } as ObjectDeclaration, event, 3).text, ''),
  );
  expect(problems(source)).toEqual([]);
  const [f] = declarations(new CalDocument(source))[0].functions;
  expect(f.subscribes).toEqual({ type: 'Codeunit', object: '80', event: 'On $Post}', element: '' });
  expect(f.parameters).toEqual(event.parameters);
});
