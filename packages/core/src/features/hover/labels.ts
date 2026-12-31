import type { CalDocument, Placed } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { covers, endOf, firstOfKind, pathTo } from '../../document/place-queries.ts';
import type { PlatformTrigger } from '../../platform/platform.ts';
import { type PlatformProperty, platformProperty, triggerOf, valuesOf } from '../../platform/property-catalog.ts';
import { propertyAt } from '../properties/property-position.ts';
import { wordTable } from '../../platform/word-table.ts';
import { foldCase } from '../../text/fold-case.ts';

/** Attributes of functions (DCL-030 and the table before it), in our own words. */
const ATTRIBUTES = wordTable({
  external: 'Extensions written in AL may call this function.',
  internal: 'Extensions may not call this function.',
  tryfunction:
    'Catches errors: if its result is used, an error gives `FALSE` instead of stopping the code. The Boolean result is not declared.',
  integration:
    'Publishes an integration event. Arguments: may subscribers see the publisher (`IncludeSender`), and its global variables (`GlobalVarAccess`)? `TRUE` or `FALSE`.',
  business:
    'Publishes a business event. The argument says whether subscribers see the publisher (`IncludeSender`): `TRUE` or `FALSE`.',
  eventsubscriber:
    'Runs when an event is raised. Arguments: type and number of the publisher, event, element (a field or an action), and what happens without a licence and without a permission: `Skip` or `Error`.',
  test: 'A test. It runs when its codeunit is run.',
  handlerfunctions:
    'Functions of this codeunit that answer messages, pages and requests while the test runs. Each of them must be called.',
  transactionmodel: 'How this test treats the changes that it makes in the database.',
  testpermissions: 'With which permissions this test runs.',
});
const HANDLER = 'Answers for the user while a test runs. A test names it in `HandlerFunctions`.';
const attributeText = (name: string): string | undefined =>
  ATTRIBUTES[foldCase(name)] ?? (/Handler$/i.test(name) ? HANDLER : undefined);

/** A name that says something about its object or function, and is no name of the code: a property, a trigger, an attribute (F-HOV-6). */
export type Label = { start: number; end: number; name: string } & (
  | { is: 'property'; property: PlatformProperty; values: string[]; element: string }
  | { is: 'trigger'; trigger: PlatformTrigger }
  | { is: 'attribute'; text: string }
);

export function labelAt(doc: CalDocument, offset: number): Label | undefined {
  const attribute = pathTo(doc, offset + 1).findLast((place) => place.node.kind === SyntaxKind.Attribute);
  return attribute ? attributeLabel(doc, offset, attribute) : propertyLabel(doc, offset);
}

function attributeLabel(doc: CalDocument, offset: number, attribute: Placed): Label | undefined {
  const place = firstOfKind(attribute, SyntaxKind.Ident);
  if (!place || !covers(place, offset)) {
    return undefined;
  }
  const name = doc.slice(place);
  const text = attributeText(name);
  return text ? { is: 'attribute', name, text, start: place.start, end: endOf(place) } : undefined;
}

function propertyLabel(doc: CalDocument, offset: number): Label | undefined {
  const at = propertyAt(doc, offset + 1);
  if (at?.is !== 'name' || doc.text.slice(at.end, at.end + 1) !== '=') {
    return undefined;
  }
  const { start, end, element } = at;
  const name = doc.text.slice(start, end);
  const property = platformProperty(name, element);
  if (property) {
    return { is: 'property', name, property, values: valuesOf(name, element), element, start, end };
  }
  const trigger = triggerOf(name, element);
  return trigger && { is: 'trigger', name, trigger, start, end };
}
