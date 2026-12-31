import { CallHierarchy } from '../search/call-hierarchy.ts';
import type { Session } from '../session/session.ts';
import { MAX_WAIT_MS } from '../session/workbench.ts';

/** Callers and callees of a function, step by step (F-NAV-8). */
export function registerCalls(session: Session) {
  const hierarchy = new CallHierarchy(session);
  const { callHierarchy } = session.connection.languages;
  callHierarchy.onPrepare(async (place, token) => {
    const found = await session.nameAt(place, token);
    const items = found ? hierarchy.itemsFor(found.name, place.textDocument.uri) : [];
    return items.length ? items : null;
  });
  callHierarchy.onIncomingCalls(({ item }, token) => hierarchy.callersOf(item, token));
  callHierarchy.onOutgoingCalls(async ({ item }) => {
    await session.index.ready(MAX_WAIT_MS);
    return hierarchy.calledBy(item);
  });
}
