// References, implementations and lenses (specs/003-writing.md, C1 to C4, C12; RES-020, RES-023, RES-024, DCL-046).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  StreamMessageReader,
  StreamMessageWriter,
  createConnection,
  createProtocolConnection,
} from 'vscode-languageserver/node';
import { CalDocument, Meanings, identity } from '@cal/core';
import { LARGE } from '../src/disk.ts';
import { Index } from '../src/index.ts';
import { serve } from '../src/main.ts';
import { usesInFiles } from '../src/uses.ts';

const body = (code = '') => `  CODE\n  {\n${code}    BEGIN\n    END.\n  }\n}\n`;
/** `«` stands before every use of the field `Name` of table Boat; `»` before its declaration. Nothing else in these files may be found. */
const FILES: Record<string, string> = {
  'boat.txt': `OBJECT Table 50000 Boat
{
  PROPERTIES
  {
    DataCaptionFields=No.,«Name;
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;»Name                ;Text30        ;OnValidate=BEGIN
                                                                «Name := UPPERCASE(«Name);
                                                              END;
                                                               }
    { 3   ;   ;Twin                ;Code10        ;TableRelation=Boat.No. WHERE («Name=FIELD(«Name)) }
  }
  KEYS
  {
    {    ;No.                                     ;Clustered=Yes }
    {    ;«Name                                     }
  }
  FIELDGROUPS
  {
    { 1   ;DropDown            ;No.,«Name                                }
  }
${body(`    PROCEDURE Rename@1(Name@1000 : Text);
    BEGIN
      Rec.«Name := Name;
      SETRANGE(«Name,Name);
    END;

    [Integration]
    LOCAL PROCEDURE OnSink@2();
    BEGIN
    END;

`)}`,
  'harbour.txt': `OBJECT Table 50001 Harbour
{
  FIELDS
  {
    { 1   ;   ;Name                ;Text30         }
    { 2   ;   ;First               ;Text30        ;FieldClass=FlowField;
                                                   CalcFormula=Lookup(Boat.«Name WHERE (No.=FIELD(Name))) }
    { 3   ;   ;Second              ;Text30        ;TableRelation=IF (Name=CONST(x)) Harbour.Name ELSE Boat.«Field2 }
  }
${body()}`,
  'page.txt': `OBJECT Page 50010 Boats
{
  PROPERTIES
  {
    SourceTable=Table50000;
    SourceTableView=SORTING(«Name);
  }
  CONTROLS
  {
    { 1   ;0   ;Container ;
                ContainerType=ContentArea }
    { 2   ;1   ;Field     ;
                Name=Name;
                SourceExpr=«Name }
    { 3   ;1   ;Part      ;
                Name=Lines;
                SubPageLink=«Name=FIELD(«Name);
                PagePartID=Page50010 }
  }
${body(`    PROCEDURE Show@1();
    BEGIN
      CurrPage.Lines.PAGE.UPDATE;
    END;

`)}`,
  'code.txt': `OBJECT Codeunit 50020 Fleet
{
  PROPERTIES
  {
    TableNo=50000;
    OnRun=BEGIN
            «Name := '';
            Rename('x');
          END;

  }
${body(`    VAR
      Name@1 : Text;
      Harbour@2 : Record 50001;
      Boats@3 : ARRAY [2] OF Record 50000;

    PROCEDURE Go@1();
    BEGIN
      Name := Harbour.Name;
      Boats[1].«"Name" := Name;
      WITH Harbour DO
        Name := Boats[2].«Name;
      Boats[1].Rename(Name);
    END;

    PROCEDURE Rename@2(Name@1000 : Text);
    BEGIN
      Rename('Name');
    END;

    [EventSubscriber(Table,50000,OnAfterValidateEvent,«Name,Skip,Skip)]
    LOCAL PROCEDURE A@3(VAR Rec@1000 : Record 50000);
    BEGIN
    END;

    [EventSubscriber(Table,50000,OnSink)]
    LOCAL PROCEDURE B@4();
    BEGIN
    END;

    [EventSubscriber(Table,50000,OnSink)]
    LOCAL PROCEDURE C@5();
    BEGIN
    END;

`)}`,
};
/** `¤` stands before each use of the column `Fee`. */
const REPORT = `OBJECT Report 50030 Fees
{
  DATASET
  {
    { 1   ;    ;DataItem;                    ;
               DataItemTable=Table2000000026 }
    { 2   ;1   ;Column  ;Fee                 ;
               IncludeCaption=Yes;
               SourceExpr=Number }
  }
  LABELS
  {
    { 1   ;Title               ;CaptionML=ENU=Fees }
  }
${body().slice(0, -2)}  RDLDATA
  {
    <Report>
      <Field Name="¤Fee"><DataField>¤Fee</DataField></Field>
      <Value>=Fields!¤Fee.Value + Parameters!¤FeeCaption.Value + Parameters!Title.Value</Value>
    </Report>
    END_OF_RDLDATA
  }
}
`;
FILES['report.txt'] = REPORT;
FILES['pages.txt'] = `OBJECT Page 50040 Docks
{
  PROPERTIES
  {
    SourceTable=Table50005;
    OnOpenPage=BEGIN
                 DELETEALL;
               END;
  }
${body()}`;
FILES['drafts.txt'] = `OBJECT Page 50042 Drafts
{
  PROPERTIES
  {
    SourceTable=Table50005;
    SourceTableTemporary=Yes;
    OnOpenPage=BEGIN
                 COUNT;
               END;
  }
${body()}`;
FILES['yards.txt'] = `OBJECT Codeunit 50041 Yard
{
  PROPERTIES
  {
    TableNo=50005;
    OnRun=BEGIN
            GET;
          END;
  }
${body(`    PROCEDURE Build@1();
    VAR
      Plan@1 : TEMPORARY Record 50005;
      Boats@2 : ARRAY [2] OF Record 50005;
      Harbour@3 : Record 50001;
    BEGIN
      Plan.INSERT(TRUE);
      Harbour.INSERT;
      WITH Boats[1] DO
        MODIFY;
      IF Boats[2].FINDSET THEN
        Plan.RESET;
    END;

