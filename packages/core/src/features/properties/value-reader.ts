import type { Workspace } from '../../meaning/binding/binding.ts';
import { type ObjectDeclaration, declarations } from '../../declarations/declarations.ts';
import { CalDocument } from '../../document/document.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { type Skeleton, objectSkeleton } from './object-skeleton.ts';
import { covers, endOf, firstOfKind, pathTo } from '../../document/place-queries.ts';
import type { PropertyValueAt } from './property-position.ts';
import { units } from '../../meaning/scopes/scopes.ts';
import { matchLength } from '../../text/text-match.ts';
import { balanced } from './value-text.ts';
import { ValueBinder, type Wanted } from '../../meaning/binding/values.ts';

/** What the binder says could stand at a place. */
export interface ReadOffer {
  fields?: ObjectDeclaration;
  objects?: string;
  options?: string[];
  records?: string[];
  unseen?: true;
}

const LONGEST_REST = 200;
const SIGN_ALONE = /^[=,;:.(){}[\]]$/;

/**
 * Reads a property value in a small copy of its object, so that the same functions as everywhere say what a name could be (Q-COR-5).
 * The open document is never touched: editing one changes its tree in place.
 */
export class ValueReader {
  private readonly doc: CalDocument;
  private readonly at: PropertyValueAt;
  private readonly workspace: Workspace;
  private readonly declared: ObjectDeclaration;
  private readonly skeleton: Skeleton;
  private written?: { copy: CalDocument; shift: number };

  constructor(doc: CalDocument, at: PropertyValueAt, workspace: Workspace, declared: ObjectDeclaration) {
    this.doc = doc;
    this.at = at;
    this.workspace = workspace;
    this.declared = declared;
    this.skeleton = objectSkeleton(doc, at.object, at.place);
  }

  /** What a name could be that stands between `head` and `ending`. */
  offerBetween(head: string, ending: string): ReadOffer | undefined {
    const { before, after } = this.skeleton;
    const wanted: Wanted = { at: before.length + head.length };
    const copy = new CalDocument(`${before}${head}x${ending}${after}`);
    let records: string[] = [];
    for (const unit of this.unitsAround(copy, wanted.at)) {
      if ('sides' in unit) {
        new ValueBinder({
          workspace: this.workspace,
          text: copy.text,
          property: unit.property,
          sides: unit.sides,
          wanted,
        }).bind(unit.place);
        records = [...unit.sides.records.values()].map((record) => record.name);
      }
    }
    return wanted.offer && { ...wanted.offer, records: wanted.offer.records && records };
  }
  private unitsAround(copy: CalDocument, offset: number) {
    const object = firstOfKind({ node: copy.root, start: 0 }, SyntaxKind.ObjectDecl);
    if (!object) {
      return [];
    }
    const declared = this.declared.type === 'Table' ? this.declared : declarations(copy)[0];
    const all = units(copy, object, declared, this.workspace);
    const inRoutines = all.routines
      .filter((routine) => covers(routine.place, offset))
      .flatMap((routine) => routine.read().units);
    return [...all.units, ...inRoutines].filter((unit) => covers(unit.place, offset));
  }

  sourceBetween(start: number, end: number): string {
    return this.doc.text.slice(start, end);
  }

  /** Where the text begins in which `offset` lies: the signs in a filter end no text. */
  textStart(offset: number): number {
    const leaf = this.leafAt(offset);
    return leaf?.kind === SyntaxKind.Text && leaf.start < offset ? leaf.start : offset;
  }

  /** Where the name ends that begins at `offset`: names hold blanks, dots and parentheses, so only the parser knows. */
  nameEnd(offset: number, cursor: number): number {
    const leaf = this.leafAt(offset);
    const name = leaf?.start === offset ? balanced(leaf.text).trimEnd() : '';
    const end = offset + name.length;
    const isClosed = !name.startsWith('"') || (name.length > 1 && name.endsWith('"'));
    if (name && end >= cursor && isClosed && !/[\r\n]/.test(name)) {
      return end;
    }
    return cursor + matchLength(/^[\p{L}\p{N}_]*/u, this.doc.text.slice(cursor, cursor + LONGEST_REST));
  }

  private leafAt(offset: number): { kind: number; start: number; text: string } | undefined {
    this.written ??= this.valueAsWritten();
    const { copy, shift } = this.written;
    const path = pathTo(copy, offset + shift + 1);
    const leaf = path[path.length - 1];
    const text = copy.slice(leaf);
    if (leaf.node.children || isTrivia(leaf.node.kind) || SIGN_ALONE.test(text)) {
      return undefined;
    }
    return { kind: leaf.node.kind, start: leaf.start - shift, text };
  }
  private valueAsWritten() {
    const { place, start } = this.at;
    const { before, after } = this.skeleton;
    // Always with its semicolon: without one, brackets are read as part of names.
    const value = this.doc.text.slice(start, endOf(place)).trimEnd().replace(/;$/, '');
    return { copy: new CalDocument(`${before}${value}${after}`), shift: before.length - start };
  }
}
