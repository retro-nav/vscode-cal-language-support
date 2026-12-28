// Completion of names in code, through the protocol (specs/003-writing.md: C5, C6, C7; F-CMP-1 to 4).
import { expect, test } from 'vitest';
import {
  acceptInCode,
  editOf,
  itemsAt,
  itemsInCode,
  labelsAt,
  labelsInCode,
  labelsOf,
  listAt,
  originOf,
  resolveItem,
  withLabel,
} from './completion-editor.ts';
import { TABLES, yardWith } from './completion-fixtures.ts';

test('C5, RES-010: behind a record stand its fields, its functions and what the platform adds, in this order', async () => {
  const all = await itemsInCode('Boat.│', '.');
  expect(labelsOf(all).slice(0, 6)).toEqual(['No.', 'Name', 'Kind', 'To', 'Old Name', 'Repaint']);
  expect(labelsOf(all)).toContain('SETRANGE');
  expect(labelsOf(all)).not.toContain('Hidden'); // local
  expect(labelsOf(all)).not.toContain('Depth');
  expect(originOf(all[0])).toBe('Boat');
  expect(originOf(withLabel(all, 'SETRANGE'))).toBe('platform');
  expect(all[5].labelDetails?.detail).toBe('(Colour;Times)');
  expect(all[4].tags).toEqual([1]);
  expect(all.map((item) => item.sortText)).toEqual(all.map((item) => item.sortText).toSorted());
});

test('C5, LEX-002, LEX-010: a name gets quotes only where it needs them, and never twice', async () => {
  expect(await acceptInCode('Boat.│', 'No.')).toBe('Boat."No."');
  expect(await acceptInCode('Boat.│', 'Name')).toBe('Boat.Name');
  expect(await acceptInCode('Boat.│', 'To')).toBe('Boat."To"');
  expect(await acceptInCode('Boat."N│', 'No.')).toBe('Boat."No."');
  expect(await acceptInCode('Boat."N│', 'Name')).toBe('Boat."Name"');
  expect(await acceptInCode('Boat."N│"', 'No.')).toBe('Boat."No."');
  expect(await acceptInCode('Boat."│o."', 'No.')).toBe('Boat."No."');
  expect(await acceptInCode('Boat.Na│me', 'Name')).toBe('Boat.Name');
});