`)}`;
FILES['jetty.txt'] = `OBJECT Table 50005 Jetty
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
  }
${body()}`;
const clean = (s: string) => s.replace(/[«»¤]/g, '');
const crlf = (s: string) => clean(s).replaceAll('\n', '\r\n');
const dir = mkdtempSync(join(tmpdir(), 'cal-'));
const uri = (name: string) => pathToFileURL(join(dir, name)).href;
const [up, down] = [new PassThrough(), new PassThrough()];
serve(
  createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
  resolve('packages/server/src/worker.ts'),
  resolve('packages/server/src/seeker.ts'),
);
const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
const said: string[] = [];
editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
  said.push(message);
  return null;
});
editor.listen();
interface Place {
  uri: string;
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
}
/** The places of the marks in a file. */
const marks = (name: string, sign: string) =>
  FILES[name]
    .split('\n')
    .flatMap((row, line) =>
      [...row.matchAll(new RegExp(sign, 'g'))].map((m) => `${name} ${line}:${clean(row.slice(0, m.index)).length}`),
    );
const all = (sign: string) =>
  Object.keys(FILES)
    .flatMap((f) => marks(f, sign))
    .sort();
const shown = (list: Place[] | null) =>
  (list ?? [])
    .map((l) => `${l.uri.slice(l.uri.lastIndexOf('/') + 1)} ${l.range.start.line}:${l.range.start.character}`)
    .sort();
const open = (name: string) =>
  editor.sendNotification('textDocument/didOpen', {
    textDocument: { uri: uri(name), languageId: 'cal', version: 1, text: crlf(FILES[name]) },
  });
const close = (name: string) => editor.sendNotification('textDocument/didClose', { textDocument: { uri: uri(name) } });
const at = (place: string) => {
  const [, name, line, character] = /^(\S+) (\d+):(\d+)$/.exec(place)!;
  return { textDocument: { uri: uri(name) }, position: { line: Number(line), character: Number(character) } };
};
const uses = async (place: string, includeDeclaration = false) => {
  const list = shown(
    await editor.sendRequest('textDocument/references', { ...at(place), context: { includeDeclaration } }),
  );
  expect(said).toEqual([]);
  return list;
};
const find = (name: string, row: string, word: string) => {
  const rows = clean(FILES[name]).split('\n');
  const line = rows.findIndex((r) => r.includes(row));
  return `${name} ${line}:${rows[line].indexOf(word, rows[line].indexOf(row))}`;
};

