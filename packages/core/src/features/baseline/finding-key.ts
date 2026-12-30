import type { CalDocument, Placed } from '../../document/document.ts';
import { endOf, firstOfKind } from '../../document/place-queries.ts';
import { childAt } from '../../document/tree.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { objectIdentity } from '../checks/object-properties.ts';
import type { CodeProblem } from '../checks/code-problem.ts';
import { OBJECT_TYPES } from '../rules/rule-file.ts';
import { routineName } from '../structure/routine-name.ts';

/** By what a finding is known again after lines were moved and files renamed (F-RUL-4). Two of the same kind have the same. */
export interface FindingKey {
  /** `Codeunit 80` */
  object: string;
  /** What it stands in, from the outside to the inside: `fields 5 / onvalidate`, `post`, or nothing. */
  place: string;
  code: string;
  /** The code that is marked, without blanks, comments and case. */
  text: string;
}

/** Of longer code the beginning is enough: dead code should not count as new because somebody touched its end. */
const LONGEST_TEXT = 100;
const NO_OBJECT = '';

export function findingKey(doc: CalDocument, { code, start, end }: CodeProblem): FindingKey {
  let object = NO_OBJECT;
  const places: string[] = [];
  let section = '';
  let place: Placed | undefined = { node: doc.root, start: 0 };
  while (place) {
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
    place = childAt(place, start);
  }
  return { object, place: places.join(' / '), code, text: codeBetween(doc, start, end) };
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

const onOneLine = (text: string) => foldCase(text).trim().replace(/\s+/g, ' ');

/** Words are kept apart, everything else stands together: `not rec.findset(true)` */
function codeBetween(doc: CalDocument, start: number, end: number): string {
  let code = '';
  for (let at = start; at < end && code.length <= LONGEST_TEXT; ) {
    const token = tokenAt(doc, at);
    if (!token) {
      break;
    }
    if (!isTrivia(token.node.kind)) {
      const text = onOneLine(doc.text.slice(at, Math.min(endOf(token), end)));
      code += /\w$/.test(code) && /^\w/.test(text) ? ` ${text}` : text;
    }
    at = endOf(token);
  }
  return code.slice(0, LONGEST_TEXT);
}

function tokenAt(doc: CalDocument, offset: number): Placed | undefined {
  let place: Placed | undefined = { node: doc.root, start: 0 };
  while (place?.node.children) {
    place = childAt(place, offset);
  }
  return place;
}
