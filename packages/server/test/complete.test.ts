// Completion through the protocol (specs/003-writing.md: C5, C6, C7; F-CMP-1 to 4).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  type CompletionItem,
  type CompletionList,
  type InitializeResult,
  type SignatureHelp,
  StreamMessageReader,
  StreamMessageWriter,
  createConnection,
  createProtocolConnection,
} from 'vscode-languageserver/node';
import { serve } from '../src/main.ts';

const TABLES = `OBJECT Table 50000 Boat
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;Name                ;Text30         }
    { 3   ;   ;Kind                ;Option        ;OptionString=[ ,Motor,Sailing Boat,End] }
    { 4   ;   ;To                  ;Date           }
    { 5   ;   ;Old Name            ;Text30        ;ObsoleteState=Pending }
  }
  CODE
  {
    PROCEDURE Repaint@1(Colour@1000 : Code[10];Times@1001 : Integer);
    BEGIN
    END;

    LOCAL PROCEDURE Hidden@2();
    BEGIN
    END;

    BEGIN
    END.
  }
}
OBJECT Table 50001 Harbour Master
{
  FIELDS
  {
    { 1   ;   ;Code                ;Code10         }
  }
}
OBJECT Table 50300 Länder Region
{
}
OBJECT Codeunit 50002 Boat-Post
{
  CODE
  {
    LOCAL PROCEDURE Secret@3();
    BEGIN
    END;

    PROCEDURE Sample@2(SampleText@1000 : Text;VAR Lines@1003 : Integer;Codepage@1001 : Integer) : Boolean;
    BEGIN
    END;

    [Integration(TRUE)]
    LOCAL PROCEDURE OnAfterPost@1(VAR Boat@1000 : Record 50000;"To Date"@1001 : Date);
    BEGIN
    END;

    BEGIN
    END.
  }
}
OBJECT Page 50010 Boat Card
{
  PROPERTIES
  {
    SourceTable=Table50000;
  }
}
`;
/** A codeunit with `line` in one of its functions; what stands behind the line is not finished either. */
const unit = (line: string, run = '') => `OBJECT Codeunit 50020 Yard
{
  PROPERTIES
  {
    TableNo=50000;
    OnRun=VAR
            Speed@1000 : Integer;
          BEGIN
            ${run}
          END;

  }
  CODE
  {
    VAR
      Name@1 : Text;
      Total@2 : Decimal;
      Text001@3 : TextConst '@@@=%1 = customer name, %2 = the date;DEU=%1 fehlt am %2;ENU=%1 is missing on %2';
      Text002@4 : TextConst 'ENU=Done.';
      Post@5 : Codeunit 50002;

    PROCEDURE Launch@1(VAR Boat@1000 : Record 50000;Depth@1001 : Integer) : Boolean;
    VAR
      Ghost@1002 : Record 50099;
      Boats@1003 : ARRAY [3] OF Record 50000;
    BEGIN
      IF Depth > 1 THEN BEGIN
        Total += 1
        ${line}
      Total := 2;
    END;

    LOCAL PROCEDURE Other@2(Elsewhere@1000 : Integer);
    BEGIN
    END;

    BEGIN
    END.
  }
}
`;
const crlf = (s: string) => s.replaceAll('\n', '\r\n');
const dir = mkdtempSync(join(tmpdir(), 'cal-'));
const textDocument = { uri: pathToFileURL(join(dir, 'unit.cal')).href };
const [up, down] = [new PassThrough(), new PassThrough()];
serve(
  createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
  resolve('packages/server/src/worker.ts'),
  resolve('packages/server/src/seeker.ts'),
);
const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
editor.listen();
let version = 1;
let triggers: string[] = [];
let text = '';
/** The list with the cursor at `│`. */
async function list(marked: string, triggerCharacter?: string): Promise<CompletionList | null> {
  const at = marked.indexOf('│');
  const before = marked.slice(0, at).split('\n');
  text = marked.replace('│', '');
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { ...textDocument, version: ++version },
    contentChanges: [{ text }],
  });
  if (triggerCharacter) {
    expect(triggers).toContain(triggerCharacter);
  }
  return editor.sendRequest<CompletionList | null>('textDocument/completion', {
    textDocument,
    position: { line: before.length - 1, character: before[before.length - 1].length },
    context: triggerCharacter ? { triggerKind: 2, triggerCharacter } : { triggerKind: 1 },
  });
}
const items = async (line: string, trigger?: string) => (await list(unit(line), trigger))?.items ?? [];
const names = (all: CompletionItem[]) => all.map((i) => i.label);
const from = (i: CompletionItem | undefined) => i?.labelDetails?.description;
/** The line after `label` was accepted. */
async function accept(line: string, label: string) {
  const one = (await items(line)).find((i) => i.label === label);
  const edit = one?.textEdit;
  if (!edit || !('range' in edit)) {
    return `no ${label}`;
  }
  const row = text.split('\n')[edit.range.start.line];
  expect(edit.range.end.line).toBe(edit.range.start.line);
  // The editor drops what does not begin like the typed part.
  const typed = row.slice(edit.range.start.character, line.indexOf('│') + 8);
  expect(one.filterText!.toLowerCase().startsWith(typed.toLowerCase()), `${one.filterText} for ${typed}`).toBe(true);
  return (row.slice(0, edit.range.start.character) + edit.newText + row.slice(edit.range.end.character)).trim();
}

beforeAll(async () => {
  writeFileSync(join(dir, 'tables.txt'), crlf(TABLES));
  const many = Array.from({ length: 5000 }, (_, i) => `OBJECT Table ${60000 + i} Thing ${i}\r\n{\r\n}\r\n`).join('');
  writeFileSync(join(dir, 'many.txt'), many);
  const { capabilities } = await editor.sendRequest<InitializeResult>('initialize', {
    processId: null,
    rootUri: null,
    capabilities: { textDocument: { completion: { completionItem: { snippetSupport: true } } } },
    workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'x' }],
  });
  triggers = capabilities.completionProvider!.triggerCharacters!;
  await editor.sendNotification('initialized', {});
  await editor.sendNotification('textDocument/didOpen', {
    textDocument: { ...textDocument, languageId: 'cal', version, text: unit('') },
  });
  // On a busy computer reading takes longer than an answer waits; what is said then is no part of these tests.
  for (let state = ''; state !== 'ready'; await new Promise((next) => setTimeout(next, 20))) {
    ({
      index: { state },
    } = await editor.sendRequest<{ index: { state: string } }>('cal/state', {}));
  }
});
afterAll(() => {
  editor.dispose();
  rmSync(dir, { recursive: true, force: true });
});

