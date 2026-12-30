import { textConstant } from '../../declarations/constant.ts';
import type { FunctionDeclaration } from '../../declarations/declarations.ts';
import { unquoted } from '../../declarations/names.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { covers, endOf } from '../../document/place-queries.ts';
import type { Binding, Meaning } from '../../meaning/binding/binding.ts';
import { hiddenBy, unproven } from '../../meaning/binding/call-forms.ts';
import type { Meanings, Piece } from '../../meaning/meanings.ts';
import { isLayout } from '../../meaning/scopes/object-sections.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';
import type { Routines } from './routines.ts';
import { isRunByPlatform } from './run-by-platform.ts';

export type UnusedMemberCode = 'unused-global' | 'unused-local-function';

/** A global variable or local function: nothing outside of its object can name it. */
interface Member {
  code: UnusedMemberCode;
  /** Where its declaration names it. That tells it from every other one. */
  start: number;
  end: number;
  /** In small letters. */
  name: string;
  object: Placed;
  /** A function; what stands in it is no use of it. */
  body?: Placed;
}

/** By the first word of their names, so that every token is looked at only once. */
type MembersByWord = Map<string, Member[]>;

/** Prose, where a name means nothing. */
const PROSE = new Set<number>([
  SyntaxKind.LineComment,
  SyntaxKind.BlockComment,
  SyntaxKind.DocumentationTrigger,
  SyntaxKind.LanguageList,
]);

/** The most frequent tokens, and none of them holds a name. */
const SIGNS = new Set<number>([
  SyntaxKind.Whitespace,
  SyntaxKind.Dot,
  SyntaxKind.Comma,
  SyntaxKind.Semicolon,
  SyntaxKind.LParen,
  SyntaxKind.RParen,
]);

/**
 * Global variables and local functions that nothing in their object names (SEM-093, SEM-094). What was already read of the document tells
 * most of them; for the rest every place is looked at that spells the name, and in doubt it is a use (RES-033).
 */
export class UnusedMembers {
  private readonly doc: CalDocument;
  private readonly routines: Routines;
  private readonly members: Member[] = [];
  private readonly used = new Set<number>();
  /** Subscribers of an event with `GlobalVarAccess` may name the variables of these (DCL-042). */
  private readonly opened = new Set<Placed>();

  constructor(doc: CalDocument, routines: Routines) {
    this.doc = doc;
    this.routines = routines;
  }

  /** Every piece of the document has to come here before `problems` is asked. */
  add({ declared, code }: Piece) {
    for (const name of declared) {
      const member = name.declares ? this.memberOf(name) : undefined;
      if (member) {
        this.members.push(member);
      }
    }
    for (const { names } of code) {
      for (const name of names) {
        this.markUsed(name.meaning, name.start);
        // Nobody has shown which one is meant when a variable and a function share a name (OQ-24).
        for (const { meaning } of name.reason === 'global' ? hiddenBy(name) : []) {
          this.markUsed(meaning, name.start);
        }
      }
    }
  }

  /** Between two steps the caller may do something else, or stop. */
  *problems(meanings: Meanings): Generator<CodeProblem<UnusedMemberCode>[]> {
    const byObject = new Map<Placed, MembersByWord>();
    for (const member of this.unused()) {
      const members = byObject.get(member.object) ?? new Map<string, Member[]>();
      byObject.set(member.object, members);
      const word = member.name.match(FIRST_WORD)?.[0] ?? '';
      members.set(word, [...(members.get(word) ?? []), member]);
    }
    // Text that stands outside of every object, as behind a brace too many, may belong to any of them.
    const hasStrayText = this.doc.root.children?.some(({ kind }) => kind === SyntaxKind.NotUnderstood);
    if (!byObject.size || hasStrayText) {
      return;
    }
    const known = new Map<number, Binding>();
    for (const { names } of meanings.all()) {
      for (const binding of names) {
        known.set(binding.start, binding);
      }
      yield [];
    }
    for (const [object, members] of byObject) {
      for (const part of this.partsOf(object)) {
        this.look(part, members, known);
        yield [];
      }
    }
    yield this.unused().map(({ code, start, end }) => ({ code, start, end }));
  }

  private unused(): Member[] {
    return this.members.filter(
      ({ start, code, object }) => !this.used.has(start) && !(code === 'unused-global' && this.opened.has(object)),
    );
  }

