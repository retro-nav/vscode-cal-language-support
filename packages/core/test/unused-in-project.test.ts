// What nothing in a whole project uses (specs/006: G1 to G5).
import { expect, test } from 'vitest';
import {
  CalDocument,
  Meanings,
  ProjectUses,
  type Workspace,
  declarations,
  foldCase,
  usesOfFile,
} from '../src/index.ts';
import { MOST_GROWTH, growth } from './growth.ts';

/** Every thing that is not used, as `state kind Object.name`, and why it is kept. */
function unusedIn(...files: string[]): string[] {
  const objects = files.flatMap((text) => declarations(new CalDocument(text)));
  const numbered = (type: string, id: number) => objects.filter((object) => object.type === type && object.id === id);
  const workspace: Workspace = {
    object: (type, id) => numbered(type, id)[0],
    named: (type, name) => objects.find((object) => object.type === type && foldCase(object.name) === foldCase(name)),
  };
  const project = new ProjectUses(({ type, id }) => {
    const { name } = numbered(type, id)[0];
    return objects.filter((object) => object.type === type && (object.id === id || object.name === name)).length > 1;
  });
  for (const text of files) {
    const doc = new CalDocument(text);
    project.add(usesOfFile(doc, new Meanings(doc, workspace)));
  }
  return [...project.unused()].map(({ kind, name, object, state, kept }) =>
    [
      state,
      kind,
      `${object.type} ${object.id}`,
      ...(kind === 'object' ? [] : [foldCase(name)]),
      ...(kept ? [`(${kept})`] : []),
    ].join(' '),
  );
}

const codeunit = (
  id: number,
  code: string,
  { variables = '', properties = '' } = {},
) => `OBJECT Codeunit ${id} Unit ${id}
{
  PROPERTIES
  {
${properties}    OnRun=BEGIN
          END;

  }
  CODE
  {
${variables && `    VAR\n${variables}\n`}${code}
    BEGIN
    END.
  }
}
`;
const procedure = (name: string, body = '', { locals = '', attribute = '', parameters = '' } = {}) => `
${attribute && `    [${attribute}]\n`}    PROCEDURE ${name}@${name.length + 100}(${parameters});
${locals && `    VAR\n      ${locals}\n`}    BEGIN
      ${body}
    END;
`;
const table = (fields = '', keys = '') => `OBJECT Table 50000 Boat
{
  PROPERTIES
  {
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10        }
    { 2   ;   ;Mast Height         ;Decimal       }
${fields}  }
  KEYS
  {
    {    ;No.${keys}                                    ;Clustered=Yes }
  }
  CODE
  {

    BEGIN
    END.
  }
}
`;
const BOAT = 'Boat@1000 : Record 50000;';
/** Runs the codeunits, so that only what is asked about is left. */
const start = (body: string, locals = '') =>
  codeunit(50099, procedure('Start', body, { locals, attribute: 'External' }));
const about = (what: string, found: string[]) => found.filter((line) => line.includes(what));

test('RES-030, G1: what nothing names is unnamed, and a use in another file changes that', () => {
  const harbour = codeunit(50001, procedure('Moor'));
  expect(unusedIn(table(), harbour)).toEqual([
    'unnamed object Table 50000',
    'unnamed field Table 50000 mast height',
    'unnamed object Codeunit 50001',
    'unnamed function Codeunit 50001 moor',
  ]);
  const caller = start('Harbour.Moor; Boat."Mast Height" := 1;', `Harbour@1001 : Codeunit 50001;\n      ${BOAT}`);
  expect(about('50099', unusedIn(table(), harbour, caller))).toEqual([
    'unnamed object Codeunit 50099 (external)',
    'unnamed function Codeunit 50099 start (external)',
  ]);
  expect(unusedIn(table(), harbour, caller)).toHaveLength(2);
});

test('RES-033, DCL-010: a view and a whole name in a text constant count as in any text, and a number does not', () => {
  const text = (value: string) => start('MESSAGE(Sunk);', `Sunk@1002 : TextConst 'ENU=${value}';`);
  expect(unusedIn(table(), text('WHERE(Mast Height=CONST(1))')).join()).not.toContain('mast height');
  const harbour = codeunit(50001, procedure('Moor'));
  expect(about('moor', unusedIn(harbour, text('Moor')))).toEqual(['unnamed function Codeunit 50001 moor (text)']);
  expect(about('Table', unusedIn(table(), text('50000')))).toContain('unnamed object Table 50000');
});

test('OBJ-070, RES-020, G1: a menu, a key and a run by number are uses', () => {
  const menu = `OBJECT MenuSuite 1090 Dept
{
  PROPERTIES
  {
  }
  MENUNODES
  {
    { MenuItem       ;[{11111111-1111-1111-1111-111111111111}] ;RunObjectType=Codeunit;
                                                                  RunObjectID=50001 }
  }
}
`;
  expect(unusedIn(codeunit(50001, ''), menu)).toEqual([]);
  expect(about('mast height', unusedIn(table('', ',Mast Height')))).toEqual([]);
  expect(about('50001', unusedIn(codeunit(50001, ''), start('CODEUNIT.RUN(50001);')))).toEqual([]);
});

