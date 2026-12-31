import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { endOf, firstOfKind } from '../../document/place-queries.ts';
import { foldCase } from '../../text/fold-case.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { objectIdentity } from '../checks/object-properties.ts';
import type { CodeProblem } from '../checks/code-problem.ts';
import { OBJECT_TYPES } from '../../declarations/object-declaration.ts';
import { routineName } from '../structure/routine-name.ts';

/** By what a finding is known again after lines were moved and files renamed (F-RUL-4). Two of the same kind have the same. */
export interface FindingKey {
  /** `Codeunit 80` */
  object: string;
  /** What it stands in, from the outside to the inside: `fields 5 / onvalidate`, `post`, or nothing. */
  place: string;
  code: string;
  /** The code that is marked, without blanks, comments and case; for some findings what the message says about it. */
  text: string;
}

/** The same for equal keys only. Fingerprints in reports are made of it, so it must not change. */
export const keyText = ({ object, place, code, text }: FindingKey) => JSON.stringify([object, place, code, text]);

/** Of longer code the beginning is enough: dead code should not count as new because somebody touched its end. */
const LONGEST_TEXT = 100;
/** Before its blanks are joined. */
const LONGEST_COMMENT = 1000;
const NO_OBJECT = '';
/** They mark a language or a whole text, which may have several mistakes: what the message says tells them apart. */
const TOLD_BY_DETAILS = new Set(['placeholders-differ', 'placeholder-without-value']);
/** What is marked is another language, and that changes when somebody adds one. */
const TOLD_BY_DETAILS_ALONE = new Set(['missing-translation']);

/** Gives the findings of one document their keys. There may be thousands, so the way to a place is not searched twice. */
export class FindingKeys {
  private readonly doc: CalDocument;
  private readonly root: Placed;
  private readonly children = new Map<Placed, Placed[]>();

  constructor(doc: CalDocument) {
    this.doc = doc;
    this.root = { node: doc.root, start: 0 };
  }

  of({ code, start, end, details = [] }: CodeProblem): FindingKey {
    const { doc } = this;
    let object = NO_OBJECT;
    const places: string[] = [];
    let section = '';
    let innermost = this.root;
    for (let place: Placed | undefined = this.root; place; place = this.childAt(place, start)) {
      if (place.node.kind === SyntaxKind.ObjectDecl) {
        object = objectName(doc, place);
      } else if (place.node.kind === SyntaxKind.Section) {
        const name = firstOfKind(place, SyntaxKind.SectionName);
        section = name ? doc.slice(name) : '';
      } else {
        const name = nameOf(doc, place, section);
        if (name) {
          places.push(onOneLine(name));
        }
      }
      if (endOf(place) >= end) {
        innermost = place;
      }
    }
    const said = details.join(' ');
    const marked = TOLD_BY_DETAILS_ALONE.has(code) ? said : this.codeBetween(innermost, start, end);
    const text = TOLD_BY_DETAILS.has(code) ? `${said} ${marked}` : marked;
    return { object, place: places.join(' / '), code, text: onOneLine(text).slice(0, LONGEST_TEXT) };
  }

  /** The object around a place, as keys name it. */
  objectAt(offset: number): string {
    const place = this.childAt(this.root, offset);
    return place?.node.kind === SyntaxKind.ObjectDecl ? objectName(this.doc, place) : NO_OBJECT;
  }

  /** Words are kept apart, everything else stands together: `not rec.findset(true)`. A comment counts only where nothing else is marked. */
  private codeBetween(around: Placed, start: number, end: number): string {
    let code = '';
    for (const token of this.tokensIn(around, start, end)) {
      if (isTrivia(token.node.kind)) {
        continue;
      }
      const text = onOneLine(this.doc.text.slice(Math.max(start, token.start), Math.min(endOf(token), end)));
      code += /\w$/.test(code) && /^\w/.test(text) ? ` ${text}` : text;
      if (code.length >= LONGEST_TEXT) {
        break;
      }
    }
    return code || this.doc.text.slice(start, Math.min(end, start + LONGEST_COMMENT));
  }

  private *tokensIn(place: Placed, start: number, end: number): Generator<Placed> {
    if (!place.node.children) {
      yield place;
      return;
    }
    const children = this.childrenOf(place);
    for (let i = firstEndingBehind(children, start); i < children.length && children[i].start < end; i++) {
      yield* this.tokensIn(children[i], start, end);
    }
  }

  private childAt(place: Placed, offset: number): Placed | undefined {
    const children = this.childrenOf(place);
    return children[firstEndingBehind(children, offset)];
  }

  private childrenOf(place: Placed): Placed[] {
    let children = this.children.get(place);
    if (!children) {
      children = childrenOf(place);
      this.children.set(place, children);
    }
    return children;
  }
}

function firstEndingBehind(places: readonly Placed[], offset: number): number {
  let low = 0;
  let high = places.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (endOf(places[middle]) <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function objectName(doc: CalDocument, object: Placed): string {
  const { type = '', id } = objectIdentity(doc, object);
  const known = OBJECT_TYPES.find((candidate) => foldCase(candidate) === foldCase(type));
  return known && id !== undefined ? `${known} ${id}` : NO_OBJECT;
}

function nameOf(doc: CalDocument, place: Placed, section: string): string {
  const named = (kind: number) => {
    const name = firstOfKind(place, kind);
    return name ? doc.slice(name) : '';
  };
  switch (place.node.kind) {
    case SyntaxKind.Entry:
      return `${section} ${named(SyntaxKind.Column)}`;
    case SyntaxKind.Property:
      return named(SyntaxKind.PropertyName);
    case SyntaxKind.Function:
    case SyntaxKind.EventHandler:
      return routineName(doc, place);
    case SyntaxKind.VarDecl:
      return named(SyntaxKind.QuotedIdent) || named(SyntaxKind.Ident);
    default:
      return '';
  }
}

/** As a key writes names and code. */
export const onOneLine = (text: string) => foldCase(text).trim().replace(/\s+/g, ' ');
