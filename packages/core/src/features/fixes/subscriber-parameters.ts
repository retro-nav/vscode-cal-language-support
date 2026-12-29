import type { ParameterDeclaration } from '../../declarations/declarations.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { childrenOfKind, endOf, firstOfKind, pathTo } from '../../document/place-queries.ts';
import type { Binding, Meaning } from '../../meaning/binding/binding.ts';
import { type Meanings, identity, spellings } from '../../meaning/meanings.ts';
import { foldCase } from '../../platform/platform.ts';
import { typeOf } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { asWrittenInCode } from '../completion/code-names.ts';
import { freeLocalNumber, typeWord } from '../completion/declaring.ts';
import type { QuickFix } from './quick-fix.ts';

/** What a subscriber gets from its event. */
interface RaisedEvent {
  name: string;
  parameters: ParameterDeclaration[];
  /** The type of the object that raises it, if it sends itself (DCL-042). */
  sender?: string;
  /** A subscriber may take globals of the publisher too (DCL-042). */
  passesGlobals?: boolean;
}

/** A parameter as the subscriber has it now. */
interface WrittenParameter {
  declared: Binding;
  written: string;
  byReference: boolean;
  type: string;
}

const inOneForm = (type: string) => foldCase(type.replace(/\s+/g, ' ').trim());

/** Gives the subscriber under the cursor the parameters of its event, in name, type and `VAR` (DCL-041, DCL-047). */
export function subscriberParameters(doc: CalDocument, meanings: Meanings, offset: number): QuickFix | undefined {
  const routine = pathTo(doc, offset + 1).find(({ node }) => node.kind === SyntaxKind.Function);
  const list = routine && firstOfKind(routine, SyntaxKind.Parameters);
  const block = routine && firstOfKind(routine, SyntaxKind.Block);
  if (!list || routine.node.hasProblem || (block && offset >= block.start)) {
    return undefined;
  }
  const event = eventOf(routine, meanings);
  const text = event && parametersFor(event, writtenIn(doc, list, meanings), meanings, freeLocalNumber(doc, routine));
  return text === undefined
    ? undefined
    : {
        title: `Take over the parameters of ${event?.name}`,
        edits: [{ start: list.start + 1, end: endOf(list) - 1, text }],
      };
}

/** Undefined where nothing has to change, or where the code uses a parameter that would go. */
function parametersFor(
  event: RaisedEvent,
  now: WrittenParameter[],
  meanings: Meanings,
  firstNumber: number,
): string | undefined {
  const isOfEvent = ({ declared }: WrittenParameter) => event.parameters.some(({ name }) => isNamed(declared, name));
  const isSender = (parameter: WrittenParameter) =>
    event.sender !== undefined && !isOfEvent(parameter) && isSameType(parameter.type, event.sender);
  const sender = now.slice(0, 1).filter(isSender);
  const gone = now.slice(sender.length).filter((parameter) => !isOfEvent(parameter));
  if ((event.passesGlobals && gone.length > 0) || gone.some(({ declared }) => isUsed(meanings, declared))) {
    return undefined;
  }
  let number = firstNumber;
  const wanted = event.parameters.map((parameter) => {
    const known = now.find(({ declared }) => isNamed(declared, parameter.name));
    return known ? corrected(known, parameter) : declaration(parameter, `@${number++}`);
  });
  const text = [...sender.map(({ written }) => written), ...wanted].join(';');
  return text === now.map(({ written }) => written).join(';') ? undefined : text;
}

const isNamed = ({ meaning }: Binding, name: string) =>
  meaning.is === 'variable' && foldCase(meaning.variable.name) === foldCase(name);

function isUsed(meanings: Meanings, declared: Binding): boolean {
  return [...meanings.uses(identity(declared), spellings(declared))].flat().some(({ declares }) => !declares);
}

function eventOf(routine: Placed, meanings: Meanings): RaisedEvent | undefined {
  for (const attribute of childrenOfKind(routine, SyntaxKind.Attribute)) {
    for (const { meaning } of meanings.between(attribute.start, endOf(attribute))) {
      const event = eventMeant(meaning);
      if (event) {
        return event;
      }
    }
  }
  return undefined;
}

function eventMeant(meaning: Meaning): RaisedEvent | undefined {
  if (meaning.is === 'function' && meaning.function.publishes && !meaning.object.damaged) {
    const { object, function: publisher } = meaning;
    const sender = publisher.publishes?.sender ? `${typeWord(object)} ${object.id}` : undefined;
    return {
      name: publisher.name,
      parameters: publisher.parameters,
      sender,
      passesGlobals: publisher.publishes?.globals,
    };
  }
  if (meaning.is !== 'trigger event') {
    return undefined;
  }
  const { event, type, id, object } = meaning;
  const table = type === 'Table' ? id : object?.table;
  const parameters = event.params.map(({ name, byRef, type: written = '' }) => ({
    name,
    byReference: byRef === true,
    type: written === 'Record' && table ? `Record ${table}` : written,
  }));
  const isKnown = parameters.every(({ type: written }) => written && written !== 'Record');
  return isKnown ? { name: event.name, parameters } : undefined;
}

function writtenIn(doc: CalDocument, list: Placed, meanings: Meanings): WrittenParameter[] {
  const names = [...meanings.between(list.start, endOf(list))].filter(({ declares }) => declares);
  return childrenOfKind(list, SyntaxKind.Parameter).flatMap((place) => {
    const declared = names.find(({ start }) => place.start <= start && start < endOf(place));
    const type = firstOfKind(place, SyntaxKind.Type);
    const byReference = [...childrenOf(place)].some(({ node }) => node.kind === SyntaxKind.Var);
    return declared && type ? [{ declared, written: doc.slice(place).trim(), byReference, type: doc.slice(type) }] : [];
  });
}

/** Its number stays (FMT-052), and what is right already stays as it is written. */
function corrected({ written, byReference, type }: WrittenParameter, wanted: ParameterDeclaration): string {
  const isRight = byReference === wanted.byReference && isSameType(type, wanted.type);
  const number = /@-?\d+/.exec(written.replace(/"[^"]*"/, ''))?.[0] ?? '';
  return isRight ? written : declaration(wanted, number);
}

function isSameType(one: string, other: string): boolean {
  const [a, b] = [typeOf(one), typeOf(other)];
  return a.id !== undefined && b.id !== undefined
    ? a.kind === b.kind && a.id === b.id && a.temporary === b.temporary
    : inOneForm(one) === inOneForm(other);
}

const declaration = ({ name, byReference, type }: ParameterDeclaration, number: string) =>
  `${byReference ? 'VAR ' : ''}${asWrittenInCode(name)}${number} : ${type}`;