test('RES-030, G2: an object that is only a variable, or stands in Permissions, is named only', () => {
  expect(about('Table 50000', unusedIn(table(), start('', BOAT)))[0]).toBe('named only object Table 50000');
  const permitted = codeunit(50001, '', { properties: '    Permissions=TableData 50000=r;\n' });
  expect(about('Table 50000', unusedIn(table(), permitted))[0]).toBe('named only object Table 50000');
  expect(about('object Table 50000', unusedIn(table(), start('Boat.FINDFIRST;', BOAT)))).toEqual([]);
  expect(about('object Table 50000', unusedIn(table(), start('Start(Boat);', BOAT)))).toEqual([]);
});

test('RES-030, G3: what only names itself is not used', () => {
  const alone = codeunit(50001, procedure('Moor', 'Moor; Again.Moor;', { locals: 'Again@1000 : Codeunit 50001;' }));
  expect(unusedIn(alone)).toEqual(['unnamed object Codeunit 50001', 'unnamed function Codeunit 50001 moor']);
});

test('RES-031, DCL-027, SEM-054, G4: a reason to keep it is said', () => {
  const kept = (attribute: string, parameters = '') =>
    about('function', unusedIn(codeunit(50001, procedure('Moor', '', { attribute, parameters }))))[0];
  expect(kept('External')).toBe('unnamed function Codeunit 50001 moor (external)');
  expect(kept('Integration')).toBe('unnamed function Codeunit 50001 moor (publisher)');
  expect(kept('EventSubscriber(Codeunit,80,OnBeforePost,"",Skip,Skip)')).toBe(
    'unnamed function Codeunit 50001 moor (platform)',
  );
  expect(kept('', 'Hint@1000 : Notification')).toBe('unnamed function Codeunit 50001 moor (notification)');

  const harbour = codeunit(50001, procedure('Moor'));
  expect(about('50001', unusedIn(harbour, start("Say('Moor'); Id := 50001;")))).toEqual([
    'unnamed object Codeunit 50001 (number)',
    'unnamed function Codeunit 50001 moor (text)',
  ]);
  const height = (body: string, locals: string) => about('mast height', unusedIn(table(), start(body, locals)))[0];
  expect(height('Boat.TRANSFERFIELDS(Old);', `${BOAT}\n      Old@1001 : Record 50001;`)).toMatch(/\(copied\)$/);
  expect(height('Old.TRANSFERFIELDS(Boat);', `${BOAT}\n      Old@1001 : Record 50001;`)).toMatch(/\(copied\)$/);
  expect(height('x := Ref.FIELD(2);', 'Ref@1000 : RecordRef;')).toMatch(/\(number\)$/);
});

test('RES-033, G10: nobody reads what the names in a form of NAV 2009 mean, so every word in it may be a use', () => {
  const form = `OBJECT Form 50010 Boats
{
  PROPERTIES
  {
  }
  CONTROLS
  {
    { 1   ;TextBox      ;220  ;220  ;1700 ;440  ;SourceExpr="Mast Height" }
  }
  CODE
  {
    VAR
      Harbour@1000 : Codeunit 50001;

    BEGIN
    END.
  }
}
`;
  expect(unusedIn(table(), codeunit(50001, procedure('Moor')), form)).toEqual([
    'unnamed object Table 50000',
    'unnamed function Codeunit 50001 moor',
  ]);
});

test('RES-033, SEM-100, OBJ-080, G5: in doubt it is used', () => {
  const missing = start('WITH Ship DO "Mast Height" := 1;', 'Ship@1000 : Record 60000;');
  expect(about('mast height', unusedIn(table(), missing))).toEqual([]);
  const ofMissing = start('Ship."Mast Height" := 1;', 'Ship@1000 : Record 60000;');
  expect(about('mast height', unusedIn(table(), ofMissing))).toHaveLength(1);

  const broken = start('Boat."Mast Height" := (1;', BOAT);
  expect(about('Table 50000', unusedIn(table(), broken))).toEqual([]);
  expect(unusedIn(codeunit(50001, procedure('Moor')), codeunit(50001, procedure('Moor')))).toEqual([]);
});

const HARBOUR = codeunit(50001, procedure('Moor'));
const old = (type: string, body: string) => `OBJECT ${type} 50010 Old\n{\n${body}\n}\n`;

test('RES-033, SEM-100: text outside of every object may use anything', () => {
  const caller = start('Harbour.Moor; Boat."Mast Height" := 1;', `Harbour@1001 : Codeunit 50001;\n      ${BOAT}`);
  const conflict = caller.replace(/^(.*)\n/, '<<<<<<< HEAD\n$1\n=======\n$1 new\n>>>>>>> theirs\n');
  expect(unusedIn(table(), HARBOUR, conflict).filter((line) => !line.includes('50099'))).toEqual([]);
});

