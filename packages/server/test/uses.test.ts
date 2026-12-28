// The uses of a name (specs/003-writing.md: C1, C2, C3, C13, C16; RES-020, RES-023, RES-024).
import { expect, test } from 'vitest';
import type { Location } from 'vscode-languageserver/node';
import { atPlace, closeFile, editor, openFile, placesFrom, placesOf, uriOf, usesOf } from './uses-editor.ts';
import { FILES, marksIn, marksInAllFiles, placeOf, withoutMarks } from './uses-fixtures.ts';

test('C1, RES-020, RES-023, RES-024: every use of a field in each kind of place, and no other', async () => {
  expect(marksInAllFiles('«').length).toBe(19);
  await openFile('boat.txt');
  expect(await usesOf(marksIn('boat.txt', '»')[0])).toEqual(marksInAllFiles('«'));
  expect(await usesOf(marksIn('boat.txt', '»')[0], true)).toEqual(
    [...marksInAllFiles('«'), ...marksInAllFiles('»')].sort(),
  );
  await closeFile('boat.txt');
});

test('C2: the same list from each of these places', async () => {
  for (const name of Object.keys(FILES)) {
    await openFile(name);
    await Promise.all(
      marksIn(name, '«').map(async (place) => {
        expect(await usesOf(place), place).toEqual(marksInAllFiles('«'));
      }),
    );
    await closeFile(name);
  }
});

test('C16: whoever types during a search still gets the whole list', async () => {
  await openFile('boat.txt');
  const place = marksIn('boat.txt', '»')[0];
  const search = editor.sendRequest<Location[]>('textDocument/references', {
    ...atPlace(place),
    context: { includeDeclaration: false },
  });
  const start = { line: 0, character: 0 };
  for (let version = 2; version < 12; version++) {
    await editor.sendNotification('textDocument/didChange', {
      textDocument: { uri: uriOf('boat.txt'), version },
      contentChanges: [
        { range: { start, end: version % 2 ? { line: 1, character: 0 } : start }, text: version % 2 ? '' : '\r\n' },
      ],
    });
    await new Promise((next) => setTimeout(next, 5));
  }
  // The places are those of the text when the search began, or of one a key later.
  const found = placesOf(await search);
  const others = marksInAllFiles('«').filter((place) => !place.startsWith('boat'));
  expect(found.filter((place) => !place.startsWith('boat'))).toEqual(others);
  expect(found.length).toBe(19);
  await closeFile('boat.txt');
});

test('C3: a function is not another one of the same name', async () => {
  await openFile('code.txt');
  expect(await usesOf(placeOf('code.txt', 'Boats[1].Rename', 'Rename'))).toEqual(
    [placeOf('code.txt', 'Boats[1].Rename', 'Rename'), placeOf('code.txt', "Rename('x')", 'Rename')].sort(),
  );
  expect(await usesOf(placeOf('code.txt', "Rename('Name')", 'Rename'), true)).toEqual(
    [placeOf('code.txt', 'PROCEDURE Rename', 'Rename'), placeOf('code.txt', "Rename('Name')", 'Rename')].sort(),
  );
});

test('RES-020: an object by number and by name, declared once', async () => {
  expect(await usesOf(placeOf('code.txt', 'TableNo=', '50000'), true)).toEqual(
    [
      placeOf('boat.txt', 'OBJECT Table', 'Boat'),
      placeOf('boat.txt', 'TableRelation=Boat', 'Boat'),
      placeOf('code.txt', 'TableNo=', '50000'),
      placeOf('code.txt', 'Boats@3', 'Record'),
      placeOf('code.txt', 'Rec@1000', 'Record'),
      placeOf('code.txt', '(Table,50000,OnAfterValidate', '50000'),
      placeOf('code.txt', '(Table,50000,OnSink)', '50000'),
      `code.txt ${withoutMarks(FILES['code.txt'])
        .split('\n')
        .findLastIndex((line) => line.includes('OnSink)'))}:27`,
      placeOf('harbour.txt', 'Lookup(Boat', 'Boat'),
      placeOf('harbour.txt', 'ELSE Boat', 'Boat'),
      placeOf('page.txt', 'SourceTable=', 'Table50000'),
    ].sort(),
  );
});

test('C13, F-NAV-10, OBJ-034: a column and its uses in the layout', async () => {
  await openFile('report.txt');
  const column = placeOf('report.txt', ';Column', 'Fee');
  const usesInLayout = marksIn('report.txt', '¤');
  expect(usesInLayout.length).toBe(4);
  for (const place of [column, ...usesInLayout]) {
    expect(await usesOf(place), place).toEqual(usesInLayout);
  }
  expect(await usesOf(column, true)).toEqual([...usesInLayout, column].sort());
  for (const place of usesInLayout) {
    expect(await placesFrom('textDocument/definition', place)).toEqual([column]);
  }
  expect(await placesFrom('textDocument/definition', placeOf('report.txt', '<Value>', 'Title'))).toEqual([
    placeOf('report.txt', '{ 1   ;Title', 'Title'),
  ]);
});
