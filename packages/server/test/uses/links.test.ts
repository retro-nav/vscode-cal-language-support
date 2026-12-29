// From a name to what belongs to it: subscribers, lenses, objects and calls on records (specs/003-writing.md: C4, C12; DCL-046, F-LNS-2, F-NAV-2, F-NAV-3, F-NAV-11).
import { beforeAll, expect, test } from 'vitest';
import type { Location } from 'vscode-languageserver/node';
import { atPlace, editor, openFile, placesFrom, placesOf, uriOf } from './uses-editor.ts';
import { placeOf } from './uses-fixtures.ts';

const SUBSCRIBERS = ['B@4', 'C@5'].map((name) => placeOf('code.txt', name, name)).sort();

beforeAll(async () => {
  for (const name of ['boat.txt', 'code.txt', 'page.txt']) {
    await openFile(name);
  }
});

test('C4, F-NAV-3, DCL-046: from a publisher to its subscribers, from a subscriber to its publisher', async () => {
  expect(await placesFrom('textDocument/implementation', placeOf('boat.txt', 'OnSink', 'OnSink'))).toEqual(SUBSCRIBERS);
  expect(await placesFrom('textDocument/definition', placeOf('code.txt', 'OnSink)', 'OnSink'))).toEqual([
    placeOf('boat.txt', 'OnSink', 'OnSink'),
  ]);
  expect(
    await placesFrom('textDocument/implementation', placeOf('code.txt', 'OnAfterValidate', 'OnAfterValidate')),
  ).toEqual([placeOf('code.txt', 'A@3', 'A@3')]);
});

test('F-LNS-2, C12: how many subscribe, and to whose event; off when switched off', async () => {
  const lenses = async (name: string) =>
    (
      await editor.sendRequest<{ command: { title: string; arguments: [string, object, Location[]] } }[]>(
        'textDocument/codeLens',
        { textDocument: { uri: uriOf(name) } },
      )
    ).map((lens) => lens.command);
  await editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { lenses: { uses: false } } } });
  const [publisher] = await lenses('boat.txt');
  expect(publisher.title).toBe('2 subscribers');
  expect(placesOf(publisher.arguments[2])).toEqual(SUBSCRIBERS);
  expect((await lenses('code.txt')).map((command) => command.title)).toEqual([
    'OnAfterValidateEvent of Table 50000 Boat',
    'OnSink of Table 50000 Boat',
    'OnSink of Table 50000 Boat',
  ]);
  await editor.sendNotification('workspace/didChangeConfiguration', {
    settings: { cal: { lenses: { events: false, uses: false } } },
  });
  expect(await lenses('boat.txt')).toEqual([]);
});

test('F-NAV-11: who writes and reads a table, bare calls and temporary records too', async () => {
  interface RecordCalls {
    table: string;
    calls: {
      place: Location;
      name: string;
      does: string;
      row: string;
      temporary: boolean;
      object: string;
      function?: string;
    }[];
  }
  const callsAt = async (place: string) => {
    const { textDocument, position } = atPlace(place);
    const answer = await editor.sendRequest<RecordCalls | null>('cal/recordCalls', {
      uri: textDocument.uri,
      position,
    });
    return (
      answer && {
        table: answer.table,
        calls: answer.calls
          .map(
            (call) =>
              `${call.does} ${call.name}${call.temporary ? ' temporary' : ''} in ${call.object}${call.function ? `, ${call.function}` : ''}: ${call.row}`,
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
    await openFile(name);
  }
  for (const place of [
    placeOf('yards.txt', 'Plan@', 'Plan'),
    placeOf('yards.txt', 'Plan.INSERT', 'INSERT'),
    placeOf('yards.txt', 'TableNo', '50005'),
    placeOf('pages.txt', 'DELETEALL', 'DELETEALL'),
    'pages.txt 0:0',
  ]) {
    expect(await callsAt(place), place).toEqual(wanted);
  }
  expect(await callsAt('yards.txt 0:0')).toEqual(wanted); // `TableNo`
  expect(await callsAt('jetty.txt 0:0')).toBeNull(); // not open
});

test('F-NAV-2: from a variable, a function or a part to its object', async () => {
  const objectsBehind = (place: string) => placesFrom('textDocument/typeDefinition', place);
  const boat = [placeOf('boat.txt', 'OBJECT', 'Boat')];
  expect(await objectsBehind(placeOf('code.txt', 'Boats[1].Rename', 'Boats'))).toEqual(boat);
  expect(await objectsBehind(placeOf('code.txt', 'Boats@3', 'Boats'))).toEqual(boat);
  expect(await objectsBehind(placeOf('boat.txt', 'Rec.', 'Rec'))).toEqual(boat);
  expect(await objectsBehind(placeOf('code.txt', 'Name := Harbour', 'Harbour'))).toEqual([
    placeOf('harbour.txt', 'OBJECT', 'Harbour'),
  ]);
  expect(await objectsBehind(placeOf('code.txt', 'Name := Harbour', 'Name'))).toEqual([]);
  expect(await objectsBehind(placeOf('page.txt', 'Name=Lines', 'Lines'))).toEqual([
    placeOf('page.txt', 'OBJECT', 'Boats'),
  ]);
  expect(await objectsBehind(placeOf('page.txt', 'CurrPage.Lines', 'Lines'))).toEqual([
    placeOf('page.txt', 'OBJECT', 'Boats'),
  ]);
});
