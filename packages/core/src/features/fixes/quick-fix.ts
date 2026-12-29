import type { CalDocument, Edit, Placed } from '../../document/document.ts';
import { endOf, firstOfKind, pathTo } from '../../document/place-queries.ts';
import type { Binding, Workspace } from '../../meaning/binding/binding.ts';
import { Meanings } from '../../meaning/meanings.ts';
import { ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { problemInCode } from '../checks/semantic-problems.ts';
import { typeProblems } from '../checks/type-problems.ts';

/** A small change that repairs something, and changes only what it must (F-REF-3, FMT-060). */
export interface QuickFix {
  title: string;
  edits: Edit[];
  /** Nobody would choose another one. */
  isPreferred?: true;
}

const ROUTINES = new Set<number>([SyntaxKind.Function, SyntaxKind.EventHandler, SyntaxKind.TriggerBody]);

/** A text, what its names mean, and the other objects. */
export class FixContext {
  readonly doc: CalDocument;
  readonly meanings: Meanings;
  readonly workspace: Workspace;

  constructor(doc: CalDocument, meanings: Meanings, workspace: Workspace) {
    this.doc = doc;
    this.meanings = meanings;
    this.workspace = workspace;
  }

  /** The function or trigger around a place. */
  routineAt(offset: number): Placed | undefined {
    return pathTo(this.doc, offset + 1).findLast(({ node }) => ROUTINES.has(node.kind));
  }

  namesIn(place: Placed): Binding[] {
    return [...this.meanings.between(place.start, endOf(place))];
  }

  typesIn(place: Placed): ExpressionTypes {
    return new ExpressionTypes(this.doc.text, this.namesIn(place));
  }

  /** Does the function around `offset` have no more problems of any kind afterwards, and `fewer` of this one (D9)? */
  isRepairedBy(edits: Edit[], offset: number, { code, fewer }: { code?: string; fewer: number }): boolean {
    const before = this.problemsAround(offset);
    const doc = this.doc.changed(edits);
    const after = new FixContext(doc, new Meanings(doc, this.workspace), this.workspace).problemsAround(offset);
    return [...after.keys(), ...(code ? [code] : [])].every((key) => {
      const allowed = (before.get(key) ?? 0) - (key === code ? fewer : 0);
      return (after.get(key) ?? 0) <= allowed;
    });
  }

  /** How many there are of each kind, those too that are only measured and not shown. */
  private problemsAround(offset: number): Map<string, number> {
    const routine = this.routineAt(offset);
    const counts = new Map<string, number>();
    for (const code of routine ? this.problemsIn(routine) : []) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return counts;
  }

  private *problemsIn(routine: Placed): Generator<string> {
    if (routine.node.hasProblem) {
      yield 'syntax';
    }
    const names = this.namesIn(routine);
    const block = firstOfKind(routine, SyntaxKind.Block);
    for (const name of names) {
      const isInCode = block !== undefined && name.start >= block.start; // attributes and headers call nothing
      const code = name.repeats ? 'duplicate-name' : isInCode && problemInCode(name);
      if (code) {
        yield code;
      }
      if (isInCode && isValue(name) && this.isStatement(name)) {
        yield 'value-as-statement';
      }
    }
    for (const { code } of typeProblems(routine, new ExpressionTypes(this.doc.text, names))) {
      yield code;
    }
  }

  private isStatement({ start, end }: Binding): boolean {
    const statement = pathTo(this.doc, start + 1).findLast(({ node }) => node.kind === SyntaxKind.Call);
    return statement !== undefined && endOf(partsOf(statement)[0]) === end;
  }
}

const isValue = ({ meaning }: Binding) => meaning.is === 'variable' || meaning.is === 'field';