test('C5, RES-010: behind a record stand its fields, its functions and what the platform adds, in this order', async () => {
  const all = await items('Boat.│', '.');
  expect(names(all).slice(0, 6)).toEqual(['No.', 'Name', 'Kind', 'To', 'Old Name', 'Repaint']);
  expect(names(all)).toContain('SETRANGE');
  expect(names(all)).not.toContain('Hidden'); // local
  expect(names(all)).not.toContain('Depth');
  expect(from(all[0])).toBe('Boat');
  expect(from(all.find((i) => i.label === 'SETRANGE'))).toBe('platform');
  expect(all[5].labelDetails?.detail).toBe('(Colour;Times)');
  expect(all[4].tags).toEqual([1]);
  expect(all.map((i) => i.sortText)).toEqual(all.map((i) => i.sortText).toSorted());
});
test('C5, LEX-002, LEX-010: a name gets quotes only where it needs them, and never twice', async () => {
  expect(await accept('Boat.│', 'No.')).toBe('Boat."No."');
  expect(await accept('Boat.│', 'Name')).toBe('Boat.Name');
  expect(await accept('Boat.│', 'To')).toBe('Boat."To"');
  expect(await accept('Boat."N│', 'No.')).toBe('Boat."No."');
  expect(await accept('Boat."N│', 'Name')).toBe('Boat."Name"');
  expect(await accept('Boat."N│"', 'No.')).toBe('Boat."No."');
  expect(await accept('Boat."│o."', 'No.')).toBe('Boat."No."');
  expect(await accept('Boat.Na│me', 'Name')).toBe('Boat.Name');
});
test('C5, F-CMP-4, EXP-030: only fields where a function takes a field', async () => {
  const fields = ['No.', 'Name', 'Kind', 'To', 'Old Name'];
  expect(names(await items('Boat.SETRANGE(│', '('))).toEqual(fields);
  expect(names(await items('Boat.SETCURRENTKEY(Name,│', ','))).toEqual(fields);
  expect(await accept('Boat.SETRANGE(│);', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await accept('Boat.SETRANGE("│);', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await accept('Boat.SETRANGE("│");', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await accept('Boat.SETRANGE("N│");', 'No.')).toBe('Boat.SETRANGE("No.");');
  expect(await accept('Boat.SETRANGE("N│,Boat."Name");', 'No.')).toBe('Boat.SETRANGE("No.",Boat."Name");');
  expect(names(await items('Boat.SETRANGE("No.",│'))).toContain('Depth'); // the second is a value
});
test('a bracket or a comma opens no list where any value can stand, and one colon never does', async () => {
  expect(await items('Launch(│', '(')).toEqual([]);
  expect(await items('Boat.SETRANGE("No.",│', ',')).toEqual([]);
  expect(await items('Boat.Kind:│', ':')).toEqual([]);
  expect(names(await items('Launch(│'))).toContain('Boat'); // when somebody asks
});
test('C6, PRP-054: options in their order with their numbers, the blank one too', async () => {
  const all = await items('Boat.Kind := Boat.Kind::│', ':');
  expect(all.map((i) => [i.label, from(i)])).toEqual([
    ['" "', '0'],
    ['Motor', '1'],
    ['Sailing Boat', '2'],
    ['End', '3'],
  ]);
  expect(await accept('Boat.Kind::│', '" "')).toBe('Boat.Kind::" "');
  expect(await accept('Boat.Kind::S│', 'Sailing Boat')).toBe('Boat.Kind::"Sailing Boat"');
  expect(await accept('Boat.Kind::│', 'End')).toBe('Boat.Kind::"End"');
  expect(names(await items('EVALUATE(TEXTENCODING::│'))).toContain('UTF8');
});
test('C6, F-CMP-2: objects by name; the last of thousands is found when enough is typed', async () => {
  expect((await items('PAGE.RUN(PAGE::│', ':')).map((i) => [i.label, from(i)])).toEqual([['Boat Card', 'Page 50010']]);
  expect(await accept('PAGE.RUN(PAGE::"Bo│', 'Boat Card')).toBe('PAGE.RUN(PAGE::"Boat Card"');
  const short = await list(unit('PAGE.RUN(DATABASE::│'), ':');
  expect(short!.isIncomplete).toBe(true);
  expect(short!.items.length).toBeLessThan(1000);
  expect(names(await items('PAGE.RUN(DATABASE::"thing 4999│'))).toEqual(['Thing 4999']);
  expect(names(await items('PAGE.RUN(DATABASE::Harb│'))).toContain('Harbour Master');
});
test('C7, RES-001: bare names, each with where it comes from; none of another function', async () => {
  const all = await items('│');
  const of = (name: string) => from(all.find((i) => i.label === name));
  expect(['Boat', 'Depth', 'Ghost', 'Name', 'Total', 'Launch', 'Other', 'MESSAGE', 'DATABASE', 'IF'].map(of)).toEqual([
    'parameter',
    'parameter',
    'local',
    'global',
    'global',
    'Yard',
    'Yard',
    'platform',
    '',
    undefined,
  ]);
  expect(names(all)).toContain('IF');
  for (const no of ['Elsewhere', 'Speed', 'Rec', 'xRec', 'No.', 'SETRANGE']) {
    expect(names(all), no).not.toContain(no);
  }
});
test('C7, OBJ-003: the record of a codeunit exists in OnRun only', async () => {
  const all = (await list(unit('', '│')))!.items;
  const of = (name: string) => from(all.find((i) => i.label === name));
  expect(['Speed', 'Rec', 'No.', 'Name', 'Total'].map(of)).toEqual(['local', 'platform', 'Boat', 'Boat', 'global']);
  expect(names(all)).not.toContain('xRec');
  expect(names(all).filter((n) => n === 'Name')).toHaveLength(1); // the field hides the global
});
test('C7, RES-011, DCL-020: a local function of another object is not offered, also where its record needs no name', async () => {
  for (const line of ['│', 'WITH Boat DO │', 'WITH Post DO │']) {
    const all = names(await items(line));
    expect(all, line).not.toContain('Hidden');
    expect(all, line).not.toContain('Secret');
    expect(all, line).toEqual(expect.arrayContaining(['DATABASE', 'SYSTEM']));
  }
  expect(names(await items('WITH Boat DO TEXTENC│')).map((n) => n.toUpperCase())).toContain('TEXTENCODING');
  const page = TABLES.slice(TABLES.indexOf('OBJECT Page')).replace(
    /\}\n$/,
    '  CODE\n  {\n    PROCEDURE Show@1();\n    BEGIN\n      │\n    END;\n\n    BEGIN\n    END.\n  }\n}\n',
  );
  const all = names((await list(page))!.items);
  expect(all).toContain('Repaint');
  expect(all).not.toContain('Hidden');
});
test('LEX-012: BREAK of a report needs no quotes, that of the debugger has them', async () => {
  const report = unit('')
    .replace('OBJECT Codeunit 50020', 'OBJECT Report 50020')
    .replace('        Total += 1\n', '        CurrReport.BR│\n');
  const one = (await list(report))!.items.find((i) => i.label === 'BREAK')!;
  expect((one.textEdit as { newText: string }).newText).toBe('BREAK');
  expect(await accept('DEBUGGER.BR│', 'BREAK')).toBe('DEBUGGER."BREAK"');
});
test('LEX-002: a quote in a comment behind the name is no end of a name', async () => {
  expect(await accept('Boat."N│" := \'\'; // 5" pipe', 'No.')).toBe('Boat."No." := \'\'; // 5" pipe');
  expect(await accept('Boat."N│" := \'\'; { 5" pipe }', 'No.')).toBe('Boat."No." := \'\'; { 5" pipe }');
});
test('C7, STM-030: inside WITH its members come first, and say so', async () => {
  const all = await items('WITH Boat DO IF │');
  expect(names(all)[0]).toBe('No.');
  expect(from(all[1])).toBe('Boat (WITH)');
  expect(from(all.find((i) => i.label === 'Depth'))).toBe('parameter');
});
test('RES-004: of a table that is not here only what every record has', async () => {
  const all = await items('Ghost.│');
  expect(new Set(all.map(from))).toEqual(new Set(['platform']));
  expect(await items('Ghost.SETRANGE(│')).toEqual([]);
  expect(await items('Ghost.Kind::│')).toEqual([]);
  expect(await items('Unheard.│')).toEqual([]);
});
test('RES-014: the elements of an array of records', async () => {
  expect(names(await items('Boats[1].│'))).toContain('No.');
});
test('behind a value only an operator or a word can stand', async () => {
  const all = names(await items('IF Depth │'));
  expect(all).toContain('THEN');
  expect(all).not.toContain('Boat');
});
test('nothing in texts, comments, numbers, behind a closed name, or where names are declared', async () => {
  for (const line of ["MESSAGE('Boat.│", '// Boat.│', '{ Boat.│ }', 'Total := 5│', 'Boat."No."│', 'Boat.Kind := 1.│']) {
    expect(await items(line), line).toEqual([]);
  }
  expect((await list(unit('').replace('Total@2', 'Tot│al@2')))?.items ?? []).toEqual([]);
});
test('what stands behind the cursor changes nothing', async () => {
  expect(names(await items("Boat.│\n        Boat.Name := 'x'; END; END; ) THEN"))).toEqual(
    names(await items('Boat.│')),
  );
});
test('the text beside the list is that of a hover', async () => {
  const [first] = await items('Boat.│');
  const full = await editor.sendRequest<CompletionItem>('completionItem/resolve', first);
  expect((full.documentation as { value: string }).value).toContain('Field 1 of table 50000 **Boat**');
});

/** Everything after `label` was accepted, with the lines that changed: `+` new, `-` gone. */
async function changed(marked: string, label: string) {
  const one = (await list(marked))?.items.find((i) => i.label === label);
  const edit = one?.textEdit;
  if (!edit || !('range' in edit)) {
    return [`no ${label}`];
  }
  const lines = text.split('\n');
  const offset = (p: { line: number; character: number }) =>
    lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
  let out = text;
  for (const e of [edit, ...(one.additionalTextEdits ?? [])].sort(
    (a, b) => offset(b.range.start) - offset(a.range.start),
  )) {
    out = out.slice(0, offset(e.range.start)) + e.newText + out.slice(offset(e.range.end));
  }
  const before = text.split('\n');
  const after = out.split('\n');
  return [
    ...before.filter((l) => !after.includes(l)).map((l) => `-${l}`),
    ...after.filter((l) => !before.includes(l)).map((l) => `+${l}`),
  ];
}
const declared = (row: string, by: string) => unit('').replace(row, by);
test('C8, F-CMP-6, TYP-012: an object by its name, written as its number', async () => {
  const at = declared('Ghost@1002 : Record 50099;', 'Ghost@1002 : Record harb│;');
  expect(await changed(at, 'Harbour Master')).toEqual([
    '-      Ghost@1002 : Record harb;',
    '+      Ghost@1002 : Record 50001;',
  ]);
  expect((await list(at))!.items.map((i) => i.label)).toEqual(['Harbour Master']);
  expect(
    (await list(declared('Ghost@1002 : Record 50099;', 'Ghost@1002 : Record 5000│;')))!.items.map((i) => i.label),
  ).toEqual(['Boat', 'Harbour Master']);
  expect(await changed(declared('Ghost@1002 : Record 50099;', 'Ghost@1002 : harb│'), 'Harbour Master')).toEqual([
    '-      Ghost@1002 : harb',
    '+      Ghost@1002 : Record 50001',
  ]);
  expect(
    (await list(declared('Ghost@1002 : Record 50099;', 'Ghost@1002 : Codeunit boat│')))!.items.map((i) => i.label),
  ).toEqual(['Boat-Post']);
});
test('F-CMP-6: types behind a colon, in every kind of declaration, and nowhere else', async () => {
  for (const [row, by] of [
    ['Total@2 : Decimal', 'Total@2 : │'],
    ['Depth@1001 : Integer', 'Depth@1001 : │'],
    [' : Boolean;', ' : │;'],
    ['Speed@1000 : Integer', 'Speed@1000 : │'],
    ['Boats@1003 : ARRAY [3] OF Record 50000', 'Boats@1003 : ARRAY [3] OF │'],
  ] as const) {
    const labels = (await list(declared(row, by)))?.items.map((i) => i.label);
    expect(labels, by).toContain('Decimal');
    expect(labels, by).toContain('Record');
  }
  expect(names(await items('Boat.Kind:│'))).not.toContain('Decimal');
  expect(names(await items('CASE Depth OF\n        1:│'))).not.toContain('Decimal');
});
test('C9, DCL-004, FMT-060: a new variable gets a free number at the end of its section, and nothing else changes', async () => {
  expect(await changed(unit('harb│'), 'HarbourMaster')).toEqual([
    '-        harb',
    '+      HarbourMaster@1004 : Record 50001;',
    '+        HarbourMaster',
  ]);
  expect(await changed(unit('boatc│'), 'BoatCard')).toEqual([
    '-        boatc',
    '+      BoatCard@1004 : Page 50010;',
    '+        BoatCard',
  ]);
  expect(names(await items('Boat│'))).not.toContain('Boat2'); // a variable of this table is there already
});
test('Q-COR-3, LEX-005: an object whose name needs quotes gets no variable, and the list still comes', async () => {
  const all = await items('regio│');
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((i) => i.labelDetails?.description === 'new variable')).toEqual([]);
});
test('F-CMP-6: the whole word behind a colon is replaced, not only what stands before the cursor', async () => {
  const row = 'Ghost@1002 : Record 50099;';
  const gone = '-      ';
  for (const [by, label, now] of [
    ['Record │23;', 'Boat', 'Record 50000;'],
    ['Record 5│23;', 'Boat', 'Record 50000;'],
    ['Record Harb│our;', 'Harbour Master', 'Record 50001;'],
    ['Record "Harb│our Master";', 'Harbour Master', 'Record 50001;'],
    ['Int│eger;', 'Integer', 'Integer;'],
    ['Record │ SECURITYFILTERING(Filtered);', 'Boat', 'Record 50000 SECURITYFILTERING(Filtered);'],
  ] as const) {
    const all = await changed(declared(row, `Ghost@1002 : ${by}`), label);
    expect(
      all.filter((l) => !l.startsWith(gone)),
      by,
    ).toEqual(by === 'Int│eger;' ? [] : [`+      Ghost@1002 : ${now}`]);
  }
});
test('F-CMP-6: no types in comments and in the documentation', async () => {
  for (const by of ['// see (x: harb│', '{ Old: harb│ }', '{ first\n      Old: harb│\n      }']) {
    expect((await list(declared('Ghost@1002 : Record 50099;', by)))?.items ?? [], by).toEqual([]);
  }
  expect(
    (await list(unit('').replace('    BEGIN\n    END.\n', '    BEGIN\n    {\n      Fix: harb│\n    }\n    END.\n')))
      ?.items ?? [],
  ).toEqual([]);
});
test('C9: in a trigger, and where there is no section yet', async () => {
  expect(await changed(unit('', 'harb│'), 'HarbourMaster')).toEqual([
    '-            harb',
    '+            HarbourMaster@1001 : Record 50001;',
    '+            HarbourMaster',
  ]);
  const other = unit('').replace(
    '(Elsewhere@1000 : Integer);\n    BEGIN\n',
    '(Elsewhere@1000 : Integer);\n    BEGIN\n      harb│\n',
  );
  expect(await changed(other, 'HarbourMaster')).toEqual([
    '-      harb',
    '+      HarbourMaster@1001 : Record 50001;',
    '+      HarbourMaster',
  ]);
  const bare = unit('').replace(/OnRun=VAR[\s\S]*?BEGIN\n/, 'OnRun=BEGIN\n            harb│\n');
  expect(await changed(bare, 'HarbourMaster')).toEqual([
    '-    OnRun=BEGIN',
    '-            harb',
    '+    OnRun=VAR',
    '+            HarbourMaster@1000 : Record 50001;',
    '+          BEGIN',
    '+            HarbourMaster',
  ]);
});
test('F-CMP-7: statements only where one can begin', async () => {
  const snippets = async (line: string) =>
    (await items(line)).filter((i) => i.insertTextFormat === 2).map((i) => i.label);
  expect(await snippets('│')).toContain('CASE … OF');
  expect(await snippets('IF TRUE THEN │')).toContain('CASE … OF');
  expect(await snippets('Total := │')).toEqual([]);
  expect(await snippets('Boat.│')).toEqual([]);
});
test('F-CMP-7, STM-002: a block before ELSE ends without a semicolon', async () => {
  const end = async (line: string) =>
    ((await items(line)).find((i) => i.label === 'BEGIN … END')!.textEdit as { newText: string }).newText;
  expect(await end('IF TRUE THEN │')).toBe('BEGIN\n\t$0\nEND;');
  expect(await end('IF TRUE THEN │\n        // or\n        ELSE EXIT;')).toBe('BEGIN\n\t$0\nEND');
});
test('F-CMP-7: no function between the variables of an object, but behind them', async () => {
  const labels = async (after: string) =>
    ((await list(unit('; END;').replace(after, `${after}\n    pro│\n`)))?.items ?? []).map((i) => i.label);
  for (const row of ['      Total@2 : Decimal;', "Text002@4 : TextConst 'ENU=Done.';"]) {
    expect(await labels(row), row).not.toContain('PROCEDURE');
  }
  expect(await labels('Post@5 : Codeunit 50002;')).toContain('PROCEDURE');
});
test('F-CMP-7, DCL-041, DCL-042: a subscriber has the parameters of its publisher, and a free number', async () => {
  const between = unit('; END;').replace('    LOCAL PROCEDURE Other@2', '    even│\n\n    LOCAL PROCEDURE Other@2');
  const all = (await list(between))!.items;
  const one = all.find((i) => i.label === '[EventSubscriber] OnAfterPost')!;
  expect(from(one)).toBe('Codeunit 50002 Boat-Post');
  expect((one.textEdit as { newText: string }).newText).toBe(
    '[EventSubscriber(Codeunit,50002,OnAfterPost)]\nLOCAL PROCEDURE ${1:OnAfterPost}@3(VAR Sender@1000 : Codeunit 50002;VAR Boat@1001 : Record 50000;"To Date"@1002 : Date);\nBEGIN\n\t$0\nEND;\n',
  );
  expect(names(all)).toContain('[EventSubscriber] OnAfterInsertEvent');
  expect(all.map((i) => i.filterText)).not.toContain('PROCEDURE');
  for (const typed of ['[Conf│', '[Conf│]']) {
    // the editor closes the bracket by itself
    const handler = (await list(between.replace('even│', typed)))!.items.find((i) => i.label === '[ConfirmHandler]')!;
    const { range } = handler.textEdit as { range: { start: { character: number }; end: { character: number } } };
    expect(range.end.character - range.start.character).toBe(typed.length - 1);
  }
});

/** The signature with the parameter that is being written in ‹›. */
async function help(line: string) {
  const at = unit(line).indexOf('│');
  const before = unit(line).slice(0, at).split('\n');
  text = unit(line).replace('│', '');
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { ...textDocument, version: ++version },
    contentChanges: [{ text }],
  });
  const h = await editor.sendRequest<SignatureHelp | null>('textDocument/signatureHelp', {
    textDocument,
    position: { line: before.length - 1, character: before.at(-1)!.length },
  });
  if (!h) {
    return null;
  }
  const { label, parameters } = h.signatures[0];
  const one = parameters?.[h.activeParameter!]?.label as [number, number] | undefined;
  return one ? `${label.slice(0, one[0])}‹${label.slice(...one)}›${label.slice(one[1])}` : label;
}
test('C10, F-SIG-1: the parameters of a function of another object, in an empty call too', async () => {
  expect(await help('Post.Sample(│);')).toBe(
    'Sample(‹SampleText : Text›; VAR Lines : Integer; Codepage : Integer) : Boolean',
  );
  expect(await help("Post.Sample('a,b',│")).toBe(
    'Sample(SampleText : Text; ‹VAR Lines : Integer›; Codepage : Integer) : Boolean',
  );
  expect(await help("Post.Sample('a',Total,FORMAT((1 + 2),0),│")).toBe(
    'Sample(SampleText : Text; VAR Lines : Integer; Codepage : Integer) : Boolean',
  ); // one too many
  expect(await help('IF Launch(Boats[1,2],│) THEN')).toBe(
    'Launch(VAR Boat : Record 50000; ‹Depth : Integer›) : Boolean',
  );
});
test('F-SIG-1: the innermost call counts; outside of calls there is nothing', async () => {
  expect(await help('Post.Sample(COPYSTR(Name,│')).toMatch(/^COPYSTR\(.*‹Position/);
  expect(await help('Post.Sample(COPYSTR(Name,1),│')).toContain('‹VAR Lines');
  for (const line of [
    'Post.Sample(1);│',
    'Post.Sample(1│;\n        Total := 1; │'.replace('│', ''),
    'Total := (1 + │',
    '// Post.Sample(│',
    'Ghost.Sail(│',
  ]) {
    expect(await help(line), line).toBeNull();
  }
});
test('C10: values that may be repeated', async () => {
  expect(await help('IF Boat.GET(Name,│) THEN')).toMatch(/^GET\(.*‹.*…\]?›\)/);
});
test('C10, F-SIG-2, DCL-012, DCL-016: one parameter for each placeholder, named by the note', async () => {
  expect(await help('Name := STRSUBSTNO(Text001,│')).toMatch(/‹%1 = customer name›; %2 = the date\)/);
  expect(await help('MESSAGE(Text001,Name,│')).toContain('‹%2 = the date›');
  expect(await help("ERROR('%1 of %2',│")).toContain('‹%1›; %2)');
  expect(await help('ERROR(Text002,│')).not.toMatch(/Value|%1|‹/); // the text takes no value
  const many = Array.from({ length: 12 }, (_, i) => `%${i + 1}`).join('|');
  expect(await help(`Name := STRSUBSTNO('${many}',${'1,'.repeat(10)}│`)).toContain('%10; ‹%11›; %12)');
  expect(await help("MESSAGE('a%20b',│")).toContain('‹%1›; %2)');
  expect(await help('IF CONFIRM(Text001,TRUE,│')).toMatch(/Default : Boolean\]; ‹%1 = customer name›/);
});

