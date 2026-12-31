import { findObject } from '@cal/core';
import type { CancellationToken } from 'vscode-languageserver/node';
import { answerExtension } from '../messages.ts';
import {
  functionLocation,
  declarationLocations,
  search,
  subscribers,
  symbolInformation,
  titleOf,
  typeLocations,
} from '../search/find.ts';
import type { Session } from '../session/session.ts';
import { MAX_WAIT_MS } from '../session/workbench.ts';

/** The message that the workspace is still being read comes at most this often. */
const MESSAGE_PAUSE_MS = 10_000;

/** Ways to what is declared (F-NAV). */
export function registerNavigation(session: Session) {
  registerDefinition(session);
  registerTypeDefinition(session);
  registerSubscribers(session);
  registerSearch(session);
}

function registerDefinition(session: Session) {
  const { connection } = session;
  let lastMessageAt = 0;
  connection.onDefinition(async (place, token) => {
    const found = await session.nameAt(place, token);
    if (!found) {
      return null;
    }
    const declared = declarationLocations(found.name.meaning, session.index, found.document);
    const mayAppearLater = !declared.length && !found.isComplete && session.index.busy;
    if (mayAppearLater && Date.now() - lastMessageAt > MESSAGE_PAUSE_MS) {
      lastMessageAt = Date.now();
      connection.window.showInformationMessage('C/AL: The workspace is still being read. Try again when that is done.');
    }
    return declared;
  });
}

function registerTypeDefinition(session: Session) {
  session.connection.onTypeDefinition(async (place, token) => {
    const found = await session.nameAt(place, token);
    const declared = found && session.objectAt(found.document, found.name.start);
    if (!declared) {
      return null;
    }
    if (!found.isComplete && !findObject(session.index, declared, found.name.type)) {
      await session.index.ready(MAX_WAIT_MS);
    }
    return typeLocations(found.name, declared, session.index, found.document);
  });
}

/** From a publisher to its subscribers (F-NAV-3). */
function registerSubscribers(session: Session) {
  session.connection.onImplementation(async (place, token) => {
    const found = await session.nameAt(place, token);
    if (!found) {
      return null;
    }
    await session.index.ready(MAX_WAIT_MS);
    return subscribers(found.name.meaning, session.index).map(functionLocation);
  });
}

function registerSearch(session: Session) {
  const { connection } = session;
  const find = (query: string, withMembers: boolean, token: CancellationToken) =>
    search(session.index, query, withMembers, () => token.isCancellationRequested);
  connection.onWorkspaceSymbol(async ({ query }, token) => {
    await session.index.ready(MAX_WAIT_MS);
    return token.isCancellationRequested ? [] : (await find(query, true, token)).map(symbolInformation);
  });
  /** For *Go to object* (F-WSP-6). */
  answerExtension(connection, 'cal/objects', async ({ query }, token) => {
    const complete = await session.index.ready(0);
    const hits = await find(query, false, token);
    return {
      complete,
      objects: hits.map((hit) => ({ title: titleOf(hit.object), location: symbolInformation(hit).location })),
    };
  });
}
