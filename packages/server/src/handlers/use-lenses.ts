import {
  type FunctionDeclaration,
  type Meaning,
  type ObjectDeclaration,
  SyntaxKind,
  UNKNOWN,
  identity,
  isRunByPlatform,
  isShared,
  pathTo,
  spellings,
} from '@cal/core';
import type { CancellationToken, CodeLens, Location } from 'vscode-languageserver/node';
import type { UseCount } from '../search/use-counts.ts';
import { locationOf } from '../search/location.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import { type Index, fileOf } from '../workspace/index.ts';

type Subject = 'object' | 'field' | 'function';
/** What a lens needs to be counted when it comes into view. */
interface UseLensData {
  uri: string;
  identity: string;
  words: string[];
  is: Subject;
  isPrivate?: true;
}
const NOT_SEEN = {
  object: 'menus, web services and job queues are not seen',
  member: 'web services and extensions are not seen',
  event: 'extensions are not seen',
};

/** A file with more fields than this holds a whole module: lenses above each of them would delay every answer (Q-PER-1). */
const MAX_FIELDS = 5000;

/** Without numbers: only what is visible is counted (F-LNS-1, F-LNS-3). */
export function useLensesOf(index: Index, document: OpenDocument): CodeLens[] {
  const objects = document.objects().filter(({ at }) => at >= 0);
  const pages = objects.some(isTable) ? pagesByTable(index) : new Map<number, Location[]>();
  const hasFieldLenses = objects.reduce((count, { fields }) => count + fields.length, 0) <= MAX_FIELDS;
  return objects.flatMap((object) => [
    toLens(document, object, { is: 'object', type: object.type, object, name: object.name, id: object.id }),
    ...(isTable(object) ? pageLens(document, object, pages.get(object.id)) : []),
    ...(hasFieldLenses ? object.fields : []).map((field) =>
      toLens(document, field, { is: 'field', table: object, field }),
    ),
    ...object.functions
      .filter(({ subscribes }) => !subscribes) // its other lens says who runs it
      .map((routine) => toLens(document, routine, { is: 'function', object, function: routine })),
  ]);
}

function toLens(
  document: OpenDocument,
  { name, at }: { name: string; at: number },
  meaning: Meaning & { is: Subject },
): CodeLens {
  const binding = { meaning, type: UNKNOWN };
  return {
    range: document.range(at, at + name.length),
    data: {
      uri: document.uri,
      identity: `${identity(binding)}`,
      words: spellings(binding).filter(Boolean),
      is: meaning.is,
      ...(!isShared(binding) && { isPrivate: true }),
    } satisfies UseLensData,
  };
}

const isTable = ({ type }: ObjectDeclaration) => type === 'Table';

/** The pages that show each table, in one pass: a file may hold thousands of tables. */
function pagesByTable(index: Index): Map<number, Location[]> {
  const pages = new Map<number, Location[]>();
  for (const { file, object } of index.all()) {
    if (object.type === 'Page' && object.table) {
      const known = pages.get(object.table) ?? [];
      known.push(locationOf({ file }, object));
      pages.set(object.table, known);
    }
  }
  return pages;
}

function pageLens(document: OpenDocument, { at, name }: ObjectDeclaration, pages: Location[] = []): CodeLens[] {
  if (!pages.length) {
    return [];
  }
  const range = document.range(at, at + name.length);
  const title = `bound by ${counted(pages.length, 'page')}`;
  return [{ range, command: { title, command: 'cal.showPlaces', arguments: [document.uri, range.start, pages] } }];
}

export async function resolveUseLens(session: Session, lens: CodeLens, token: CancellationToken): Promise<CodeLens> {
  const { uri, identity: wanted, words, is, isPrivate = false } = lens.data as UseLensData;
  const count = await session.useCounts.count({ identity: wanted, words, file: fileOf(uri), isPrivate }, token);
  const reason = () => reasonFor(session.documents.get(uri), lens, is);
  if (!count && session.useCounts.isTooMuch) {
    const whenNone = titleOf({ uses: 0, files: 0 }, is, reason);
    return {
      ...lens,
      command: { title: 'show uses', command: 'cal.showUses', arguments: [uri, lens.range.start, whenNone] },
    };
  }
  const isListed = count !== undefined && count.uses > 0;
  return {
    ...lens,
    command: {
      title: titleOf(count, is, reason),
      command: isListed ? 'cal.showUses' : '',
      arguments: isListed ? [uri, lens.range.start] : [],
    },
  };
}

function titleOf(count: UseCount | undefined, is: Subject, reason: () => string): string {
  if (!count) {
    return 'uses not counted: the workspace is not read completely';
  }
  if (!count.uses) {
    const why = reason();
    return `not named in this workspace${why && ` (${why})`}`;
  }
  return is === 'object' ? `used in ${counted(count.files, 'file')}` : counted(count.uses, 'use');
}

/** Why something may be used although nothing names it (RES-031, RES-032). */
function reasonFor(document: OpenDocument | undefined, { range }: CodeLens, is: Subject): string {
  if (is !== 'function') {
    return is === 'object' ? NOT_SEEN.object : NOT_SEEN.member;
  }
  const at = document?.offset(range.start);
  const routine = document
    ?.objects()
    .flatMap(({ functions }) => functions)
    .find((candidate) => candidate.at === at);
  return document && routine ? reasonForFunction(document, routine) : '';
}

function reasonForFunction({ doc }: OpenDocument, { at, local, publishes, parameters }: FunctionDeclaration): string {
  if (publishes) {
    return NOT_SEEN.event;
  }
  const path = pathTo(doc, at + 1);
  const object = path.find(({ node }) => node.kind === SyntaxKind.ObjectDecl);
  const place = path.find(({ node }) => node.kind === SyntaxKind.Function);
  if (object && place && isRunByPlatform(doc, { object, place })) {
    return 'the platform may run it';
  }
  if (parameters.some(({ type }) => /^Notification$/i.test(type))) {
    return 'a notification may run it';
  }
  return local ? '' : NOT_SEEN.member;
}

const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? '' : 's'}`;
