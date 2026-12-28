import { unquoted } from './declarations.ts';
import { CalDocument, type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';

/** `CalcFormula` and `TableRelation` in words that need no knowledge of their grammar (F-HOV-2). Each line is one sentence. */
export function formulaInWords(property: 'CalcFormula' | 'TableRelation', value: string): string[] {
  const doc = new CalDocument(
    `OBJECT Table 1 x\n{\n  FIELDS\n  {\n    { 1 ; ;x ;Code10 ;${property}=${value} }\n  }\n}\n`,
  );
  const wanted = property === 'CalcFormula' ? K.CalcFormula : K.TableRelation;
  const find = (p: Placed): Placed | undefined => {
    if (p.node.kind === wanted) {
      return p;
    }
    if (p.node.children) {
      for (const c of childrenOf(p)) {
        const f = find(c);
        if (f) {
          return f;
        }
      }
    }
    return undefined;
  };
  const root = find({ node: doc.root, start: 0 });
  if (!root || doc.problems().length) {
    return [];
  }
  const name = (p: Placed) => unquoted(doc.slice(p).trim());
  const solid = (p: Placed) => [...childrenOf(p)].filter((c) => !isTrivia(c.node.kind));

  function filter(p: Placed): string {
    const parts = solid(p);
    const [left] = parts;
    const words = parts.filter((c) => c.node.kind === K.Word).map((c) => doc.slice(c).toUpperCase());
    const text = parts.find((c) => c.node.kind === K.Text);
    const right = parts.filter((c) => c.node.kind === K.FieldReference)[1];
    if (words[0] === 'FIELD' && words[1] === 'UPPERLIMIT') {
      return `${name(left)} up to the upper limit of this record's ${right ? name(right) : '?'}`; // PRP-017
    }
    if (words[0] === 'FIELD') {
      return `${name(left)} = ${words[1] === 'FILTER' ? 'the filter in ' : ''}this record's ${right ? name(right) : '?'}`;
    }
    const value = text ? doc.slice(text).trim() : '';
    return words[0] === 'CONST' ? `${name(left)} is ${value || 'empty'}` : `${name(left)} matches ${value || "''"}`;
  }
  function target(p: Placed) {
    const parts = solid(p);
    const table = parts.find((c) => c.node.kind === K.TableReference);
    const field = parts.find((c) => c.node.kind === K.FieldReference);
    const filters = parts.filter((c) => c.node.kind === K.Filter);
    return {
      table: table ? name(table) : '?',
      field: field && name(field),
      where: filters.length ? `, where ${filters.map(filter).join(', ')}` : '',
    };
  }

  if (property === 'CalcFormula') {
    const parts = solid(root);
    const kind = parts.find((c) => c.node.kind === K.Word);
    const at = parts.find((c) => c.node.kind === K.RelationTarget);
    if (!kind || !at) {
      return [];
    }
    const { table, field, where } = target(at);
    const of = field ? `${field} in ${table}` : table;
    const words: Record<string, string> = {
      sum: `Sum of ${of}`,
      average: `Average of ${of}`,
      min: `Smallest ${of}`,
      max: `Largest ${of}`,
      lookup: `${of}, of the first record found`,
      count: `Number of records in ${table}`,
      exist: `Yes if there is a record in ${table}`,
    };
    const negative = parts[0].node.kind === K.Minus ? ' (with the opposite sign)' : '';
    return [`${words[doc.slice(kind).toLowerCase()] ?? of}${where}${negative}`];
  }
  const lines: string[] = [];
  let when: string[] = [];
  let seen = false;
  for (const p of solid(root)) {
    if (p.node.kind === K.Filter) {
      when.push(filter(p));
    } else if (p.node.kind === K.RelationTarget) {
      const { table, field, where } = target(p);
      lines.push(
        `${field ? `${field} in ${table}` : table}${where}${when.length ? ` — if ${when.join(', ')}` : seen ? ' — otherwise' : ''}`,
      );
      when = [];
      seen = true;
    }
  }
  return lines;
}
