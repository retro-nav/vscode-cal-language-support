import { unquoted } from '../../declarations/declarations.ts';
import { CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { childrenOfKind, firstOfKind, solidChildrenOf } from '../../document/place-queries.ts';

/** `CalcFormula` and `TableRelation` in words that need no knowledge of their grammar (F-HOV-2). Each line is one sentence. */
export function formulaInWords(property: 'CalcFormula' | 'TableRelation', value: string): string[] {
  const doc = new CalDocument(
    `OBJECT Table 1 x\n{\n  FIELDS\n  {\n    { 1 ; ;x ;Code10 ;${property}=${value} }\n  }\n}\n`,
  );
  const root = { node: doc.root, start: 0 };
  const place = findKind(root, property === 'CalcFormula' ? SyntaxKind.CalcFormula : SyntaxKind.TableRelation);
  if (!place || doc.problems().length) {
    return [];
  }
  return property === 'CalcFormula' ? calcFormula(doc, place) : tableRelation(doc, place);
}

function findKind(place: Placed, kind: number): Placed | undefined {
  if (place.node.kind === kind) {
    return place;
  }
  for (const child of childrenOf(place)) {
    const found = findKind(child, kind);
    if (found) {
      return found;
    }
  }
  return undefined;
}

function calcFormula(doc: CalDocument, formula: Placed): string[] {
  const method = firstOfKind(formula, SyntaxKind.Word);
  const target = firstOfKind(formula, SyntaxKind.RelationTarget);
  if (!method || !target) {
    return [];
  }
  const isNegative = solidChildrenOf(formula)[0].node.kind === SyntaxKind.Minus;
  const { table, value, where } = targetInWords(doc, target);
  const result = methodInWords(doc.slice(method), value, table);
  return [`${result}${where}${isNegative ? ' (with the opposite sign)' : ''}`];
}
function methodInWords(method: string, value: string, table: string): string {
  switch (method.toLowerCase()) {
    case 'sum':
      return `Sum of ${value}`;
    case 'average':
      return `Average of ${value}`;
    case 'min':
      return `Smallest ${value}`;
    case 'max':
      return `Largest ${value}`;
    case 'lookup':
      return `${value}, of the first record found`;
    case 'count':
      return `Number of records in ${table}`;
    case 'exist':
      return `Yes if there is a record in ${table}`;
    default:
      return value;
  }
}

function tableRelation(doc: CalDocument, relation: Placed): string[] {
  const lines: string[] = [];
  let conditions: string[] = [];
  for (const part of childrenOf(relation)) {
    if (part.node.kind === SyntaxKind.Filter) {
      conditions.push(filterInWords(doc, part));
    } else if (part.node.kind === SyntaxKind.RelationTarget) {
      const { value, where } = targetInWords(doc, part);
      lines.push(`${value}${where}${conditionInWords(conditions, lines.length === 0)}`);
      conditions = [];
    }
  }
  return lines;
}
function conditionInWords(conditions: string[], isFirst: boolean): string {
  if (conditions.length) {
    return ` — if ${conditions.join(', ')}`;
  }
  return isFirst ? '' : ' — otherwise';
}

/** `value` is the field with its table, or the table alone. */
function targetInWords(doc: CalDocument, target: Placed): { table: string; value: string; where: string } {
  const table = nameOf(doc, firstOfKind(target, SyntaxKind.TableReference));
  const field = firstOfKind(target, SyntaxKind.FieldReference);
  const filters = childrenOfKind(target, SyntaxKind.Filter).map((filter) => filterInWords(doc, filter));
  const fieldName = field ? nameOf(doc, field) : '';
  return {
    table,
    value: fieldName ? `${fieldName} in ${table}` : table,
    where: filters.length ? `, where ${filters.join(', ')}` : '',
  };
}

function filterInWords(doc: CalDocument, filter: Placed): string {
  const field = nameOf(doc, solidChildrenOf(filter)[0]);
  const [word, modifier] = childrenOfKind(filter, SyntaxKind.Word).map((place) => doc.slice(place).toUpperCase());
  if (word === 'FIELD') {
    const other = nameOf(doc, childrenOfKind(filter, SyntaxKind.FieldReference)[1]);
    if (modifier === 'UPPERLIMIT') {
      return `${field} up to the upper limit of this record's ${other}`; // PRP-017
    }
    return `${field} = ${modifier === 'FILTER' ? 'the filter in ' : ''}this record's ${other}`;
  }
  const text = firstOfKind(filter, SyntaxKind.Text);
  const value = text ? doc.slice(text).trim() : '';
  return word === 'CONST' ? `${field} is ${value || 'empty'}` : `${field} matches ${value || "''"}`;
}

const nameOf = (doc: CalDocument, place: Placed | undefined): string =>
  place ? unquoted(doc.slice(place).trim()) : '?';
