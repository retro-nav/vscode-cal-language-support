import {
  Binder,
  type Binding,
  type Meaning,
  type Scope,
  type Workspace,
  hiddenBy,
  isFunction,
} from '../../meaning/binding/binder.ts';
import { type OpenCall, type Token, openCall } from './call-at.ts';
import { asWrittenInCode } from '../completion/code-names.ts';
import { textConstant } from '../../declarations/constant.ts';
import type { FunctionDeclaration } from '../../declarations/declarations.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import { formsOf } from '../../meaning/binding/call-forms.ts';
import { identity } from '../../meaning/identity.ts';
import { UNKNOWN } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import type { PlatformFunction, PlatformParameter } from '../../platform/platform.ts';
import { Parser } from '../../parser/structure.ts';
import { shownText, translatorNote } from '../../declarations/text-constants.ts';

/** One function that the call around the cursor may mean (F-SIG-1). */
export interface Signature {
  of: Binding;
  name: string;
  parameters: { text: string; note?: string }[];
  returns: string;
  /** The parameter that is being written; behind the last one when there are too many. */
  active: number;
}
type Written = Pick<Signature, 'name' | 'parameters' | 'returns' | 'active'>;

/** The text that the values go into: `'%1 of %2'`. */
interface Format {
  text: string;
  note: string;
}

const BY_REFERENCE = 'By reference: the function can change it.';
/** Functions whose first argument is a text with `%1` (F-SIG-2). */
const FORMATTING = new Set(['STRSUBSTNO', 'ERROR', 'MESSAGE', 'CONFIRM']);

/** The likeliest first. There are several where the user's function and the platform's have one name (RES-002). */
export function signaturesAt(doc: CalDocument, meanings: Meanings, workspace: Workspace, offset: number): Signature[] {
  const code = meanings.codeAt(offset);
  if (!code || offset <= code.place.start) {
    return [];
  }
  const text = doc.text.slice(code.place.start, offset);
  const call = openCall(text);
  if (!call) {
    return [];
  }
  const reader = new CallReader(doc, text, workspace, code);
  const named = reader.meaningAt(call.name);
  if (!named) {
    return [];
  }
  const asWritten = meanings.at(code.place.start + call.name.start);
  return possibleFunctions(named, asWritten, call).flatMap((of) => {
    const written = writtenSignature(of.meaning, call, reader);
    return written ? [{ of, ...written }] : [];
  });
}

/** The functions of this name that can take what is written so far; first the one that the whole call means, as hover says. */
function possibleFunctions(named: Binding, asWritten: Binding | undefined, { commas }: OpenCall): Binding[] {
  const { start, end } = named;
  const [first, ...others] = [named, ...hiddenBy(named).map((hidden) => ({ ...hidden, start, end }))];
  const canTakeMore = ({ meaning }: Binding) => formsOf(meaning).some(({ most }) => most > commas);
  const possible = [first, ...others.filter(({ meaning }) => isFunction(meaning))].filter(canTakeMore);
  if (!isFunction(first.meaning) || !possible.length) {
    return [first];
  }
  const isMeant = ({ meaning }: Binding) =>
    !!asWritten?.arguments && isFunction(meaning) && identity(asWritten) === identity({ meaning, type: UNKNOWN });
  return possible.toSorted((a, b) => Number(isMeant(b)) - Number(isMeant(a)));
}

function writtenSignature(meaning: Meaning, call: OpenCall, reader: CallReader): Written | undefined {
  switch (meaning.is) {
    case 'function':
      return ownSignature(meaning.function, call);
    case 'platform function':
      return platformSignature(meaning.function, call, reader);
    default:
      return undefined;
  }
}

const ownSignature = ({ name, returns, parameters }: FunctionDeclaration, call: OpenCall): Written => ({
  name,
  returns,
  active: call.commas,
  parameters: parameters.map((parameter) => ({
    text: `${parameter.byReference ? 'VAR ' : ''}${asWrittenInCode(parameter.name)} : ${parameter.type}`,
    note: parameter.byReference ? BY_REFERENCE : undefined,
  })),
});