test('C5, F-CMP-4, EXP-030: only fields where a function takes a field', async () => {
  const fields = ['No.', 'Name', 'Kind', 'To', 'Old Name'];
  expect(await labelsInCode('Boat.SETRANGE(│', '(')).toEqual(fields);
  expect(await labelsInCode('Boat.SETCURRENTKEY(Name,│', ',')).toEqual(fields);
  expect(await acceptInCode('Boat.SETRANGE(│);', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await acceptInCode('Boat.SETRANGE("│);', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await acceptInCode('Boat.SETRANGE("│");', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await acceptInCode('Boat.SETRANGE("N│");', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await acceptInCode('Boat.SETRANGE("N│,Boat."Name");', 'No.')).toBe('Boat.SETRANGE("No.",Boat."Name");');
  expect(await labelsInCode('Boat.SETRANGE("No.",│')).toContain('Depth'); // the second is a value
});

test('a bracket or a comma opens no list where any value can stand, and one colon never does', async () => {
  expect(await itemsInCode('Launch(│', '(')).toEqual([]);
  expect(await itemsInCode('Boat.SETRANGE("No.",│', ',')).toEqual([]);
  expect(await itemsInCode('Boat.Kind:│', ':')).toEqual([]);
  expect(await labelsInCode('Launch(│')).toContain('Boat'); // when somebody asks
});

test('C6, PRP-054: options in their order with their numbers, the blank one too', async () => {
  const all = await itemsInCode('Boat.Kind := Boat.Kind::│', ':');
  expect(all.map((item) => [item.label, originOf(item)])).toEqual([
    ['" "', '0'],
    ['Motor', '1'],
    ['Sailing Boat', '2'],
    ['End', '3'],
  ]);
  expect(await acceptInCode('Boat.Kind::│', '" "')).toBe('Boat.Kind::" "');
  expect(await acceptInCode('Boat.Kind::S│', 'Sailing Boat')).toBe('Boat.Kind::"Sailing Boat"');
  expect(await acceptInCode('Boat.Kind::│', 'End')).toBe('Boat.Kind::"End"');
  expect(await labelsInCode('EVALUATE(TEXTENCODING::│')).toContain('UTF8');
});

test('C6, F-CMP-2: objects by name; the last of thousands is found when enough is typed', async () => {
  expect((await itemsInCode('PAGE.RUN(PAGE::│', ':')).map((item) => [item.label, originOf(item)])).toEqual([
    ['Boat Card', 'Page 50010'],
  ]);
  expect(await acceptInCode('PAGE.RUN(PAGE::"Bo│', 'Boat Card')).toBe('PAGE.RUN(PAGE::"Boat Card"');
  const objects = await listAt(yardWith('PAGE.RUN(DATABASE::│'), ':');
  expect(objects!.isIncomplete).toBe(true);
  expect(objects!.items.length).toBeLessThan(1000);
  expect(await labelsInCode('PAGE.RUN(DATABASE::"thing 4999│')).toEqual(['Thing 4999']);
  expect(await labelsInCode('PAGE.RUN(DATABASE::Harb│')).toContain('Harbour Master');
});

test('C7, RES-001: bare names, each with where it comes from; none of another function', async () => {
  const all = await itemsInCode('│');
  const originOfLabel = (label: string) => originOf(withLabel(all, label));
  expect(
    ['Boat', 'Depth', 'Ghost', 'Name', 'Total', 'Launch', 'Other', 'MESSAGE', 'DATABASE', 'IF'].map(originOfLabel),
  ).toEqual(['parameter', 'parameter', 'local', 'global', 'global', 'Yard', 'Yard', 'platform', '', undefined]);
  expect(labelsOf(all)).toContain('IF');
  for (const unwanted of ['Elsewhere', 'Speed', 'Rec', 'xRec', 'No.', 'SETRANGE']) {
    expect(labelsOf(all), unwanted).not.toContain(unwanted);
  }
});

test('C7, OBJ-003: the record of a codeunit exists in OnRun only', async () => {
  const all = await itemsAt(yardWith('', '│'));
  const originOfLabel = (label: string) => originOf(withLabel(all, label));
  expect(['Speed', 'Rec', 'No.', 'Name', 'Total'].map(originOfLabel)).toEqual([
    'local',
    'platform',
    'Boat',
    'Boat',
    'global',
  ]);
  expect(labelsOf(all)).not.toContain('xRec');
  expect(labelsOf(all).filter((label) => label === 'Name')).toHaveLength(1); // the field hides the global
});

test('C7, RES-011, DCL-020: a local function of another object is not offered, also where its record needs no name', async () => {
  for (const line of ['│', 'WITH Boat DO │', 'WITH Post DO │']) {
    const all = await labelsInCode(line);
    expect(all, line).not.toContain('Hidden');
    expect(all, line).not.toContain('Secret');
    expect(all, line).toEqual(expect.arrayContaining(['DATABASE', 'SYSTEM']));
  }
  expect((await labelsInCode('WITH Boat DO TEXTENC│')).map((label) => label.toUpperCase())).toContain('TEXTENCODING');
  const page = TABLES.slice(TABLES.indexOf('OBJECT Page')).replace(
    /\}\n$/,
    '  CODE\n  {\n    PROCEDURE Show@1();\n    BEGIN\n      │\n    END;\n\n    BEGIN\n    END.\n  }\n}\n',
  );
  const all = await labelsAt(page);
  expect(all).toContain('Repaint');
  expect(all).not.toContain('Hidden');
});

test('LEX-012: BREAK of a report needs no quotes, that of the debugger has them', async () => {
  const report = yardWith('')
    .replace('OBJECT Codeunit 50020', 'OBJECT Report 50020')
    .replace('        Total += 1\n', '        CurrReport.BR│\n');
  const item = withLabel(await itemsAt(report), 'BREAK');
  expect(editOf(item).newText).toBe('BREAK');
  expect(await acceptInCode('DEBUGGER.BR│', 'BREAK')).toBe('DEBUGGER."BREAK"');
});

test('LEX-002: a quote in a comment behind the name is no end of a name', async () => {
  expect(await acceptInCode('Boat."N│" := \'\'; // 5" pipe', 'No.')).toBe('Boat."No." := \'\'; // 5" pipe');
  expect(await acceptInCode('Boat."N│" := \'\'; { 5" pipe }', 'No.')).toBe('Boat."No." := \'\'; { 5" pipe }');
});

test('C7, STM-030: inside WITH its members come first, and say so', async () => {
  const all = await itemsInCode('WITH Boat DO IF │');
  expect(labelsOf(all)[0]).toBe('No.');
  expect(originOf(all[1])).toBe('Boat (WITH)');
  expect(originOf(withLabel(all, 'Depth'))).toBe('parameter');
});

test('RES-004: of a table that is not here only what every record has', async () => {
  const all = await itemsInCode('Ghost.│');
  expect(new Set(all.map(originOf))).toEqual(new Set(['platform']));
  expect(await itemsInCode('Ghost.SETRANGE(│')).toEqual([]);
  expect(await itemsInCode('Ghost.Kind::│')).toEqual([]);
  expect(await itemsInCode('Unheard.│')).toEqual([]);
});

test('RES-014: the elements of an array of records', async () => {
  expect(await labelsInCode('Boats[1].│')).toContain('No.');
});

test('behind a value only an operator or a word can stand', async () => {
  const all = await labelsInCode('IF Depth │');
  expect(all).toContain('THEN');
  expect(all).not.toContain('Boat');
});

test('nothing in texts, comments, numbers, behind a closed name, or where names are declared', async () => {
  for (const line of ["MESSAGE('Boat.│", '// Boat.│', '{ Boat.│ }', 'Total := 5│', 'Boat."No."│', 'Boat.Kind := 1.│']) {
    expect(await itemsInCode(line), line).toEqual([]);
  }
  expect(await itemsAt(yardWith('').replace('Total@2', 'Tot│al@2'))).toEqual([]);
});

test('what stands behind the cursor changes nothing', async () => {
  expect(await labelsInCode("Boat.│\n        Boat.Name := 'x'; END; END; ) THEN")).toEqual(
    await labelsInCode('Boat.│'),
  );
});

test('the text beside the list is that of a hover', async () => {
  const [first] = await itemsInCode('Boat.│');
  const resolved = await resolveItem(first);
  expect((resolved.documentation as { value: string }).value).toContain('Field 1 of table 50000 **Boat**');
});

test('Q-COR-3: a long line of slashes behind the cursor', async () => {
  const started = performance.now();
  await itemsInCode(`│\n        ${'/'.repeat(120)}`);
  await itemsAt(
    yardWith('').replace('    LOCAL PROCEDURE Other', `    │\n    ${'/'.repeat(120)}\n    LOCAL PROCEDURE Other`),
  );
  expect(performance.now() - started).toBeLessThan(5000);
});