test('RES-033, Q-COR-6: what nobody reads may use anything: a classic report, and numbers behind a word in a form', () => {
  const report = old(
    'Report',
    '  DATAITEMS\n  {\n    { PROPERTIES\n      {\n        DataItemTable=Table50000;\n        DataItemTableView=SORTING(Mast Height);\n        OnAfterGetRecord=BEGIN Harbour.Moor; END;\n      }\n    }\n  }',
  );
  const found = unusedIn(table(), HARBOUR, report);
  expect(found.filter((line) => /Table 50000|moor/.test(line))).toEqual([]);
  const form = old('Form', '  PROPERTIES\n  {\n    SourceTable=Table50000;\n    RunObject=Codeunit50001;\n  }');
  expect(unusedIn(table(), HARBOUR, form).filter((line) => line.includes('object'))).toEqual([]);
});

test('RES-033: a link to a page that is missing may name a field of any table', () => {
  const page = `OBJECT Page 50020 Boats
{
  PROPERTIES
  {
    SourceTable=Table50005;
    ActionList=ACTIONS
    {
      { 1   ;0   ;ActionContainer;
                  ActionContainerType=RelatedInformation }
      { 2   ;1   ;Action    ;
                  RunObject=Page 60000;
                  RunPageLink=Mast Height=CONST(1) }
    }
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
`;
  expect(about('mast height', unusedIn(table(), page))).toEqual([]);
});

test('PRP-002, RES-020: the key of a page for OData names fields', () => {
  const page =
    'OBJECT Page 50020 Boats\n{\n  PROPERTIES\n  {\n    SourceTable=Table50000;\n    ODataKeyFields=Mast Height;\n  }\n  CONTROLS\n  {\n  }\n}\n';
  expect(about('mast height', unusedIn(table(), page))).toEqual([]);
});

test.each([
  "Run('','Moor');",
  "x := ''; Run('Moor');",
  "Run('''','Moor');",
  "{ don't } Run('Moor');",
  `Run('${'x'.repeat(200)}','Moor');`,
])('DCL-032, G4: the name in %s stands in a text', (body) => {
  expect(about('moor', unusedIn(HARBOUR, start(body)))).toEqual(['unnamed function Codeunit 50001 moor (text)']);
});

test.each(['WITH Ref DO x := FIELD(2);', 'x := Ref.FIELD(2 {height});', 'x := Ref.FIELD( 2 );'])(
  'SEM-054, G4: %s keeps field 2',
  (body) => {
    expect(about('mast height', unusedIn(table(), start(body, 'Ref@1000 : RecordRef;')))).toEqual([
      'unnamed field Table 50000 mast height (number)',
    ]);
  },
);

test('RES-033: a view in a text may name fields', () => {
  const view = start("Boat.SETVIEW('WHERE(Mast Height=CONST(1))');", BOAT);
  expect(about('mast height', unusedIn(table(), view))).toEqual([]);
});

test.each(['IF Id IN [50001..50003] THEN;', 'CASE Id OF 50000..50001: ; END;', "Id.SETFILTER('50001..50003');"])(
  'G4: in %s stands the number of an object',
  (body) => {
    expect(about('object Codeunit 50001', unusedIn(HARBOUR, start(body)))).toEqual([
      'unnamed object Codeunit 50001 (number)',
    ]);
  },
);

test.each([
  'RunObjectType=Yacht;RunObjectID=50001',
  'RunObjectID=50001',
  'RunObjectType=[Codeunit];RunObjectID=[50001]',
  'RunObjectID=Codeunit50001',
])('OBJ-070: a menu item with %s keeps the object', (item) => {
  const menu = `OBJECT MenuSuite 1090 Dept\n{\n  MENUNODES\n  {\n    { MenuItem ;[{11111111-1111-1111-1111-111111111111}] ;${item} }\n  }\n}\n`;
  expect(about('unnamed object Codeunit 50001', unusedIn(codeunit(50001, ''), menu))).toEqual([
    'unnamed object Codeunit 50001 (number)',
  ]);
});

test('RES-033, OBJ-080: of two objects with one name nobody knows which one is meant', () => {
  const other = HARBOUR.replace('Codeunit 50001', 'Codeunit 50002');
  expect(unusedIn(HARBOUR, other)).toEqual([]);
});

test('RES-031, DCL-032: the platform runs a codeunit with a subtype, also without any function', () => {
  expect(unusedIn(codeunit(50001, '', { properties: '    Subtype=TestRunner;\n' }))).toEqual([
    'unnamed object Codeunit 50001 (platform)',
  ]);
});

test('Q-PER-4: an object with thousands of functions takes no long step', () => {
  const look = (count: number) => {
    const functions = Array.from({ length: count }, (_, i) => procedure(`F${i}`).replace(/@\d+/, `@${i + 1}`));
    expect(unusedIn(codeunit(50001, functions.join('')))).toHaveLength(count + 1);
  };
  expect(growth(look, 500)).toBeLessThan(MOST_GROWTH);
});
