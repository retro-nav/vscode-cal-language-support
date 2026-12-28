// Completion through the protocol (specs/003-writing.md: C5, C6, C7; F-CMP-1 to 4).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type CompletionItem, type CompletionList, type InitializeResult, StreamMessageReader, StreamMessageWriter, createConnection, createProtocolConnection } from 'vscode-languageserver/node';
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
const dir = mkdtempSync(join(tmpdir(), 'cal-')), textDocument = { uri: pathToFileURL(join(dir, 'unit.cal')).href };
const [up, down] = [new PassThrough(), new PassThrough()];
serve(createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)), resolve('packages/server/src/worker.ts'), resolve('packages/server/src/seeker.ts'));
const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
editor.listen();
let version = 1, triggers: string[] = [], text = '';
/** The list with the cursor at `│`. */
async function list(marked: string, triggerCharacter?: string): Promise<CompletionList | null> {
  const at = marked.indexOf('│'), before = marked.slice(0, at).split('\n');
  text = marked.replace('│', '');
  await editor.sendNotification('textDocument/didChange', { textDocument: { ...textDocument, version: ++version }, contentChanges: [{ text }] });
  if (triggerCharacter) expect(triggers).toContain(triggerCharacter);
  return editor.sendRequest<CompletionList | null>('textDocument/completion', { textDocument, position: { line: before.length - 1, character: before[before.length - 1].length }, context: triggerCharacter ? { triggerKind: 2, triggerCharacter } : { triggerKind: 1 } });
}
const items = async (line: string, trigger?: string) => (await list(unit(line), trigger))?.items ?? [];
const names = (all: CompletionItem[]) => all.map(i => i.label), from = (i: CompletionItem | undefined) => i?.labelDetails?.description;
/** The line after `label` was accepted. */
async function accept(line: string, label: string) {
  const one = (await items(line)).find(i => i.label === label), edit = one?.textEdit;
  if (!edit || !('range' in edit)) return `no ${label}`;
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
  const { capabilities } = await editor.sendRequest<InitializeResult>('initialize', { processId: null, rootUri: null, capabilities: {}, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'x' }] });
  triggers = capabilities.completionProvider!.triggerCharacters!;
  await editor.sendNotification('initialized', {});
  await editor.sendNotification('textDocument/didOpen', { textDocument: { ...textDocument, languageId: 'cal', version, text: unit('') } });
});
afterAll(() => { editor.dispose(); rmSync(dir, { recursive: true, force: true }); });