function platformSignature(called: PlatformFunction, call: OpenCall, reader: CallReader): Written {
  const { params, returns } = fittingForm(called, call.commas);
  const repeated = params.findIndex((parameter) => parameter.repeats);
  const parameters = params.map((parameter) => ({
    text: platformParameter(parameter),
    note: parameter.byRef ? BY_REFERENCE : undefined,
  }));
  const written = { name: called.name, returns: returns?.type ?? '' };
  const format = FORMATTING.has(called.name) && repeated > 0 ? reader.format(call) : undefined;
  if (format) {
    const values = formatParameters(format);
    return { ...written, active: call.commas, parameters: [...parameters.slice(0, repeated), ...values] };
  }
  const active = repeated >= 0 ? Math.min(call.commas, repeated) : call.commas;
  return { ...written, active, parameters };
}

/** The first form that takes so many arguments. */
const fittingForm = ({ signatures }: PlatformFunction, commas: number) =>
  signatures.find(({ params }) => params.length > commas || params.some((parameter) => parameter.repeats)) ??
  signatures[0];

function platformParameter({ name, type, byRef, repeats, optional }: PlatformParameter): string {
  const typed = type && type !== 'Any' ? ` : ${type}` : '';
  const text = `${byRef ? 'VAR ' : ''}${name}${typed}${repeats ? ', …' : ''}`;
  return optional ? `[${text}]` : text;
}

/** One parameter for each placeholder of the text. */
function formatParameters({ text, note }: Format): Signature['parameters'] {
  const notes = placeholderNotes(note);
  return Array.from({ length: highestPlaceholder(text) }, (_, i) => {
    const meaning = notes.get(i + 1);
    return { text: `%${i + 1}${meaning === undefined ? '' : ` = ${meaning}`}`, note: text };
  });
}

/** CRONUS goes up to `%12`; `%20` is more likely a blank in an address. */
const PLACEHOLDER = /%(1\d|\d)/g;
/** `%1 = Name`, `%1: Name`, `%1-Name`, up to the next one. */
const PLACEHOLDER_NOTE = /%(1\d|\d)\s*[=:-]\s*(.*?)(?=[\s,;.]*(?:%1?\d\s*[=:-]|$))/g;

const highestPlaceholder = (text: string): number =>
  [...text.matchAll(PLACEHOLDER)].reduce((highest, [, number]) => Math.max(highest, Number(number)), 0);

/** What a translator's note says of each placeholder, in the three forms that can be read (DCL-016). */
export function placeholderNotes(note: string): Map<number, string> {
  const found = new Map<number, string>();
  for (const [, number, written] of note.matchAll(PLACEHOLDER_NOTE)) {
    const meaning = written.trim();
    if (meaning) {
      found.set(Number(number), meaning);
    }
  }
  return found;
}

/** Reads the code before the cursor, never what follows. */
class CallReader {
  private readonly doc: CalDocument;
  private readonly text: string;
  private readonly workspace: Workspace;
  private readonly code: { place: Placed; scope: Scope };

  constructor(doc: CalDocument, text: string, workspace: Workspace, code: { place: Placed; scope: Scope }) {
    this.doc = doc;
    this.text = text;
    this.workspace = workspace;
    this.code = code;
  }

  /** Which arguments follow is not known yet. */
  meaningAt({ start, end }: Token): Binding | undefined {
    const text = this.text.slice(0, end);
    const binder = new Binder(this.workspace, text, this.code.scope, start);
    binder.code({ node: new Parser(text).fragment(this.code.place.node.kind), start: 0 });
    return binder.found.findLast((name) => name.start === start);
  }

  /** The format, when it stands there or is a text constant. */
  format({ firstArgument, commas }: OpenCall): Format | undefined {
    if (firstArgument.length !== 1) {
      return undefined;
    }
    const [argument] = firstArgument;
    if (argument.kind === SyntaxKind.String) {
      return commas ? { text: this.text.slice(argument.start, argument.end), note: '' } : undefined;
    }
    const meaning = this.meaningAt(argument)?.meaning;
    const constant = meaning?.is === 'variable' ? meaning.variable.constant : undefined;
    if (!constant) {
      return undefined;
    }
    const texts = textConstant(this.doc, constant);
    const shown = shownText(texts);
    return shown && { text: shown.text, note: translatorNote(texts) };
  }
}
