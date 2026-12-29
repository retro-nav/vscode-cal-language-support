import {
  type FunctionDeclaration,
  type Meaning,
  type ObjectDeclaration,
  UNKNOWN,
  identity,
  spellings,
} from '@cal/core';
import type { CodeLens, Location } from 'vscode-languageserver/node';
import type { UseCount } from '../search/use-counts.ts';
import { locationOf } from '../search/location.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import type { Index } from '../workspace/index.ts';

/** What a lens needs to be counted when it comes into view. */
interface UseLensData {
  uri: string;
  identity: string;
  words: string[];
  /** Why something may be used although nothing names it (RES-031, RES-032). */
  reason: string;
  isObject?: true;
}
const OUTSIDE = 'menus, web services and job queues are not seen';

/** Without numbers: only what is visible is counted (F-LNS-1, F-LNS-3). */
export function useLensesOf(index: Index, document: OpenDocument, object: ObjectDeclaration): CodeLens[] {
  if (object.at < 0) {
    return [];
  }
  const { type, id, name, functions, fields } = object;
  const lens = (
    place: { name: string; at: number },
    meaning: Meaning,
    details: Pick<UseLensData, 'reason' | 'isObject'>,
  ) => ({
    range: document.range(place.at, place.at + place.name.length),
    data: {
      uri: document.uri,
      identity: `${identity({ meaning, type: UNKNOWN })}`,
      words: spellings({ meaning }),
      ...details,
    } satisfies UseLensData,
  });
  return [
    lens(object, { is: 'object', type, object, name, id }, { reason: OUTSIDE, isObject: true }),
    ...pagesOn(index, document, object),
    ...fields.map((field) => lens(field, { is: 'field', table: object, field }, { reason: '' })),
    ...functions
      .filter(({ subscribes }) => !subscribes) // its other lens says who runs it
      .map((routine) => lens(routine, { is: 'function', object, function: routine }, { reason: reasonFor(routine) })),
  ];
}

/** Test functions and handlers are run by the platform (OBJ-062). */
const reasonFor = ({ attributes = [] }: FunctionDeclaration) =>
  attributes.some((name) => /^(?:Test|\w*Handler)$/i.test(name)) ? 'run by the test runner' : '';

/** The pages that show a table. */
function pagesOn(index: Index, document: OpenDocument, table: ObjectDeclaration): CodeLens[] {
  if (table.type !== 'Table') {
    return [];
  }
  const pages: Location[] = [];
  for (const { file, object } of index.all()) {
    if (object.type === 'Page' && object.table === table.id) {
      pages.push(locationOf({ file }, object));
    }
  }
  const range = document.range(table.at, table.at + table.name.length);
  const title = `bound by ${counted(pages.length, 'page')}`;
  return pages.length
    ? [{ range, command: { title, command: 'cal.showPlaces', arguments: [document.uri, range.start, pages] } }]
    : [];
}

export async function resolveUseLens(session: Session, lens: CodeLens): Promise<CodeLens> {
  const { uri, ...wanted } = lens.data as UseLensData;
  const count = await session.useCounts.count(wanted);
  const isListed = count !== undefined && count.uses > 0;
  return {
    ...lens,
    command: {
      title: count ? titleOf(count, wanted) : 'uses not counted: the workspace is not read completely',
      command: isListed ? 'cal.showUses' : '',
      arguments: isListed ? [uri, lens.range.start] : [],
    },
  };
}

function titleOf({ uses, files }: UseCount, { isObject, reason }: Omit<UseLensData, 'uri'>): string {
  if (!uses) {
    return `not named in this workspace${reason && ` (${reason})`}`;
  }
  return isObject ? `used in ${counted(files, 'file')}` : counted(uses, 'use');
}

const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? '' : 's'}`;
