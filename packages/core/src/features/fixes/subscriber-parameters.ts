import type { FunctionDeclaration, ObjectDeclaration, ParameterDeclaration } from '../../declarations/declarations.ts';
import { unquoted } from '../../declarations/names.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { childrenOfKind, endOf, firstOfKind } from '../../document/place-queries.ts';
import type { Binding, Meaning, Workspace } from '../../meaning/binding/binding.ts';
import { type Meanings, identity, spellings } from '../../meaning/meanings.ts';
import { foldCase } from '../../platform/platform.ts';
import { sizesOfArray, typeOf } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { asWrittenInCode } from '../completion/code-names.ts';
import { freeLocalNumber, typeWord } from '../completion/declaring.ts';
import type { FixContext, QuickFix } from './quick-fix.ts';

/** What a subscriber gets from its event. */
interface RaisedEvent {
  name: string;
  parameters: ParameterDeclaration[];
  /** The type of the object that raises it, if it sends itself (DCL-042). */
  sender?: string;
  /** A subscriber may take globals of the publisher too (DCL-042). */
  passesGlobals?: boolean;
  needsAll?: boolean;
}

/** A parameter as the subscriber has it now. */
interface WrittenParameter {
  declared: Binding;
  written: string;
  byReference: boolean;
  type: string;
}

const inOneForm = (type: string) => foldCase(type.replace(/\s+/g, ' ').trim());

/**
 * Gives a subscriber that does not fit the parameters of its event, in name, type and `VAR` (DCL-041, DCL-047). Not where a name
 * would then mean something else, nor where something stands between the parameters that would be lost.
 */
export function subscriberParameters(context: FixContext, offset: number): QuickFix | undefined {
  const { doc, meanings } = context;
  const routine = context.routineAt(offset);
  const list = routine && firstOfKind(routine, SyntaxKind.Parameters);
  const block = routine && firstOfKind(routine, SyntaxKind.Block);
  const event = routine && eventOf(routine, context);
  if (!event || !list || routine.node.hasProblem || (block && offset >= block.start)) {
    return undefined;
  }
  const now = writtenIn(doc, list, meanings);
  if (doc.slice(list) !== `(${textOf(now)})` || !isWrong(event, now)) {
    return undefined;
  }
  const { sender, gone } = compared(event, now);
  const names = [...meanings.between(list.start, endOf(routine))];
  const added = event.parameters.filter(({ name }) => !now.some(({ declared }) => isNamed(declared, name)));
  const isTaken = added.some(({ name }) => names.some((binding) => isSpelled(doc, binding, name)));
  const isLost = gone.some(({ declared }) => event.passesGlobals || isUsed(meanings, declared));
  if (isTaken || isLost) {
    return undefined;
  }
  let number = freeLocalNumber(doc, routine);
  const wanted = event.parameters.map((parameter) => {
    const known = now.find(({ declared }) => isNamed(declared, parameter.name));
    return known ? corrected(known, parameter) : declaration(parameter, `@${number++}`);
  });
  const edits = [{ start: list.start + 1, end: endOf(list) - 1, text: [...sender, ...wanted].join(';') }];
  return context.isRepairedBy(edits, list.start, { fewer: 0 })
    ? { title: `Take over the parameters of ${event.name}`, edits }
    : undefined;
}

const textOf = (parameters: WrittenParameter[]) => parameters.map(({ written }) => written).join(';');

/** The sender as it should be written, and the parameters that the event does not have. */
function compared(event: RaisedEvent, now: WrittenParameter[]): { sender: string[]; gone: WrittenParameter[] } {
  const others = now.filter(({ declared }) => !event.parameters.some(({ name }) => isNamed(declared, name)));
  const [first] = others;
  const { sender: type } = event;
  if (type === undefined || !first || first !== now[0] || !isSameType(first.type, type)) {
    return { sender: [], gone: others };
  }
  return { sender: [corrected(first, { name: nameOf(first), byReference: true, type })], gone: others.slice(1) };
}

/** A subscriber of an integration event may leave parameters out, one of a business event may not (DCL-041). */
function isWrong(event: RaisedEvent, now: WrittenParameter[]): boolean {
  const { sender, gone } = compared(event, now);
  const kept = event.parameters.flatMap((parameter) => {
    const known = now.find(({ declared }) => isNamed(declared, parameter.name));
    return known ? [{ known, parameter }] : [];
  });
  return (
    gone.length > 0 ||
    (sender.length > 0 && sender[0] !== now[0].written) ||
    kept.some(({ known, parameter }) => corrected(known, parameter) !== known.written) ||
    (event.needsAll === true && kept.length < event.parameters.length)
  );
}

const nameOf = ({ declared: { meaning } }: WrittenParameter) =>
  meaning.is === 'variable' ? meaning.variable.name : '';
/** `Boat.Depth` names a field of the record, whatever else is called so. */
const isSpelled = ({ text }: CalDocument, { start, end, reason }: Binding, name: string) =>
  reason !== 'member' && foldCase(unquoted(text.slice(start, end))) === foldCase(name);
const isNamed = ({ meaning }: Binding, name: string) =>
  meaning.is === 'variable' && foldCase(meaning.variable.name) === foldCase(name);

function isUsed(meanings: Meanings, declared: Binding): boolean {
  return [...meanings.uses(identity(declared), spellings(declared))].flat().some(({ declares }) => !declares);
}

function eventOf(routine: Placed, { meanings, workspace }: FixContext): RaisedEvent | undefined {
  for (const attribute of childrenOfKind(routine, SyntaxKind.Attribute)) {
    for (const { meaning } of meanings.between(attribute.start, endOf(attribute))) {
      const event = eventMeant(meaning, workspace);
      if (event) {
        return event;
      }
    }
  }
  return undefined;
}

/** Nothing when its declaration cannot be trusted (SEM-100). */
function publishedBy(
  object: ObjectDeclaration,
  { name, parameters, publishes }: FunctionDeclaration,
  workspace: Workspace,
): RaisedEvent | undefined {
  if (!publishes || object.damaged || workspace.isDoubled?.(object)) {
    return undefined;
  }
  const { sender, globals, kind } = publishes;
  return {
    name,
    parameters,
    sender: sender ? `${typeWord(object)} ${object.id}` : undefined,
    passesGlobals: globals,
    needsAll: kind === 'Business',
  };
}

function eventMeant(meaning: Meaning, workspace: Workspace): RaisedEvent | undefined {
  if (meaning.is === 'function') {
    return publishedBy(meaning.object, meaning.function, workspace);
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
  if (sizesOfArray(one).join() !== sizesOfArray(other).join()) {
    return false;
  }
  const [a, b] = [typeOf(one), typeOf(other)];
  return a.id !== undefined && b.id !== undefined
    ? a.kind === b.kind && a.id === b.id && a.temporary === b.temporary
    : inOneForm(one) === inOneForm(other);
}

const declaration = ({ name, byReference, type }: ParameterDeclaration, number: string) =>
  `${byReference ? 'VAR ' : ''}${asWrittenInCode(name)}${number} : ${type}`;
