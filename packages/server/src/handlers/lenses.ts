import { type FunctionDeclaration, type ObjectDeclaration, foldCase, objectTypeOf } from '@cal/core';
import type { CodeLens, Location } from 'vscode-languageserver/node';
import { functionLocation, declarationLocations, titleOf } from '../search/find.ts';
import type { Index } from '../workspace/index.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import { resolveUseLens, useLensesOf } from './use-lenses.ts';

type Subscription = NonNullable<FunctionDeclaration['subscribes']>;

/** Events are linked in the attribute only, so nothing in the publisher's text shows who listens (DCL-046, F-LNS-2). */
export function registerLenses(session: Session) {
  session.connection.onCodeLens(({ textDocument }) => {
    const document = session.documents.get(textDocument.uri);
    if (!document) {
      return [];
    }
    const { settings, index } = session;
    return [
      ...(settings.showsUseLenses ? useLensesOf(index, document) : []),
      ...(settings.showsEventLenses
        ? document
            .objects()
            .flatMap((object) => object.functions.flatMap((routine) => lensesOf(index, document, object, routine)))
        : []),
    ];
  });
  session.connection.onCodeLensResolve((lens, token) => resolveUseLens(session, lens, token));
}

function lensesOf(
  index: Index,
  document: OpenDocument,
  object: ObjectDeclaration,
  routine: FunctionDeclaration,
): CodeLens[] {
  const link = routine.publishes
    ? linkToSubscribers(index, object, routine)
    : routine.subscribes && linkToPublisher(index, document, routine.subscribes);
  if (!link) {
    return [];
  }
  const range = document.range(routine.at, routine.at + routine.name.length);
  const { title, command, targets } = link;
  return [{ range, command: { title, command, arguments: [document.uri, range.start, targets] } }];
}

interface Link {
  title: string;
  /** Empty: the lens is text only. */
  command: 'cal.showPlaces' | '';
  targets: Location[];
}

function linkToSubscribers(index: Index, object: ObjectDeclaration, event: FunctionDeclaration): Link {
  const targets = index.subscribers(object.type, object.id, object.name, event.name).map(functionLocation);
  const title = targets.length === 1 ? '1 subscriber' : `${targets.length} subscribers`;
  return { title, command: 'cal.showPlaces', targets };
}

function linkToPublisher(index: Index, document: OpenDocument, subscription: Subscription): Link {
  const { type, object, event } = subscription;
  const publisher = findPublisher(index, subscription);
  const targets = publisher ? placesOfEvent(index, document, publisher, event) : [];
  return {
    title: `${event} of ${publisher ? titleOf(publisher) : `${type} ${object}`}`,
    command: targets.length ? 'cal.showPlaces' : '',
    targets,
  };
}

function findPublisher(index: Index, { type, object }: Subscription): ObjectDeclaration | undefined {
  const objectType = objectTypeOf(type);
  if (!objectType) {
    return undefined;
  }
  return /^\d+$/.test(object) ? index.object(objectType, Number(object)) : index.named(objectType, object);
}

/** Events of the platform are declared nowhere, so those lead to the object. */
function placesOfEvent(index: Index, document: OpenDocument, publisher: ObjectDeclaration, event: string): Location[] {
  const declared = publisher.functions.find(({ name }) => foldCase(name) === foldCase(event));
  if (declared) {
    return declarationLocations({ is: 'function', object: publisher, function: declared }, index, document);
  }
  const { type, name, id } = publisher;
  return declarationLocations({ is: 'object', type, object: publisher, name, id }, index, document);
}