// ---- properties (F-CMP-5, F-CMP-7, F-HOV-6)

const table = (entry: string, properties = '') => `OBJECT Table 50020 Crane
{
  PROPERTIES
  {
    ${properties}
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;Boat No.            ;Code10         }
    { 3   ;   ;Load                ;${entry} }
  }
  KEYS
  {
    {    ;No.                                     ;Clustered=Yes }
  }
}
`;
const page = (line: string, control = '') => `OBJECT Page 50021 Crane List
{
  PROPERTIES
  {
    SourceTable=Table50000;
    ${line}
  }
  CONTROLS
  {
    { 1   ;0   ;Container ;
                ContainerType=ContentArea }
    { 2   ;1   ;Field     ;
                SourceExpr=Name${control} }
  }
}
`;
const at = async (marked: string, trigger?: string) => names((await list(marked, trigger))?.items ?? []);
test('F-CMP-5, FMT-041: properties of this kind of field that it does not have yet', async () => {
  const all = await at(table('Decimal       ;MinValue=0;Dec│'));
  expect(all).toEqual(expect.arrayContaining(['DecimalPlaces', 'CaptionML', 'CalcFormula']));
  for (const no of ['MinValue', 'OptionString', 'SourceTable', 'Caption']) {
    expect(all, no).not.toContain(no);
  }
  expect(await at(table('Option        ;│'))).toContain('OptionString');
  expect(await at(table('Dec│'))).not.toContain('DecimalPlaces');
  expect(await at(table('Decimal', 'Look│'))).toContain('LookupPageID');
  expect(await changed(table('Decimal       ;Dec│'), 'DecimalPlaces')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;Dec }',
    '+    { 3   ;   ;Load                ;Decimal       ;DecimalPlaces= }',
  ]);
  expect(await changed(table('Decimal       ;Dec│=2:5'), 'DecimalPlaces')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;Dec=2:5 }',
    '+    { 3   ;   ;Load                ;Decimal       ;DecimalPlaces=2:5 }',
  ]);
  expect(await at(page('', ';\n                Vis│'))).toContain('Visible');
});
test('F-CMP-7, FMT-030: a trigger with its END under its BEGIN', async () => {
  const one = (await list(table('Decimal', 'OnIns│')))!.items.find((i) => i.label === 'OnInsert')!;
  expect((one.textEdit as { newText: string }).newText).toBe('OnInsert=BEGIN\n               $0\n             END;\n');
  expect(one.insertTextMode).toBe(1);
  expect(await at(table('Decimal       ;On│'))).toContain('OnValidate');
});
test('F-CMP-5: values that a property allows', async () => {
  expect(await at(table('Decimal       ;NotBlank=│', ''), '=')).toEqual(['Yes', 'No']);
  expect(await at(table('Decimal       ;FieldClass=│'))).toEqual(
    expect.arrayContaining(['Normal', 'FlowField', 'FlowFilter']),
  );
  expect(await changed(table('Decimal       ;NotBlank=N│o'), 'Yes')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;NotBlank=No }',
    '+    { 3   ;   ;Load                ;Decimal       ;NotBlank=Yes }',
  ]);
  expect(await items('Total :=│', '=')).toEqual([]);
});
test('F-CMP-5, PRP-001: objects in the spelling of their property', async () => {
  expect(await changed(table('Decimal', 'LookupPageID=Boat│;'), 'Boat Card')).toEqual([
    '-    LookupPageID=Boat;',
    '+    LookupPageID=Page50010;',
  ]);
  expect(await changed(page('Permissions=TableData 18=r,Harb│'), 'Harbour Master')).toEqual([
    '-    Permissions=TableData 18=r,Harb',
    '+    Permissions=TableData 18=r,TableData 50001=',
  ]);
  const run = unit('').replace('TableNo=50000', 'TableNo=Harb│');
  expect(await changed(run, 'Harbour Master')).toEqual(['-    TableNo=Harb;', '+    TableNo=50001;']);
});
test('F-CMP-5, PRP-013, PRP-020: names in formulas and views come from the table that they belong to', async () => {
  const field = (value: string) => table(`Decimal       ;${value}`);
  expect(await at(field('CalcFormula=│'))).toEqual(expect.arrayContaining(['Sum', 'Lookup', 'Exist']));
  expect(await at(field('CalcFormula=Lookup(Harb│'))).toContain('Harbour Master');
  expect(await changed(field('TableRelation=Harb│'), 'Harbour Master')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;TableRelation=Harb }',
    '+    { 3   ;   ;Load                ;Decimal       ;TableRelation="Harbour Master" }',
  ]);
  expect(await at(field('CalcFormula=Lookup(Boat.│'), '.')).toEqual(['No.', 'Name', 'Kind', 'To', 'Old Name']);
  expect(await at(field('CalcFormula=Lookup(Boat.Name WHERE (N│'))).toContain('No.');
  const own = await at(field('CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(│'));
  expect(own).toEqual(['No.', 'Boat No.', 'Load']);
  expect(await at(field('CalcFormula=Lookup(Boat.Name WHERE (Kind=CONST(│'))).toEqual(
    expect.arrayContaining(['Motor', 'Sailing Boat']),
  );
  expect(await at(page('SourceTableView=SORTING(│)'), '(')).toEqual(['No.', 'Name', 'Kind', 'To', 'Old Name']);
  expect(await at(page('SourceTableView=SORTING(No.) WHERE(Kind=FILTER(Motor|│'))).toContain('Sailing Boat');
  expect(await at(field('TableRelation=Unheard.│'))).toEqual([]);
  expect(await at(field('TableRelation=IF (│'), '(')).toEqual(['No.', 'Boat No.', 'Load']);
  expect(await at(field('TableRelation=IF (Load=CONST(1)) Harb│'))).toContain('Harbour Master');
});
test('F-CMP-5, F-HOV-6: a name that means something else here', async () => {
  const port = (line: string) => `OBJECT XMLport 50022 Crates\n{\n  PROPERTIES\n  {\n    ${line}\n  }\n}\n`;
  expect(await at(port('Format=│'))).toEqual(['Xml', 'Variable Text', 'Fixed Text']);
  expect(await at(port('Name│'))).not.toContain('NamespacePrefix');
  expect(
    await at(
      page(
        'ActionList=ACTIONS\n    {\n      { 3   ;0   ;ActionContainer;\n                      ActionContainerType=│ }\n    }',
      ),
    ),
  ).toContain('RelatedInformation');
});
test('F-CMP-5, PRP-002: the whole old name is replaced, and nothing else', async () => {
  const inField = async (value: string, label: string) =>
    (await changed(table(`Decimal       ;${value}`), label)).at(-1)!.replace(/^.*;Decimal {7};| }$/g, '');
  expect(await inField('CalcFormula=Lookup(Boat.│Old Name WHERE (No.=FIELD(No.)))', 'No.')).toBe(
    'CalcFormula=Lookup(Boat.No. WHERE (No.=FIELD(No.)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Ol│d Name WHERE (No.=FIELD(No.)))', 'Name')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(No.)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(│Boat No.)))', 'No.')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(No.)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=CONST(Sail│ing Boat)))', 'Motor')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=CONST(Motor)))',
  );
  expect(await inField('TableRelation=│"Harbour Master".Code', 'Boat')).toBe('TableRelation=Boat.Code');
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor|Sa│il|End)))', 'Sailing Boat')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor|Sailing Boat|End)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor..Sail│ing Boat|End)))', 'End')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor..End|End)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(<>│)))', 'End')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(<>End)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WH│)', 'WHERE')).toBe('CalcFormula=Lookup(Boat.Name WHERE ($0))');
  expect(await inField('TableRelation=Boat WH│', 'WHERE')).toBe('TableRelation=Boat WHERE ($0)');
  expect(await inField('TableRelation=IF (Load=CONST(1)) Boat EL│', 'ELSE')).toBe(
    'TableRelation=IF (Load=CONST(1)) Boat ELSE',
  );
  expect(await changed(page('SourceTableView=SORTING(No│.) ORDER(Ascending);'), 'Name')).toEqual([
    '-    SourceTableView=SORTING(No.) ORDER(Ascending);',
    '+    SourceTableView=SORTING(Name) ORDER(Ascending);',
  ]);
  expect(await changed(page('SourceTableView=SORTING(No.) WH│'), 'WHERE')).toEqual([
    '-    SourceTableView=SORTING(No.) WH',
    '+    SourceTableView=SORTING(No.) WHERE($0)',
  ]);
  expect(await at(page('SourceTableView=SORTING(No.) │'))).toEqual(['ORDER', 'WHERE']);
  expect(await at(page('SourceTableView=SORTING(No.) ORDER(│)'), '(')).toEqual(['Ascending', 'Descending']);
  expect(await at(table('Decimal       ;TableRelation=IF (Load=CONST(1)) Boat\n                    │'))).toEqual(
    expect.arrayContaining(['WHERE', 'ELSE']),
  );
  expect(await at(table('Decimal       ;NotBlank=Yes\n                    │'))).toEqual([]);
});
test('F-CMP-5: on an empty line behind a finished property the next one is offered', async () => {
  for (const before of [
    'Editable=No;',
    'SourceTableView=SORTING(No.);',
    'OnOpenPage=BEGIN\n               END;\n',
    'DataCaptionFields=No.;',
  ]) {
    const all = await at(page(`${before}\n    │`));
    expect(all, before).toEqual(expect.arrayContaining(['CaptionML', 'PageType']));
    expect(all, before).not.toContain('WHERE');
    expect(all, before).not.toContain(before.split('=')[0]);
  }
  expect(await at(table('Decimal       ;MinValue=0; │'))).toContain('DecimalPlaces');
  expect(await at(table('Decimal       ;MinValue=0;│'))).toContain('DecimalPlaces');
});
test('F-CMP-5, PRP-010: right of = only words, and the parentheses around it stay', async () => {
  const field = (value: string) => table(`Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (${value}))`);
  expect(await at(field('No.=│'), '=')).toEqual(['FIELD', 'CONST', 'FILTER']);
  expect(await changed(field('No.=│'), 'FIELD')).toEqual([
    expect.anything(),
    '+    { 3   ;   ;Load                ;Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD($0))) }',
  ]);
  expect(await changed(field('No.=FIELD(│)'), 'Load')).toEqual([
    expect.anything(),
    '+    { 3   ;   ;Load                ;Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(Load))) }',
  ]);
});
test('F-CMP-5, PRP-055: behind >= in a filter stand members, and a group keeps its parentheses', async () => {
  const filter = (value: string) => page(`SourceTableView=WHERE(Kind=FILTER(${value}))`);
  const written = async (value: string, label: string) => (await changed(filter(value), label)).at(-1);
  for (const value of ['>=│', '<>Motor|<=│']) {
    const all = await at(filter(value));
    expect(all, value).toContain('Motor');
    expect(all, value).not.toContain('FIELD');
  }
  expect(await written('(Motor|Sail│ing Boat)', 'End')).toBe('+    SourceTableView=WHERE(Kind=FILTER((Motor|End)))');
  const old = (value: string) =>
    table(
      `Option        ;OptionString=Barge (Old),Motor,Sailing Boat }\n    { 4   ;   ;Fee                 ;Decimal       ;CalcFormula=Lookup("Crane".Load WHERE (Load=FILTER(${value})))`,
    );
  expect((await changed(old('(Motor|Sail│ing Boat)'), 'Barge (Old)')).at(-1)).toContain('FILTER((Motor|Barge (Old))))');
  expect((await changed(old('Motor|(Sail│ing Boat)'), 'Motor')).at(-1)).toContain('FILTER(Motor|(Motor))');
});
test.each([
  // A list in brackets and names that end in one (PRP-007), with and without a semicolon.
  ['DataCaptionFields=[Si│ze [m],No.];', 'Fee', 'DataCaptionFields=[Fee,No.];'],
  ['DataCaptionFields=[No.,Si│ze [m]]', 'Fee', 'DataCaptionFields=[No.,Fee]'],
  ['DataCaptionFields=[ Si│ze [m]]', 'Fee', 'DataCaptionFields=[ Fee]'],
  ['SourceTableView=[SORTING(Si│ze [m])];', 'Fee', 'SourceTableView=[SORTING(Fee)];'],
  ['SourceTableView=[SORTING(Si│ze [m])]', 'Fee', 'SourceTableView=[SORTING(Fee)]'],
  ['SourceTableView=[WHERE(Si│ze [m]=CONST(1))];', 'Fee', 'SourceTableView=[WHERE(Fee=CONST(1))];'],
  // A name with the word of a condition in it opens none (PRP-002).
  ['SourceTableView=SORTING(Tide Filter (N│et));', 'Fee', 'SourceTableView=SORTING(Fee);'],
  ['SourceTableView=WHERE(Tide Filter (N│et)=CONST(1));', 'Fee', 'SourceTableView=WHERE(Fee=CONST(1));'],
  ['DataCaptionFields=Tide Filter (N│et);', 'Fee', 'DataCaptionFields=Fee;'],
  ['DataCaptionFields=Tide Const (N│et);', 'Fee', 'DataCaptionFields=Fee;'],
  // Members of an option with signs in them (PRP-006, PRP-055).
  [
    'SourceTableView=WHERE(Kind=FILTER(Barge (Old)|=│));',
    'Plain',
    'SourceTableView=WHERE(Kind=FILTER(Barge (Old)|=Plain));',
  ],
  ['SourceTableView=WHERE(Kind=FILTER((Plain)|=│));', 'Plain', 'SourceTableView=WHERE(Kind=FILTER((Plain)|=Plain));'],
  [
    'SourceTableView=WHERE(Kind=FILTER(<>Pla│in&<>Barge (Old)));',
    'Mix & Match',
    'SourceTableView=WHERE(Kind=FILTER(<>Mix & Match&<>Barge (Old)));',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(Pla│in&Barge (Old)));',
    'Mix & Match',
    'SourceTableView=WHERE(Kind=FILTER(Mix & Match&Barge (Old)));',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(Plain|Mix & M│atch));',
    'Barge (Old)',
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (Old)));',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (O│)));',
    'Barge (Old)',
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (Old)));',
  ],
  ['SourceTableView=WHERE(Kind=CONST(Barge (E│xte));', 'Plain', 'SourceTableView=WHERE(Kind=CONST(Plain));'],
  [
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (E│xte));',
    'Plain',
    'SourceTableView=WHERE(Kind=FILTER(Plain|Plain));',
  ],
  [
    'SourceTableView=[WHERE(Kind=FILTER(Plain|Barge (O│ld)))]',
    'Plain',
    'SourceTableView=[WHERE(Kind=FILTER(Plain|Plain))]',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(│Plain..Barge (Old)));',
    'Mix & Match',
    'SourceTableView=WHERE(Kind=FILTER(Mix & Match..Barge (Old)));',
  ],
])('F-CMP-5: %s and %s', async (value, label, wanted) => {
  const harbour = `OBJECT Table 50024 Hulls\n{\n  FIELDS\n  {\n    { 1   ;   ;No.                 ;Code10         }\n    { 2   ;   ;Size [m]            ;Decimal        }\n    { 3   ;   ;Fee                 ;Decimal        }\n    { 4   ;   ;Kind                ;Option        ;OptionString=Plain,Mix & Match,Barge (Old),Barge (Exte }\n    { 5   ;   ;Tide Filter (Net)   ;Decimal        }\n    { 6   ;   ;Tide Const (Net)    ;Decimal        }\n  }\n}\n`;
  const marked = page('').replace('Table50000;\n    ', `Table50024;\n    ${value}`);
  const result = await changed(marked + harbour, label);
  expect(result.at(-1)).toBe(`+    ${wanted}`);
});
test('F-CMP-5, PRP-010: in a filter on a field without members nothing replaces the filter', async () => {
  const open = [
    ...['FILTER(│', 'FILTER(>│', 'FILTER(>=│', 'FILTER(>=1│', 'CONST(│'].flatMap((f) => [
      page(`SourceTableView=WHERE(No.=${f}));`),
      table(`Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (No.=${f})))`),
    ]),
  ];
  for (const marked of open) {
    expect(await at(marked), marked).toEqual([]);
  }
});
test('F-CMP-5, FMT-031: a name in a list in brackets is replaced as a whole', async () => {
  expect((await changed(page('DataCaptionFields=[Ol│d Name];'), 'Name')).at(-1)).toBe('+    DataCaptionFields=[Name];');
  expect((await changed(page('DataCaptionFields=[No.,Ol│d Name];'), 'Name')).at(-1)).toBe(
    '+    DataCaptionFields=[No.,Name];',
  );
  // The last property may stand without a semicolon.
  expect((await changed(page('DataCaptionFields=[Ol│d Name]'), 'Name')).at(-1)).toBe('+    DataCaptionFields=[Name]');
  expect((await changed(page('DataCaptionFields=[No.,Ol│d Name]'), 'Name')).at(-1)).toBe(
    '+    DataCaptionFields=[No.,Name]',
  );
});
test('Q-COR-5: asking in an empty expression leaves the document as it was', async () => {
  const marked = page('', ';\n                Visible=│;\n                Enabled=Name');
  const about = async () => {
    const lines = text.split('\n');
    const line = lines.findIndex((l) => l.includes('Enabled=Name'));
    return editor.sendRequest('textDocument/hover', {
      textDocument,
      position: { line, character: lines[line].indexOf('Name') },
    });
  };
  await list(marked);
  const first = await about();
  for (let i = 0; i < 3; i++) {
    await editor.sendRequest('textDocument/completion', {
      textDocument,
      position: {
        line: marked.slice(0, marked.indexOf('│')).split('\n').length - 1,
        character: marked.slice(0, marked.indexOf('│')).split('\n').at(-1)!.length,
      },
    });
  }
  expect(first).toMatchObject({ contents: { value: expect.stringContaining('Field 2 of table 50000') } });
  expect(await about()).toEqual(first);
  expect((first as { range: { start: { character: number } } }).range.start.character).toBe(24);
});
test('F-CMP-5: no range goes over the end of a line', async () => {
  const all = (await list(table('Decimal       ;TableRelation=IF (Load=CONST(1)) Boat\n                    │')))!.items;
  for (const i of all) {
    const { range } = i.textEdit as { range: { start: { line: number }; end: { line: number } } };
    expect(range.start.line).toBe(range.end.line);
  }
  expect(names(all)).toEqual(['WHERE', 'ELSE']);
});
test('F-CMP-5, FMT-031, PRP-021: names in brackets, members with parentheses, and the column of its own filter', async () => {
  const port = (value: string) =>
    `OBJECT XMLport 50022 Crates\n{\n  ELEMENTS\n  {\n    { [{1}];  ;Root                ;Element ;Text     }\n\n    { [{2}];1 ;Boat                ;Element ;Table   ;\n                                                  VariableName=[Hull];\n                                                  SourceTable=Table50000 }\n\n    { [{3}];2 ;No                  ;Element ;Field   ;\n                                                  SourceField=${value} }\n  }\n}\n`;
  expect(await at(port('│'))).toContain('Hull');
  expect(await at(port('Hull::│'))).toContain('Old Name');
  const old = (value: string) =>
    table(
      `Option        ;OptionString=Barge (Old),Motor }\n    { 4   ;   ;Fee                 ;Decimal       ;CalcFormula=Lookup("Crane".Load WHERE (Load=FILTER(${value})))`,
    );
  expect((await changed(old('Barge (O│ld)|Motor'), 'Barge (Old)')).length).toBeLessThan(2); // nothing changes
  expect((await changed(old('│Barge (Old)|Motor'), 'Motor')).at(-1)).toContain('FILTER(Motor|Motor)');
  const query = `OBJECT Query 50023 Loads\n{\n  ELEMENTS\n  {\n    { 1   ;0   ;DataItem;                   ;\n               DataItemTable=Table50000 }\n\n    { 2   ;1   ;Column  ;Title              ;\n               ColumnFilter=│;\n               DataSource=Name }\n  }\n}\n`;
  expect(await at(query)).toContain('Title');
});
test('F-CMP-5, PRP-001: an empty expression takes what code takes; only conditions say TRUE and FALSE', async () => {
  const source = page('').replace('SourceExpr=Name', 'SourceExpr=│');
  const all = await at(source, '=');
  expect(all).toEqual(expect.arrayContaining(['No.', 'Name', 'Rec']));
  expect(all.slice(0, 2)).not.toContain('TRUE');
  const visible = await at(page('', ';\n                Visible=│'), '=');
  expect(visible.slice(0, 2)).toEqual(['TRUE', 'FALSE']);
  expect(visible.filter((n) => n === 'TRUE')).toHaveLength(1);
  expect(visible).toContain('Name');
});
test('F-CMP-5: no properties outside the braces of their section', async () => {
  for (const marked of [
    page('').replace('PROPERTIES', 'PROP│ERTIES'),
    page('').replace('\n  CONTROLS', '│\n  CONTROLS'),
  ]) {
    expect(await at(marked)).toEqual([]);
  }
});
test('Q-COR-3: a long line of slashes behind the cursor', async () => {
  const started = performance.now();
  await items(`│\n        ${'/'.repeat(120)}`);
  await list(unit('').replace('    LOCAL PROCEDURE Other', `    │\n    ${'/'.repeat(120)}\n    LOCAL PROCEDURE Other`));
  expect(performance.now() - started).toBeLessThan(5000);
});
test('F-CMP-5: nothing in captions and in comments', async () => {
  expect(await at(page('CaptionML=ENU=Vis│'))).toEqual([]);
});
test('F-HOV-6: what a property, a trigger and an attribute are for', async () => {
  const about = async (marked: string) => {
    await list(marked);
    const before = marked.slice(0, marked.indexOf('│')).split('\n');
    return (
      (await editor.sendRequest('textDocument/hover', {
        textDocument,
        position: { line: before.length - 1, character: before[before.length - 1].length },
      })) as { contents: { value: string } } | null
    )?.contents.value;
  };
  expect(await about(table('Decimal       ;Field│Class=FlowField'))).toMatch(
    /FieldClass[\s\S]*Values: `Normal` · `FlowField` · `FlowFilter`[\s\S]*learn\.microsoft/,
  );
  expect(await about(table('Decimal', '│OnInsert=BEGIN\n             END;\n'))).toContain('Trigger');
  expect(
    await about(unit('').replace('    LOCAL PROCEDURE Other', '    [Try│Function]\n    LOCAL PROCEDURE Other')),
  ).toContain('Catches errors');
  expect(await about(table('Decimal       ;FieldClass=Flow│Field'))).toBeUndefined();
});
