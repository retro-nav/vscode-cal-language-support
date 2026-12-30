import type { FunctionDeclaration } from '../../declarations/declarations.ts';
import { unquoted } from '../../declarations/names.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { childrenOfKind, covers, firstOfKind, pathTo } from '../../document/place-queries.ts';
import type { Binding, Meaning } from '../../meaning/binding/binding.ts';
import { unproven } from '../../meaning/binding/call-forms.ts';
import type { Meanings, Piece } from '../../meaning/meanings.ts';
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

/** Images of layouts, which can name columns and labels, but nothing that is declared in code (OBJ-034). */
const LAYOUTS = new Set(['RDLDATA', 'WORDLAYOUT']);
/** Prose, where a name means nothing. */
const PROSE = new Set<number>([
  SyntaxKind.LineComment,
  SyntaxKind.BlockComment,
  SyntaxKind.DocumentationTrigger,
  SyntaxKind.TextConst,
  SyntaxKind.LanguageList,
]);

/**
 * Global variables and local functions that nothing in their object names (SEM-093, SEM-094). What was already read of the document tells
 * most of them; for the rest every place is looked at that spells the name, and in doubt it is a use (RES-033).
 */
export class UnusedMembers {
  private readonly doc: CalDocument;
  private readonly routines: Routines;
  private readonly objects: Placed[];
  private readonly members: Member[] = [];
  private readonly used = new Set<number>();
  /** Subscribers of an event with `GlobalVarAccess` may name the variables of these (DCL-042). */
  private readonly opened = new Set<Placed>();

  constructor(doc: CalDocument, routines: Routines) {
    this.doc = doc;
    this.routines = routines;
    this.objects = childrenOfKind({ node: doc.root, start: 0 }, SyntaxKind.ObjectDecl).filter(
      ({ node }) => !node.hasProblem,
    );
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
      for (const { meaning, start } of names) {
        this.markUsed(meaning, start);
      }
    }
  }

  /** Between two steps the caller may do something else, or stop. */
  *problems(meanings: Meanings): Generator<CodeProblem<UnusedMemberCode>[]> {
    const names = new Set(this.unused().map(({ name }) => name));
    if (!names.size) {
      return;
    }
    const known = new Map<number, Binding>();
    for (const bindings of meanings.spelled([...names])) {
      for (const binding of bindings) {
        known.set(binding.start, binding);
      }
      yield [];
    }
    for (const object of this.objects) {
      for (const part of this.partsOf(object)) {
        this.look(part, object, known);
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
    const object = this.objects.find((place) => covers(place, start));
    if (!object || repeats) {
      return undefined;
    }
    const name = foldCase(unquoted(this.doc.text.slice(start, end)));
    if (meaning.is === 'variable' && meaning.variable.scope === 'global') {
      return { code: 'unused-global', start, end, name, object };
    }
    if (meaning.is !== 'function') {
      return undefined;
    }
    if (meaning.function.publishes?.globals) {
      this.opened.add(object);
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
      .filter((section) => {
        const name = firstOfKind(section, SyntaxKind.SectionName);
        return !name || !LAYOUTS.has(this.doc.slice(name));
      })
      .flatMap((section) => (section.node.children ? childrenOf(section) : [section]));
  }

  /** Marks everything as used whose name stands here and may mean it. */
  private look(part: Placed, object: Placed, known: ReadonlyMap<number, Binding>) {
    const wanted = this.unused().filter((member) => member.object === object);
    const written = this.doc.slice(part);
    const folded = foldCase(written);
    // A few letters become two in small letters; then no place in one text is that of the other.
    const text = folded.length === written.length ? folded : written;
    for (const member of wanted) {
      for (let at = text.indexOf(member.name); at >= 0; at = text.indexOf(member.name, at + 1)) {
        const start = part.start + at;
        if (isWholeWord(text, at, member.name.length) && this.mayMean(member, start, known)) {
          this.used.add(member.start);
          break;
        }
      }
    }
  }

  private mayMean(member: Member, start: number, known: ReadonlyMap<number, Binding>): boolean {
    const isItself = start >= member.start && start < member.end;
    if (isItself || (member.body && covers(member.body, start))) {
      return false;
    }
    const binding = known.get(start) ?? known.get(start - 1); // the name may stand in quotes
    return binding ? isDoubtful(binding) : this.mayBeName(member, start);
  }

  /** At a place that nobody has read as a name. */
  private mayBeName({ code, name }: Member, start: number): boolean {
    const path = pathTo(this.doc, start + 1);
    if (path.some(({ node }) => PROSE.has(node.kind))) {
      return false;
    }
    const leaf = path[path.length - 1];
    if (leaf.node.kind !== SyntaxKind.String) {
      return true;
    }
    // A button of a notification names its function in a text (DCL-032).
    return code === 'unused-local-function' && foldCase(this.doc.slice(leaf)) === `'${name}'`;
  }
}

const isOnlyForItsObject = ({ local, parameters }: FunctionDeclaration) =>
  local && !parameters.some(({ type }) => foldCase(type) === 'notification');

/** What is certainly the member itself was marked before; so only a meaning that is not settled leaves room for it. */
function isDoubtful(binding: Binding): boolean {
  const { meaning, unsure, declares } = binding;
  return !declares && (meaning.is === 'unknown' || unsure !== undefined || unproven(binding));
}

const LETTER = /[\p{L}\p{N}_]/u;
const isWholeWord = (text: string, at: number, length: number) =>
  !LETTER.test(text[at - 1] ?? '') && !LETTER.test(text[at + length] ?? '');