test('C5, RES-010: behind a record stand its fields, its functions and what the platform adds, in this order', async () => {
  const all = await items('Boat.│', '.');
  expect(names(all).slice(0, 6)).toEqual(['No.', 'Name', 'Kind', 'To', 'Old Name', 'Repaint']);
  expect(names(all)).toContain('SETRANGE');
  expect(names(all)).not.toContain('Hidden'); // local
  expect(names(all)).not.toContain('Depth');
  expect(from(all[0])).toBe('Boat');
  expect(from(all.find(i => i.label === 'SETRANGE'))).toBe('platform');
  expect(all[5].labelDetails?.detail).toBe('(Colour;Times)');
  expect(all[4].tags).toEqual([1]);
  expect(all.map(i => i.sortText)).toEqual(all.map(i => i.sortText).toSorted());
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
  expect(all.map(i => [i.label, from(i)])).toEqual([['" "', '0'], ['Motor', '1'], ['Sailing Boat', '2'], ['End', '3']]);
  expect(await accept('Boat.Kind::│', '" "')).toBe('Boat.Kind::" "');
  expect(await accept('Boat.Kind::S│', 'Sailing Boat')).toBe('Boat.Kind::"Sailing Boat"');
  expect(await accept('Boat.Kind::│', 'End')).toBe('Boat.Kind::"End"');
  expect(names(await items('EVALUATE(TEXTENCODING::│'))).toContain('UTF8');
});
test('C6, F-CMP-2: objects by name; the last of thousands is found when enough is typed', async () => {
  expect((await items('PAGE.RUN(PAGE::│', ':')).map(i => [i.label, from(i)])).toEqual([['Boat Card', 'Page 50010']]);
  expect(await accept('PAGE.RUN(PAGE::"Bo│', 'Boat Card')).toBe('PAGE.RUN(PAGE::"Boat Card"');
  const short = await list(unit('PAGE.RUN(DATABASE::│'), ':');
  expect(short!.isIncomplete).toBe(true);
  expect(short!.items.length).toBeLessThan(1000);
  expect(names(await items('PAGE.RUN(DATABASE::"thing 4999│'))).toEqual(['Thing 4999']);
  expect(names(await items('PAGE.RUN(DATABASE::Harb│'))).toContain('Harbour Master');
});
test('C7, RES-001: bare names, each with where it comes from; none of another function', async () => {
  const all = await items('│'), of = (name: string) => from(all.find(i => i.label === name));
  expect(['Boat', 'Depth', 'Ghost', 'Name', 'Total', 'Launch', 'Other', 'MESSAGE', 'DATABASE', 'IF'].map(of)).toEqual(['parameter', 'parameter', 'local', 'global', 'global', 'Yard', 'Yard', 'platform', '', undefined]);
  expect(names(all)).toContain('IF');
  for (const no of ['Elsewhere', 'Speed', 'Rec', 'xRec', 'No.', 'SETRANGE']) expect(names(all), no).not.toContain(no);
});
test('C7, OBJ-003: the record of a codeunit exists in OnRun only', async () => {
  const all = (await list(unit('', '│')))!.items, of = (name: string) => from(all.find(i => i.label === name));
  expect(['Speed', 'Rec', 'No.', 'Name', 'Total'].map(of)).toEqual(['local', 'platform', 'Boat', 'Boat', 'global']);
  expect(names(all)).not.toContain('xRec');
  expect(names(all).filter(n => n === 'Name')).toHaveLength(1); // the field hides the global
});
test('C7, STM-030: inside WITH its members come first, and say so', async () => {
  const all = await items('WITH Boat DO IF │');
  expect(names(all)[0]).toBe('No.');
  expect(from(all[1])).toBe('Boat (WITH)');
  expect(from(all.find(i => i.label === 'Depth'))).toBe('parameter');
});
test('RES-004: of a table that is not here only what every record has', async () => {
  const all = await items('Ghost.│');
  expect(new Set(all.map(from))).toEqual(new Set(['platform']));
  expect(await items('Ghost.SETRANGE(│')).toEqual([]);
  expect(await items('Ghost.Kind::│')).toEqual([]);
  expect(await items('Unheard.│')).toEqual([]);
});
test('RES-014: the elements of an array of records', async () => { expect(names(await items('Boats[1].│'))).toContain('No.'); });
test('behind a value only an operator or a word can stand', async () => {
  const all = names(await items('IF Depth │'));
  expect(all).toContain('THEN');
  expect(all).not.toContain('Boat');
});
test('nothing in texts, comments, numbers, behind a closed name, or where names are declared', async () => {
  for (const line of ["MESSAGE('Boat.│", '// Boat.│', '{ Boat.│ }', 'Total := 5│', 'Boat."No."│', 'Boat.Kind := 1.│']) expect(await items(line), line).toEqual([]);
  expect((await list(unit('').replace('Total@2', 'Tot│al@2')))?.items ?? []).toEqual([]);
});
test('what stands behind the cursor changes nothing', async () => {
  expect(names(await items("Boat.│\n        Boat.Name := 'x'; END; END; ) THEN"))).toEqual(names(await items('Boat.│')));
});
test('the text beside the list is that of a hover', async () => {
  const [first] = await items('Boat.│'), full = await editor.sendRequest<CompletionItem>('completionItem/resolve', first);
  expect((full.documentation as { value: string }).value).toContain('Field 1 of table 50000 **Boat**');
});