beforeAll(async () => {
  for (const [name, text] of Object.entries(FILES)) {
    writeFileSync(join(dir, name), crlf(text));
  }
  await editor.sendRequest('initialize', {
    processId: null,
    rootUri: null,
    capabilities: {},
    workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'x' }],
  });
  await editor.sendNotification('initialized', {});
  // On a busy computer reading takes longer than a search waits; what it says then is no part of these tests.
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

test('C1, RES-020, RES-023, RES-024: every use of a field in each kind of place, and no other', async () => {
  expect(all('«').length).toBe(19);
  await open('boat.txt');
  expect(await uses(marks('boat.txt', '»')[0])).toEqual(all('«'));
  expect(await uses(marks('boat.txt', '»')[0], true)).toEqual([...all('«'), ...all('»')].sort());
  await close('boat.txt');
});
test('C2: the same list from each of these places', async () => {
  for (const name of Object.keys(FILES)) {
    await open(name);
    await Promise.all(
      marks(name, '«').map(async (place) => {
        expect(await uses(place), place).toEqual(all('«'));
      }),
    );
    await close(name);
  }
});
test('C16: whoever types during a search still gets the whole list', async () => {
  await open('boat.txt');
  const place = marks('boat.txt', '»')[0];
  const list = editor.sendRequest<Place[]>('textDocument/references', {
    ...at(place),
    context: { includeDeclaration: false },
  });
  const end = { line: 0, character: 0 };
  for (let version = 2; version < 12; version++) {
    await editor.sendNotification('textDocument/didChange', {
      textDocument: { uri: uri('boat.txt'), version },
      contentChanges: [
        { range: { start: end, end: version % 2 ? { line: 1, character: 0 } : end }, text: version % 2 ? '' : '\r\n' },
      ],
    });
    await new Promise((next) => setTimeout(next, 5));
  }
  // The places are those of the text when the search began, or of one a key later.
  const found = shown(await list);
  const others = all('«').filter((p) => !p.startsWith('boat'));
  expect(found.filter((p) => !p.startsWith('boat'))).toEqual(others);
  expect(found.length).toBe(19);
  await close('boat.txt');
});
test('C16: a search shows its progress, and can be stopped', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'cal-'));
  const [up, down] = [new PassThrough(), new PassThrough()];
  const progress: { kind: string; title?: string; cancellable?: boolean }[] = [];
  const messages: string[] = [];
  const files = 400;
  serve(
    createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
    resolve('packages/server/src/worker.ts'),
    resolve('packages/server/src/seeker.ts'),
    0,
  );
  const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
  let stop = false;
  editor.onRequest('window/workDoneProgress/create', () => null);
  editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
    messages.push(message);
    return null;
  });
  editor.onNotification('$/progress', ({ token, value }: { token: string; value: (typeof progress)[number] }) => {
    if (!value.kind || (progress.length === 0 && value.title !== 'C/AL')) {
      return;
    }
    progress.push(value);
    if (stop && value.kind === 'begin') {
      void editor.sendNotification('window/workDoneProgress/cancel', { token });
    }
  });
  editor.listen();
  try {
    const one = (i: number) =>
      crlf(
        `OBJECT Codeunit ${i} C${i}\n{\n${body(`    PROCEDURE P@1();\n    VAR\n      T@1 : Record 50000;\n    BEGIN\n${'      T.Go;\n'.repeat(200)}    END;\n\n`)}`,
      );
    const table = crlf(`OBJECT Table 50000 T\n{\n${body('    PROCEDURE Go@1();\n    BEGIN\n    END;\n\n')}`);
    const address = pathToFileURL(join(folder, 'table.txt')).href;
    writeFileSync(join(folder, 'table.txt'), table);
    for (let i = 1; i <= files; i++) {
      writeFileSync(join(folder, `${i}.txt`), one(i));
    }
    await editor.sendRequest('initialize', {
      processId: null,
      rootUri: null,
      capabilities: { window: { workDoneProgress: true } },
      workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'x' }],
    });
    await editor.sendNotification('initialized', {});
    for (let state = ''; state !== 'ready'; await new Promise((next) => setTimeout(next, 20))) {
      ({
        index: { state },
      } = await editor.sendRequest<{ index: { state: string } }>('cal/state', {}));
    }
    await editor.sendNotification('textDocument/didOpen', {
      textDocument: { uri: address, languageId: 'cal', version: 1, text: table },
    });
    const search = () =>
      editor.sendRequest<Place[]>('textDocument/references', {
        textDocument: { uri: address },
        position: { line: 4, character: 14 },
        context: { includeDeclaration: false },
      });
    await expect
      .poll(() => progress.filter((p) => p.kind === 'begin').length - progress.filter((p) => p.kind === 'end').length, {
        timeout: 5000,
      })
      .toBe(0);
    progress.length = 0;
    expect(await search()).toHaveLength(files * 200);
    await expect.poll(() => progress.at(-1)?.kind).toBe('end');
    expect(progress[0]).toMatchObject({ kind: 'begin', message: 'Looking for uses', cancellable: true });
    expect(messages).toEqual([]);
    stop = true;
    expect((await search()).length).toBeLessThan(files * 200);
    expect(messages).toEqual([expect.stringContaining('the search was stopped')]);
  } finally {
    editor.dispose();
    rmSync(folder, { recursive: true, force: true, maxRetries: 20 });
  }
});
test('RES-020: a list says that something could not be read', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'cal-'));
  const [up, down] = [new PassThrough(), new PassThrough()];
  const messages: string[] = [];
  const address = pathToFileURL(join(folder, 'boat.txt')).href;
  serve(
    createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
    resolve('packages/server/src/worker.ts'),
    resolve('packages/server/src/seeker.ts'),
  );
  const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
  editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
    messages.push(message);
    return null;
  });
  editor.listen();
  try {
    writeFileSync(join(folder, 'boat.txt'), crlf(FILES['boat.txt']));
    await editor.sendRequest('initialize', {
      processId: null,
      rootUri: null,
      capabilities: {},
      workspaceFolders: [folder, join(folder, 'gone')].map((f) => ({ uri: pathToFileURL(f).href, name: 'x' })),
    });
    await editor.sendNotification('initialized', {});
    for (let state = ''; state !== 'ready'; await new Promise((next) => setTimeout(next, 20))) {
      ({
        index: { state },
      } = await editor.sendRequest<{ index: { state: string } }>('cal/state', {}));
    }
    await editor.sendNotification('textDocument/didOpen', {
      textDocument: { uri: address, languageId: 'cal', version: 1, text: crlf(FILES['boat.txt']) },
    });
    const list = await editor.sendRequest<Place[]>('textDocument/references', {
      textDocument: { uri: address },
      position: at(marks('boat.txt', '»')[0]).position,
      context: { includeDeclaration: false },
    });
    expect(list.length).toBeGreaterThan(0);
    expect(messages).toEqual([expect.stringContaining('1 file could not be read')]);
  } finally {
    editor.dispose();
    rmSync(folder, { recursive: true, force: true, maxRetries: 20 });
  }
});
test('C3: a function is not another one of the same name', async () => {
  await open('code.txt');
  expect(await uses(find('code.txt', 'Boats[1].Rename', 'Rename'))).toEqual(
    [find('code.txt', 'Boats[1].Rename', 'Rename'), find('code.txt', "Rename('x')", 'Rename')].sort(),
  );
  expect(await uses(find('code.txt', "Rename('Name')", 'Rename'), true)).toEqual(
    [find('code.txt', 'PROCEDURE Rename', 'Rename'), find('code.txt', "Rename('Name')", 'Rename')].sort(),
  );
});
test('RES-020: an object by number and by name, declared once', async () => {
  expect(await uses(find('code.txt', 'TableNo=', '50000'), true)).toEqual(
    [
      find('boat.txt', 'OBJECT Table', 'Boat'),
      find('boat.txt', 'TableRelation=Boat', 'Boat'),
      find('code.txt', 'TableNo=', '50000'),
      find('code.txt', 'Boats@3', 'Record'),
      find('code.txt', 'Rec@1000', 'Record'),
      find('code.txt', '(Table,50000,OnAfterValidate', '50000'),
      find('code.txt', '(Table,50000,OnSink)', '50000'),
      `code.txt ${clean(FILES['code.txt'])
        .split('\n')
        .findLastIndex((r) => r.includes('OnSink)'))}:27`,
      find('harbour.txt', 'Lookup(Boat', 'Boat'),
      find('harbour.txt', 'ELSE Boat', 'Boat'),
      find('page.txt', 'SourceTable=', 'Table50000'),
    ].sort(),
  );
});
const listeners = () => {
  const rows = clean(FILES['code.txt']).split('\n');
  return ['B@4', 'C@5']
    .map((n) => {
      const line = rows.findIndex((r) => r.includes(n));
      return `code.txt ${line}:${rows[line].indexOf(n)}`;
    })
    .sort();
};
test('C4, F-NAV-3, DCL-046: from a publisher to its subscribers, from a subscriber to its publisher', async () => {
  await open('boat.txt');
  expect(
    shown(await editor.sendRequest('textDocument/implementation', at(find('boat.txt', 'OnSink', 'OnSink')))),
  ).toEqual(listeners());
  expect(shown(await editor.sendRequest('textDocument/definition', at(find('code.txt', 'OnSink)', 'OnSink'))))).toEqual(
    [find('boat.txt', 'OnSink', 'OnSink')],
  );
  expect(
    shown(
      await editor.sendRequest(
        'textDocument/implementation',
        at(find('code.txt', 'OnAfterValidate', 'OnAfterValidate')),
      ),
    ),
  ).toEqual([find('code.txt', 'A@3', 'A@3')]);
});
test('F-LNS-2, C12: how many subscribe, and to whose event; off when switched off', async () => {
  const lenses = async (name: string) =>
    (
      await editor.sendRequest<{ command: { title: string; arguments: [string, object, Place[]] } }[]>(
        'textDocument/codeLens',
        { textDocument: { uri: uri(name) } },
      )
    ).map((l) => l.command);
  const [publisher] = await lenses('boat.txt');
  expect(publisher.title).toBe('2 subscribers');
  expect(shown(publisher.arguments[2])).toEqual(listeners());
  expect((await lenses('code.txt')).map((l) => l.title)).toEqual([
    'OnAfterValidateEvent of Table 50000 Boat',
    'OnSink of Table 50000 Boat',
    'OnSink of Table 50000 Boat',
  ]);
  await editor.sendNotification('workspace/didChangeConfiguration', {
    settings: { cal: { lenses: { events: false } } },
  });
  expect(await lenses('boat.txt')).toEqual([]);
});
test('RES-020: uses in a file of 16 MB and more, which several threads share, have the right lines', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'cal-'));
  const path = join(folder, 'all.txt');
  const index = new Index(resolve('packages/server/src/worker.ts'));
  try {
    const one = (i: number) =>
      crlf(
        `OBJECT Codeunit ${i} C${i}\n{\n${body(`    PROCEDURE P@1();\n    VAR\n      T@1 : Record 50000;\n    BEGIN\n${`      // ${'x'.repeat(200)}\n`.repeat(400)}      T.Go;\n    END;\n\n`)}`,
      );
    const table = crlf(`OBJECT Table 50000 T\n{\n${body('    PROCEDURE Go@1();\n    BEGIN\n    END;\n\n')}`);
    const n = Math.ceil(LARGE / one(1).length) + 5;
    const text = table + Array.from({ length: n }, (_, i) => one(i + 1)).join('');
    writeFileSync(path, text);
    await index.start([folder]);
    expect(await index.ready(20_000)).toBe(true);
    const search = {
      identity: identity(new Meanings(new CalDocument(table), index).at(table.indexOf('Go@1'))!) as string,
      words: ['go'],
      open: new Map<string, string>(),
    };
    const { uses, failed } = await usesInFiles(
      index,
      resolve('packages/server/src/seeker.ts'),
      search,
      () => false,
      () => {},
    );
    expect(failed).toBe(0);
    expect(uses.map((u) => u.file)).toEqual([path]);
    expect(uses[0].places.filter((p) => p[3] !== 1).map((p) => p[0])).toEqual(
      text.split('\r\n').flatMap((l, i) => (l.includes('T.Go;') ? [i] : [])),
    );
  } finally {
    index.stop();
    rmSync(folder, { recursive: true, force: true });
  }
});
test('F-NAV-11: who writes and reads a table, bare calls and temporary records too', async () => {
  interface Answer {
    table: string;
    calls: {
      place: Place;
      name: string;
      does: string;
      row: string;
      temporary: boolean;
      object: string;
      function?: string;
    }[];
  }
  const calls = async (place: string) => {
    const a = await editor.sendRequest<Answer | null>('cal/recordCalls', {
      uri: at(place).textDocument.uri,
      position: at(place).position,
    });
    return (
      a && {
        table: a.table,
        calls: a.calls
          .map(
            (c) =>
              `${c.does} ${c.name}${c.temporary ? ' temporary' : ''} in ${c.object}${c.function ? `, ${c.function}` : ''}: ${c.row}`,
          )
          .sort(),
      }
    );
  };
  const wanted = {
    table: 'Table 50005 Jetty',
    calls: [
      'delete DELETEALL in Page 50040 Docks: DELETEALL;',
      'insert INSERT temporary in Codeunit 50041 Yard, Build: Plan.INSERT(TRUE);',
      'modify MODIFY in Codeunit 50041 Yard, Build: MODIFY;',
      'read COUNT temporary in Page 50042 Drafts: COUNT;',
      'read FINDSET in Codeunit 50041 Yard, Build: IF Boats[2].FINDSET THEN',
      'read GET in Codeunit 50041 Yard: GET;',
    ].sort(),
  };
  for (const name of ['pages.txt', 'yards.txt']) {
    await open(name);
  }
  for (const place of [
    find('yards.txt', 'Plan@', 'Plan'),
    find('yards.txt', 'Plan.INSERT', 'INSERT'),
    find('yards.txt', 'TableNo', '50005'),
    find('pages.txt', 'DELETEALL', 'DELETEALL'),
    'pages.txt 0:0',
  ]) {
    expect(await calls(place), place).toEqual(wanted);
  }
  expect(await calls('yards.txt 0:0')).toEqual(wanted); // `TableNo`
  expect(await calls('jetty.txt 0:0')).toBeNull(); // not open
});
test('F-NAV-2: from a variable, a function or a part to its object', async () => {
  const to = async (place: string) => shown(await editor.sendRequest('textDocument/typeDefinition', at(place)));
  await open('code.txt');
  await open('boat.txt');
  await open('page.txt');
  const boat = [find('boat.txt', 'OBJECT', 'Boat')];
  expect(await to(find('code.txt', 'Boats[1].Rename', 'Boats'))).toEqual(boat);
  expect(await to(find('code.txt', 'Boats@3', 'Boats'))).toEqual(boat);
  expect(await to(find('boat.txt', 'Rec.', 'Rec'))).toEqual(boat);
  expect(await to(find('code.txt', 'Name := Harbour', 'Harbour'))).toEqual([find('harbour.txt', 'OBJECT', 'Harbour')]);
  expect(await to(find('code.txt', 'Name := Harbour', 'Name'))).toEqual([]);
  expect(await to(find('page.txt', 'Name=Lines', 'Lines'))).toEqual([find('page.txt', 'OBJECT', 'Boats')]);
  expect(await to(find('page.txt', 'CurrPage.Lines', 'Lines'))).toEqual([find('page.txt', 'OBJECT', 'Boats')]);
});
test('C13, F-NAV-10, OBJ-034: a column and its uses in the layout', async () => {
  await open('report.txt');
  const column = find('report.txt', ';Column', 'Fee');
  const wanted = marks('report.txt', '¤');
  expect(wanted.length).toBe(4);
  for (const place of [column, ...wanted]) {
    expect(await uses(place), place).toEqual(wanted);
  }
  expect(await uses(column, true)).toEqual([...wanted, column].sort());
  for (const place of wanted) {
    expect(shown(await editor.sendRequest('textDocument/definition', at(place)))).toEqual([column]);
  }
  expect(
    shown(await editor.sendRequest('textDocument/definition', at(find('report.txt', '<Value>', 'Title')))),
  ).toEqual([find('report.txt', '{ 1   ;Title', 'Title')]);
});
