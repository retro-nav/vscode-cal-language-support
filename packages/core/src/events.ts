import { type Binding, type Bound, type Workspace, bound, findObject, named } from './binder.ts';
import { type ObjectDeclaration, attributeParts, unquoted } from './declarations.ts';
import type { CalDocument, Placed } from './document.ts';
import { fold, triggerEvent } from './platform.ts';
import { typeOf } from './types.ts';

const TYPES: Record<string, string | undefined> = {
  __proto__: null!,
  table: 'Table',
  page: 'Page',
  codeunit: 'Codeunit',
  report: 'Report',
  query: 'Query',
  xmlport: 'XMLport',
};

/** The names in the arguments of an attribute: handlers of a test (DCL-031), and the publisher of a subscriber (DCL-041, DCL-043). */
export function attributeBindings(
  doc: CalDocument,
  attribute: Placed,
  self: ObjectDeclaration,
  workspace: Workspace,
): Binding[] {
  const found: Binding[] = [];
  const { name, arguments: given } = attributeParts(doc, attribute);
  /** Without the space around it. */
  const put = (n: number, b: Bound) => {
    const { place, text } = given[n];
    const start = place.start + doc.slice(place).indexOf(text);
    if (text && text !== '""') {
      found.push({ ...b, start, end: start + text.length });
    }
  };
  if (/^handlerfunctions$/i.test(name)) {
    given.forEach(({ text }, n) => {
      const f = named(self).functions.get(fold(unquoted(text)));
      put(
        n,
        f
          ? bound({ is: 'function', object: self, function: f }, 'global', typeOf(f.returns))
          : bound({ is: 'no member', of: '' }, 'global'),
      );
    });
  }
  if (!/^eventsubscriber$/i.test(name) || given.length < 3) {
    return found;
  }
  const [type, which, event, element] = given.map((g) => unquoted(g.text));
  const kind = TYPES[fold(type)];
  if (!kind) {
    return found;
  }
  put(0, bound({ is: 'word' }, 'platform'));
  const id = /^\d+$/.test(which) ? Number(which) : undefined;
  const of = { kind: kind === 'Table' ? 'Record' : kind, id, object: id === undefined ? which : undefined };
  const object = findObject(workspace, self, of);
  put(
    1,
    bound({ is: 'object', type: kind, object, name: object?.name ?? which, id: id ?? object?.id }, 'argument', of),
  );
  const f = object && named(object).functions.get(fold(event));
  const trigger = f ? undefined : triggerEvent(kind, event);
  if (f) {
    put(2, bound({ is: 'function', object, function: f }, 'argument', typeOf(f.returns)));
  } else if (trigger) {
    put(2, bound({ is: 'trigger event', event: trigger, type: kind, id: id ?? object?.id, object }, 'argument'));
  } else {
    put(2, bound(object ? { is: 'no member', of: kind } : { is: 'unknown', why: 'object', missing: of }, 'argument'));
  }
  if (!element) {
    return found;
  }
  const validates = trigger && /ValidateEvent$/i.test(trigger.name) && kind === 'Table';
  const field = validates && object && named(object).fields.get(fold(element));
  // Actions and controls of other pages are not in the index.
  put(
    3,
    field
      ? bound({ is: 'field', table: object, field }, 'argument', typeOf(field.type, field.options))
      : !validates
        ? bound({ is: 'unknown', why: 'type' }, 'argument')
        : bound(object ? { is: 'no member', of: 'Record' } : { is: 'unknown', why: 'table', missing: of }, 'argument'),
  );
  return found;
}