  private memberOf({ meaning, start, end, repeats }: Binding): Member | undefined {
    const isGlobal = meaning.is === 'variable' && meaning.variable.scope === 'global';
    if (!isGlobal && meaning.is !== 'function') {
      return undefined;
    }
    const object = this.routines.objectAround(start);
    if (!object || object.node.hasProblem) {
      return undefined;
    }
    if (meaning.is === 'function' && meaning.function.publishes?.globals) {
      this.opened.add(object);
    }
    if (repeats) {
      return undefined;
    }
    const name = foldCase(unquoted(this.doc.text.slice(start, end)));
    if (meaning.is !== 'function') {
      return { code: 'unused-global', start, end, name, object };
    }
    const body = this.routines.around(start)?.place;
    return body && isOnlyForItsObject(meaning.function) && !isRunByPlatform(this.doc, { place: body, object })
      ? { code: 'unused-local-function', start, end, name, object, body }
      : undefined;
  }

  private markUsed(meaning: Meaning, from: number) {
    if (meaning.is === 'variable') {
      this.used.add(meaning.variable.at);
    } else if (meaning.is === 'function' && meaning.function.local) {
      const body = this.routines.around(meaning.function.at)?.place;
      if (!body || !covers(body, from)) {
        this.used.add(meaning.function.at);
      }
    }
  }

  /** The entries, properties and functions of an object, so that no step takes long. */
  private partsOf(object: Placed): Placed[] {
    return childrenOf(object)
      .filter((section) => !isLayout(this.doc, section))
      .flatMap((section) => (section.node.children ? childrenOf(section) : [section]));
  }

  /** Marks everything as used whose name stands here and may mean it. */
  private look(part: Placed, members: MembersByWord, known: ReadonlyMap<number, Binding>) {
    const waiting = [part];
    for (let place = waiting.pop(); place; place = waiting.pop()) {
      const { kind, children } = place.node;
      if (PROSE.has(kind)) {
        continue;
      }
      if (kind === SyntaxKind.TextConst) {
        this.lookAtConstant(place, members);
      } else if (children) {
        waiting.push(...childrenOf(place));
      } else if (!SIGNS.has(kind)) {
        this.lookAtToken(place, members, known.get(place.start));
      }
    }
  }

  /** A button of a notification may name its function in one language of a constant (DCL-032). */
  private lookAtConstant(constant: Placed, members: MembersByWord) {
    for (const { text } of textConstant(this.doc, constant)) {
      const named = foldCase(text);
      for (const member of members.get(named.match(FIRST_WORD)?.[0] ?? '') ?? []) {
        if (member.code === 'unused-local-function' && member.name === named && !isPartOf(member, constant)) {
          this.used.add(member.start);
        }
      }
    }
  }

  private lookAtToken(token: Placed, members: MembersByWord, binding: Binding | undefined) {
    if (binding && binding.end >= endOf(token) && !isDoubtful(binding)) {
      return;
    }
    const text = foldCase(this.doc.slice(token));
    for (const { 0: word, index } of text.matchAll(WORDS)) {
      for (const member of members.get(word) ?? []) {
        const at = index - member.name.indexOf(word);
        if (!this.used.has(member.start) && !isPartOf(member, token) && names(member, { token, text, at })) {
          this.used.add(member.start);
        }
      }
    }
  }
}

/** Does the name of this member stand at this place of a token? */
function names({ code, name }: Member, { token, text, at }: { token: Placed; text: string; at: number }): boolean {
  if (token.node.kind === SyntaxKind.String) {
    // A button of a notification names its function in a text (DCL-032).
    return code === 'unused-local-function' && text.includes(`'${name}'`);
  }
  return text.startsWith(name, at) && isWholeWord(text, at, name.length);
}

/** Its own declaration, and what stands in it, are no use of it. */
const isPartOf = ({ start, end, body }: Member, token: Placed) =>
  (token.start >= start && token.start < end) || (body !== undefined && covers(body, token.start));

const isOnlyForItsObject = ({ local, parameters }: FunctionDeclaration) =>
  local && !parameters.some(({ type }) => foldCase(type) === 'notification');

/** What is certainly the member itself was marked before; so only a meaning that is not settled leaves room for it. */
function isDoubtful(binding: Binding): boolean {
  const { meaning, unsure, declares } = binding;
  return !declares && (meaning.is === 'unknown' || unsure !== undefined || unproven(binding));
}

const WORDS = /[\p{L}\p{N}_]+/gu;
const FIRST_WORD = /[\p{L}\p{N}_]+/u;
const LETTER = /[\p{L}\p{N}_]/u;
const isWholeWord = (text: string, at: number, length: number) =>
  !LETTER.test(text[at - 1] ?? '') && !LETTER.test(text[at + length] ?? '');
