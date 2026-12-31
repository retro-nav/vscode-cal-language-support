// The page about the rules is written by a tool, and its examples are true (specs/007, H11).
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { type RuleExample, ruleExamples } from '../../../tools/build/rule-examples.ts';
import { RULE_PAGE, rulePage } from '../../../tools/build/rule-page.ts';
import {
  CalDocument,
  Meanings,
  type RuleCode,
  SyntaxKind,
  type Workspace,
  declarations,
  isAboutProject,
  pathTo,
  problemsToReport,
  readRuleFile,
  ruleCodes,
} from '../src/index.ts';
import { canBeIgnored, canBeSilenced } from '../src/features/reported/silencing.ts';

const LANGUAGES = ['ENU', 'DEU'];

const indented = (code: string, by: number) => code.replace(/^(?=.)/gm, ' '.repeat(by));

/** The example where it belongs, among the names that all examples share. */
function objectsWith(code: string, { is = 'statements' }: RuleExample): string {
  const part = (kind: string) => (is === kind ? code : '');
  const isInTable = is === 'fields';
  return `OBJECT Table 50000 Customer
{
  PROPERTIES
  {
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code20         }
    { 2   ;   ;Name                ;Text50         }
    { 3   ;   ;Balance             ;Decimal       ;FieldClass=FlowField }
    { 4   ;   ;Blocked             ;Boolean        }
${indented(isInTable ? code : '', 4)}
  }
  KEYS
  {
    {    ;No.                                     }
  }
  FIELDGROUPS
  {
  }
  CODE
  {

    BEGIN
    END.
  }
}

OBJECT Table 50001 Vendor
{
  PROPERTIES
  {
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code20         }
    { 2   ;   ;Name                ;Text50         }
    { 4   ;   ;Payment Days        ;Integer        }
  }
  KEYS
  {
    {    ;No.                                     }
  }
  FIELDGROUPS
  {
  }
  CODE
  {

    BEGIN
    END.
  }
}

OBJECT Page 50000 Customer Card
{
  PROPERTIES
  {
    SourceTable=Table50000;
  }
  CONTROLS
  {
  }
  CODE
  {

    BEGIN
    END.
  }
}

OBJECT Codeunit 50000 Send Letter
{
  PROPERTIES
  {
  }
  CODE
  {
    VAR
      Customer@1000 : Record 50000;
      Customer2@1001 : Record 50000;
      TempCustomer@1002 : TEMPORARY Record 50000;
      Vendor@1003 : Record 50001;
      CustomerCard@1004 : Page 50000;
      ShortName@1005 : Text[20];
      Total@1006 : Integer;
      DueDate@1007 : Date;
      LateMsg@1008 : TextConst 'ENU=%1 is late.;DEU=%1 ist zu spät.';
      SureQst@1009 : TextConst 'ENU=Are you sure?;DEU=Sind Sie sicher?';
${indented(part('globals'), 6)}

${indented(part('functions'), 4)}

    PROCEDURE Statements@100();
    BEGIN
${indented(part('statements'), 6)}
    END;

    BEGIN
    END.
  }
}
`;
}

function foundIn(doc: CalDocument, code: string) {
  expect(doc.problems(), code).toEqual([]);
  const objects = declarations(doc);
  const workspace: Workspace = {
    object: (type, id) => objects.find((object) => object.type === type && object.id === id),
    named: (type, name) => objects.find((object) => object.type === type && object.name === name),
  };
  const result = readRuleFile('{ "rules": { "complex-function": { "limit": 3 } } }');
  if (!('file' in result)) {
    throw new Error('the rule file of this test is wrong');
  }
  const rules = { rules: result.file.rules, ownNumbers: [] };
  return [...problemsToReport(doc, new Meanings(doc, workspace), { rules, languages: LANGUAGES })].flat();
}

test('H11: the page is what the tool writes', () => {
  expect(readFileSync(RULE_PAGE, 'utf8'), 'run `generate`').toBe(rulePage());
});

describe('H11: every example is true', () => {
  const inOneFile: RuleCode[] = ruleCodes.filter((code) => !isAboutProject(code));
  test.each(inOneFile)('%s', (code) => {
    const example = ruleExamples[code];
    const codesIn = (part: string) =>
      foundIn(new CalDocument(objectsWith(part, example)), part).map((problem) => problem.code);
    expect(codesIn(example.before), 'before').toContain(code);
    expect(codesIn(example.after), 'after').not.toContain(code);
  });
  test.each(inOneFile.filter(canBeSilenced))('F-RUL-11: a comment can ignore %s where it is found in code', (code) => {
    const example = ruleExamples[code];
    const doc = new CalDocument(objectsWith(example.before, example));
    const places = foundIn(doc, example.before).filter((problem) => problem.code === code);
    const isInCode = ({ start }: { start: number }) =>
      pathTo(doc, start + 1).some(({ node }) => node.kind === SyntaxKind.Block);
    expect(new Set(places.map(isInCode))).toEqual(new Set([canBeIgnored(code)]));
  });
});
