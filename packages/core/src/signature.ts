import { Binder, type Binding, type Workspace } from './binder.ts';
import { inCode } from './completion.ts';
import { textConstant } from './constant.ts';
import { unquoted } from './declarations.ts';
import type { CalDocument } from './document.ts';
import { K } from './kinds.ts';
import { Lexer } from './lexer.ts';
import type { Meanings } from './meanings.ts';
import type { PlatformFunction } from './platform.ts';
import { Parser } from './structure.ts';

/** The call around the cursor (F-SIG-1). */
export interface Signature {
  of: Binding;
  name: string;
  parameters: { text: string; note?: string }[];
  returns: string /** The parameter that is being written; behind the last one when there are too many. */;
  active: number;
}

interface Token {
  kind: number;
  start: number;
  end: number;
}
interface Open {
  /** The name before the bracket. */ name?: Token;
  at: number;
  commas: number;
  first: Token[];
}
/** Words that cannot stand inside brackets: what was open before them was never closed. */
const ENDS = new Set<number>([
  K.Semicolon,
  K.Begin,
  K.End,
  K.Then,
  K.Else,
  K.Do,
  K.Repeat,
  K.Until,
  K.If,
  K.While,
  K.For,
  K.ForEach,
  K.With,
  K.Case,
  K.Of,
  K.To,
  K.DownTo,
  K.Exit,
  K.Assign,
]);

function callAt(text: string): Open | undefined {
  const lexer = new Lexer(text);
  const open: Open[] = [];
  let before: Token | undefined;
  for (lexer.start(); lexer.t !== K.EOF; lexer.scan()) {
    const token = { kind: lexer.t, start: lexer.ts, end: lexer.te };
    const top = open.at(-1);
    const { kind } = token;
    if (kind === K.RParen || kind === K.RBracket) {
      open.pop();
    } else if (kind === K.Comma) {
      if (top) {
        top.commas++;
      }
    } else if (ENDS.has(kind)) {
      open.length = 0;
    } else if (top && !top.commas) {
      top.first.push(token);
    }
    if (kind === K.LParen || kind === K.LBracket) {
      open.push({
        name: kind === K.LParen && (before?.kind === K.Ident || before?.kind === K.QuotedIdent) ? before : undefined,
        at: token.start,
        commas: 0,
        first: [],
      });
    }
    before = token;
  }
  // `F((a + b`: brackets that only group belong to the call around them.
  return open.findLast((o) => o.name);
}

/** The highest `%n` in a text: so many values it takes. CRONUS goes up to `%12`; `%20` is more likely a blank in an address. */
const placeholders = (text: string) =>
  [...text.matchAll(/%(1\d|\d)/g)].reduce((most, m) => Math.max(most, Number(m[1])), 0);
/** What a translator's note says of each placeholder, in the three forms that can be read (DCL-016). */
export function placeholderNotes(note: string): Map<number, string> {
  const found = new Map<number, string>();
  for (const m of note.matchAll(/%(1\d|\d)\s*[=:-]\s*(.*?)(?=[\s,;.]*(?:%1?\d\s*[=:-]|$))/g)) {
    if (m[2].trim()) {
      found.set(Number(m[1]), m[2].trim());
    }
  }
  return found;
}
/** Functions whose first argument is a text with `%1` (F-SIG-2). */
const FORMATS = new Set(['STRSUBSTNO', 'ERROR', 'MESSAGE', 'CONFIRM']);

export function signature(
  doc: CalDocument,
  meanings: Meanings,
  workspace: Workspace,
  offset: number,
): Signature | undefined {
  const code = meanings.codeAt(offset);
  if (!code || offset <= code.place.start) {
    return undefined;
  }
  const text = doc.text.slice(code.place.start, offset);
  const call = callAt(text);
  const name = call?.name;
  if (!call || !name) {
    return undefined;
  }
  /** Every name up to here, read without what follows. */
  const names = (end: number) => {
    const part = text.slice(0, end);
    const binder = new Binder(workspace, part, code.scope);
    binder.code({ node: new Parser(part).fragment(code.place.node.kind), start: 0 });
    return binder.found;
  };
  const of = names(name.end).findLast((b) => b.start === name.start);
  if (!of) {
    return undefined;
  }
  const m = of.meaning;
  const found = { of, name: unquoted(text.slice(name.start, name.end)), active: call.commas };
  if (m.is === 'function') {
    return {
      ...found,
      name: m.function.name,
      returns: m.function.returns,
      parameters: m.function.parameters.map((p) => ({
        text: `${p.byReference ? 'VAR ' : ''}${inCode(p.name)} : ${p.type}`,
        note: p.byReference ? 'By reference: the function can change it.' : undefined,
      })),
    };
  }
  if (m.is !== 'platform function') {
    return undefined;
  }
  const { params, returns } = fitting(m.function, call.commas);
  const repeated = params.findIndex((p) => p.repeats);
  const write = (p: (typeof params)[number]) =>
    `${p.byRef ? 'VAR ' : ''}${p.name}${p.type && p.type !== 'Any' ? ` : ${p.type}` : ''}`;
  let parameters: Signature['parameters'] = params.map((p) => ({
    text: p.optional ? `[${write(p)}${p.repeats ? ', …' : ''}]` : `${write(p)}${p.repeats ? ', …' : ''}`,
    note: p.byRef ? 'By reference: the function can change it.' : undefined,
  }));
  const given = FORMATS.has(m.function.name) && repeated > 0 ? format() : undefined;
  if (given) {
    const notes = placeholderNotes(given.note);
    parameters = [
      ...parameters.slice(0, repeated),
      ...Array.from({ length: placeholders(given.text) }, (_, i) => ({
        text: `%${i + 1}${notes.has(i + 1) ? ` = ${notes.get(i + 1)}` : ''}`,
        note: given.text,
      })),
    ];
  } else if (repeated >= 0) {
    found.active = Math.min(found.active, repeated);
  }
  return { ...found, name: m.function.name, returns: returns?.type ?? '', parameters };

  /** The text that the values go into, when it stands there or is a text constant. */
  function format(): { text: string; note: string } | undefined {
    if (call!.first.length !== 1) {
      return undefined;
    }
    const [t] = call!.first;
    const written = text.slice(t.start, t.end);
    if (t.kind === K.String) {
      return call!.commas ? { text: written, note: '' } : undefined;
    }
    const b = names(t.end).findLast((b) => b.start === t.start);
    const constant = b?.meaning.is === 'variable' ? b.meaning.variable.constant : undefined;
    if (!constant) {
      return undefined;
    }
    const all = textConstant(doc, constant);
    const texts = all.filter((x) => x.language !== '@@@');
    const shown = texts.find((x) => x.language === 'ENU') ?? texts[0];
    return shown && { text: shown.text, note: all.find((x) => x.language === '@@@')?.text ?? '' };
  }
}
/** The first form that takes so many arguments. */
const fitting = (f: PlatformFunction, commas: number) =>
  f.signatures.find((s) => s.params.length > commas || s.params.some((p) => p.repeats)) ?? f.signatures[0];
