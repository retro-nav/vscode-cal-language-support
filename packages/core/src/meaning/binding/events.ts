import { type AttributeParts, attributeParts } from '../../declarations/attributes.ts';
import { type ObjectDeclaration, unquoted } from '../../declarations/declarations.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import { kindOfObject, findObject, declaredNamesOf } from './object-lookup.ts';
import { type TriggerEvent, triggerEvent } from '../../platform/platform.ts';
import { type Type, typeOf } from '../../platform/types.ts';
import { wordTable } from '../../platform/word-table.ts';
import { foldCase } from '../../text/fold-case.ts';
import { type Binding, type Bound, type Meaning, type Workspace, bound } from './binding.ts';

const PUBLISHER_TYPES = wordTable({
  table: 'Table',
  page: 'Page',
  codeunit: 'Codeunit',
  report: 'Report',
  query: 'Query',
  xmlport: 'XMLport',
});

/** The object that a subscriber names, as far as it is known. */
interface Publisher {
  objectType: string;
  type: Type;
  written: string;
  id?: number;
  object?: ObjectDeclaration;
}

/** The names in the arguments of an attribute: handlers of a test (DCL-031), and the publisher of a subscriber (DCL-041, DCL-043). */
export function attributeBindings(
  doc: CalDocument,
  attribute: Placed,
  self: ObjectDeclaration,
  workspace: Workspace,
): Binding[] {
  const { name, arguments: given } = attributeParts(doc, attribute);
  switch (foldCase(name)) {
    case 'handlerfunctions':
      return bindingsOf(doc, given, handlerMeanings(given, self));
    case 'eventsubscriber':
      return bindingsOf(doc, given, subscriberMeanings(given, self, workspace));
    default:
      return [];
  }
}

/** One meaning for each argument from the first on. The space around an argument does not belong to its name. */
function bindingsOf(doc: CalDocument, given: AttributeParts['arguments'], meanings: Bound[]): Binding[] {
  const found: Binding[] = [];
  meanings.forEach((meant, index) => {
    const { place, text } = given[index];
    if (text && text !== '""') {
      const start = place.start + doc.slice(place).indexOf(text);
      found.push({ ...meant, start, end: start + text.length });
    }
  });
  return found;
}

const handlerMeanings = (given: AttributeParts['arguments'], self: ObjectDeclaration): Bound[] =>
  given.map(({ text }) => {
    const handler = declaredNamesOf(self).functions.get(foldCase(unquoted(text)));
    return handler
      ? bound({ is: 'function', object: self, function: handler }, 'global', typeOf(handler.returns))
      : bound({ is: 'no member', of: '' }, 'global');
  });

/** `[EventSubscriber(Table,18,OnAfterValidateEvent,Name)]` */
function subscriberMeanings(
  given: AttributeParts['arguments'],
  self: ObjectDeclaration,
  workspace: Workspace,
): Bound[] {
  if (given.length < 3) {
    return [];
  }
  const [typeWord, objectName, event, element] = given.map(({ text }) => unquoted(text));
  const objectType = PUBLISHER_TYPES[foldCase(typeWord)];
  if (!objectType) {
    return [];
  }
  const publisher = findPublisher(objectType, objectName, (type) => findObject(workspace, self, type));
  const trigger = publishedFunction(publisher, event) ? undefined : triggerEvent(objectType, event);
  const meanings = [
    bound({ is: 'word' }, 'platform'),
    publisherMeaning(publisher),
    eventMeaning(publisher, event, trigger),
  ];
  if (element) {
    meanings.push(elementMeaning(publisher, element, trigger));
  }
  return meanings;
}

function findPublisher(
  objectType: string,
  written: string,
  find: (type: Type) => ObjectDeclaration | undefined,
): Publisher {
  const number = /^\d+$/.test(written) ? Number(written) : undefined;
  const type: Type = {
    kind: kindOfObject(objectType),
    id: number,
    object: number === undefined ? written : undefined,
  };
  const object = find(type);
  return { objectType, type, written, id: number ?? object?.id, object };
}

const publishedFunction = ({ object }: Publisher, event: string) =>
  object && declaredNamesOf(object).functions.get(foldCase(event));

function publisherMeaning({ objectType, type, written, id, object }: Publisher): Bound {
  return bound({ is: 'object', type: objectType, object, name: object?.name ?? written, id }, 'argument', type);
}

function eventMeaning(publisher: Publisher, event: string, trigger: TriggerEvent | undefined): Bound {
  const { objectType, type, id, object } = publisher;
  const declared = publishedFunction(publisher, event);
  if (object && declared) {
    return bound({ is: 'function', object, function: declared }, 'argument', typeOf(declared.returns));
  }
  if (trigger) {
    return bound({ is: 'trigger event', event: trigger, type: objectType, id, object }, 'argument');
  }
  const missing: Meaning = object
    ? { is: 'no member', of: objectType }
    : { is: 'unknown', why: 'object', missing: type };
  return bound(missing, 'argument');
}

function elementMeaning({ objectType, type, object }: Publisher, element: string, trigger?: TriggerEvent): Bound {
  const isField = objectType === 'Table' && trigger !== undefined && /ValidateEvent$/i.test(trigger.name);
  if (!isField) {
    // Actions and controls of other pages are not in the index.
    return bound({ is: 'unknown', why: 'type' }, 'argument');
  }
  if (!object) {
    return bound({ is: 'unknown', why: 'table', missing: type }, 'argument');
  }
  const field = declaredNamesOf(object).fields.get(foldCase(element));
  return field
    ? bound({ is: 'field', table: object, field }, 'argument', typeOf(field.type, field.options))
    : bound({ is: 'no member', of: 'Record' }, 'argument');
}
