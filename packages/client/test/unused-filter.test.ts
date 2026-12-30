// The filter and the tree of the list of unused code (specs/006: G9, F-USE-1, F-USE-2).
import { expect, test } from 'vitest';
import type { ListedThing } from '@cal/server/protocol';
import { readFilter } from '../src/unused-filter.ts';
import { treeOf } from '../src/unused-tree.ts';

const place = { file: 0, line: 0, character: 0, length: 1, isOurs: true };
const post = { type: 'Codeunit', id: 50001, name: 'Sales-Post' };
const boat = { type: 'Table', id: 37, name: 'Boat' };
const harbour = { type: 'Codeunit', id: 60000, name: 'Harbour' };
const THINGS: ListedThing[] = [
  { ...place, kind: 'object', object: harbour, id: 60000, name: 'Harbour', state: 'named only' },
  { ...place, kind: 'function', object: post, name: 'Check', state: 'unnamed' },
  { ...place, kind: 'function', object: post, name: 'OnPosted', state: 'unnamed', kept: 'publisher' },
  { ...place, kind: 'object', object: boat, id: 37, name: 'Boat', state: 'unnamed' },
  { ...place, kind: 'field', object: boat, id: 5, name: 'Mast Height', state: 'unnamed' },
  { ...place, kind: 'function', object: harbour, name: 'PostBoat', state: 'unnamed' },
];

function shown(written: string): string[] {
  const filter = readFilter(written);
  if (typeof filter === 'string') {
    throw new Error(filter);
  }
  return THINGS.filter(filter).map(({ name }) => name);
}

test.each([
  ['', ['Harbour', 'Check', 'OnPosted', 'Boat', 'Mast Height', 'PostBoat']],
  ['50000..59999', ['Check', 'OnPosted']],
  ['50000..59999|37', ['Check', 'OnPosted', 'Boat', 'Mast Height']],
  ['60000..', ['Harbour', 'PostBoat']],
  ['..37', ['Boat', 'Mast Height']],
  ['<>0', ['Harbour', 'Check', 'OnPosted', 'Boat', 'Mast Height', 'PostBoat']],
  ['<>37', ['Harbour', 'Check', 'OnPosted', 'PostBoat']],
  ['*post*', ['Check', 'OnPosted', 'PostBoat']], // the first stands in Sales-Post
  ['<>*post*', ['Harbour', 'Boat', 'Mast Height']],
  ['harbour|check', ['Harbour', 'Check', 'PostBoat']],
  ['"mast *"', ['Mast Height']],
  ['"table"', []],
  ['b?at', ['Boat', 'Mast Height']],
  ['Table', ['Boat', 'Mast Height']],
  ['function', ['Check', 'OnPosted', 'PostBoat']],
  ['unnamed', ['Check', 'Boat', 'Mast Height', 'PostBoat']],
  ['named', ['Harbour']],
  ['kept', ['OnPosted']],
  ['<>kept codeunit', ['Harbour', 'Check', 'PostBoat']],
  ['table|report', ['Boat', 'Mast Height']],
  ['<>table', ['Harbour', 'Check', 'OnPosted', 'PostBoat']],
  ['field|kept', ['OnPosted', 'Mast Height']],
  ['"mast height"|check', ['Check', 'Mast Height']],
  ['<>"mast height" table', ['Boat']],
  ['*post* *boat*', ['PostBoat']],
  ['codeunit unnamed <>60000 function', ['Check']],
])('G9, F-USE-2: %s', (written, names) => {
  expect(shown(written)).toEqual(names);
});

test.each(['5..6..7', '>=50000', '50000..x', '..', '1||2', '|', 'post|', '<>', '"mast', '*post*&*sales*', '=5'])(
  'F-USE-2: what is no filter is said and not taken for a name: %s',
  (written) => {
    expect(typeof readFilter(written)).toBe('string');
  },
);

test('F-USE-1: state, then object by type and number, then field or function', () => {
  const tree = treeOf(THINGS, () => true);
  expect(
    tree.map(({ branch, count, objects }) => [
      branch,
      count,
      objects.map(({ object, self, parts }) => [object.name, self !== undefined, parts.map(({ name }) => name)]),
    ]),
  ).toEqual([
    [
      'unnamed',
      4,
      [
        ['Sales-Post', false, ['Check']],
        ['Harbour', false, ['PostBoat']],
        ['Boat', true, ['Mast Height']],
      ],
    ],
    ['named', 1, [['Harbour', true, []]]],
    ['kept', 1, [['Sales-Post', false, ['OnPosted']]]],
  ]);
  expect(treeOf(THINGS, () => false)).toEqual([]);
});
