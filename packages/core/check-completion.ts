// C17: with the cursor before each name in real C/AL, that name is among the proposals. Prints numbers, and with NAMES=1 what is missing. Folders are arguments.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Binding,
  CalDocument,
  Meanings,
  type ObjectDeclaration,
  type Placed,
  type Workspace,
  childrenOf,
  completion,
  declarations,
  K,
  propertyAt,
  propertyNames,
  valueOffer,
  decode,
  detectEncoding,
  fold,
  looksLikeCal,
  unquoted,
} from './src/index.ts';

/** Reading a value again costs time, so of large folders only one in so many is asked. */
const EVERY = Number(process.env.EVERY ?? 1);
const files: string[] = [];
const walk = (path: string) => {
  if (statSync(path).isDirectory()) {
    for (const f of readdirSync(path)) {
      walk(join(path, f));
    }
  } else if (/\.(txt|cal|nav)$/i.test(path)) {
    files.push(path);
  }
};
for (const root of process.argv.slice(2)) {
  walk(root);
}
const byId = new Map<string, ObjectDeclaration>();
const byName = new Map<string, ObjectDeclaration>();
const docs: { file: string; doc: CalDocument }[] = [];
for (const file of files) {
  const bytes = readFileSync(file);
  const text = decode(bytes, detectEncoding(bytes).encoding);
  if (!looksLikeCal(text)) {
    continue;
  }
  const doc = new CalDocument(text);
  docs.push({ file, doc });
  for (const o of declarations(doc)) {
    byId.set(`${o.type} ${o.id}`, o);
    byName.set(`${o.type} ${fold(o.name)}`, o);
  }
}
const workspace: Workspace = {
  object: (type, id) => byId.get(`${type} ${id}`),
  named: (type, name) => byName.get(`${type} ${fold(name)}`),
};
/** What is known, and what the place itself does not offer: numbers, and objects by name, which the server lists. */
const counts = (b: Binding) =>
  !b.declares && b.meaning.is !== 'unknown' && b.meaning.is !== 'no member' && b.meaning.is !== 'object';
let asked = 0;
let missing = 0;
let slowest = 0;
const after = new Map<string, number>();
const unknown = new Map<string, number>();
let labels = 0;
let values = 0;
let unoffered = 0;
let damaged = 0;
let lost = 0;
let slowestValue = 0;
for (const { file, doc } of docs) {
  const meanings = new Meanings(doc, workspace);
  const miss = (offset: number, what: string) => {
    unknown.set(what, (unknown.get(what) ?? 0) + 1);
    if (process.env.NAMES) {
      console.log(`${file}:${doc.text.slice(0, offset).split(/\r\n|\r|\n/).length} ${what}`);
    }
  };
  // F-CMP-5: every property that stands in an export is offered at its place.
  const each = (place: Placed) => {
    for (const p of childrenOf(place)) {
      if (p.node.children) {
        each(p); // the actions of a page are the value of `ActionList`
      }
      if (p.node.kind !== K.Property) {
        continue;
      }
      const name = doc.slice([...childrenOf(p)][0]);
      const at = propertyAt(doc, p.start + 1);
      if (!at) {
        continue;
      }
      labels++;
      const { properties, triggers } = propertyNames(at);
      if ([...properties, ...triggers].some((x) => x.name === name)) {
        continue;
      }
      miss(p.start, `${at.element}: ${name}`);
      if (file.startsWith('corpus/cal-open-library')) {
        lost++; // our own cases put some properties where C/SIDE does not
      }
    }
  };
  each({ node: doc.root, start: 0 });
  // And every name in formulas, views and links, which the parser knows, is offered where it begins.
  for (const b of meanings.between(0, doc.text.length)) {
    if (
      b.declares ||
      meanings.codeAt(b.start) ||
      !['field', 'option', 'object', 'variable'].includes(b.meaning.is) ||
      (b.meaning.is === 'object' && !b.meaning.object)
    ) {
      continue;
    }
    const at = propertyAt(doc, b.start);
    if (at?.is !== 'value' || (EVERY > 1 && values % EVERY && ++values)) {
      continue;
    }
    values++;
    const [part] = meanings.parts(b.start, b.start);
    const started = performance.now();
    const offer = valueOffer(doc, b.start, at, workspace, part.declared);
    const written = fold(unquoted(doc.text.slice(b.start, b.end)).trim());
    slowestValue = Math.max(slowestValue, performance.now() - started);
    const m = b.meaning;
    const has =
      m.is === 'field'
        ? offer?.fields?.fields.some((f) => f === m.field || f.id === m.field.id)
        : m.is === 'option'
          ? offer?.values.some((v) => fold(v.trim()) === written)
          : m.is === 'object'
            ? offer?.objects?.types.includes(m.type)
            : offer?.records?.some((r) => fold(r) === fold((m as { variable: { name: string } }).variable.name));
    // Whoever chooses the name that stands there changes nothing, wherever the cursor is in it.
    if (has && written && (m.is !== 'object' || ['CalcFormula', 'TableRelation'].includes(at.property))) {
      for (const cursor of [b.start, b.start + Math.ceil((b.end - b.start) / 2), b.end]) {
        const again = propertyAt(doc, cursor);
        const o = again?.is === 'value' ? valueOffer(doc, cursor, again, workspace, part.declared) : undefined;
        if (o && o.start === b.start && o.end === b.end) {
          continue;
        }
        damaged++;
        miss(
          b.start,
          `range in ${at.property}: ${m.is} ${process.env.NAMES ? `${JSON.stringify(doc.text.slice(b.start, b.end))} at ${cursor - b.start}: ${o ? JSON.stringify(doc.text.slice(o.start, o.end)) : 'nothing'}` : ''}`,
        );
      }
    }
    if (!has) {
      unoffered++;
      miss(b.start, `value of ${at.property}: ${m.is}`);
    }
  }
  for (const b of meanings.between(0, doc.text.length)) {
    const written = doc.text.slice(b.start, b.end);
    if (process.env.ONLY === 'values') {
      break;
    }
    if (
      !counts(b) ||
      /^\d/.test(written) ||
      !meanings.codeAt(b.start) ||
      (b.meaning.is === 'word' && /^BREAK$/i.test(written))
    ) {
      continue; // the statement
    }
    asked++;
    const started = performance.now();
    const c = completion(doc, meanings, workspace, b.start);
    slowest = Math.max(slowest, performance.now() - started);
    if (c) {
      after.set(c.after, (after.get(c.after) ?? 0) + 1);
    }
    const name = fold(unquoted(written).trim());
    if (c?.names.some((n) => fold(n.name.trim()) === name)) {
      continue;
    }
    // `Boat.SETRANGE(Boat."No.",…)`: the record again, before its field. F-CMP-4 offers the fields.
    if (c?.after === 'argument' && doc.text[b.end] === '.') {
      continue;
    }
    missing++;
    if (process.env.NAMES) {
      console.log(
        `${file}:${doc.text.slice(0, b.start).split(/\r\n|\r|\n/).length} ${written} (${b.meaning.is}, ${c ? `after ${c.after}, ${c.names.length} names` : 'no proposals'})`,
      );
    }
  }
}
for (const [what, n] of [...unknown].sort((a, b) => b[1] - a[1]).slice(0, 60)) {
  console.log(`${n} × ${what}`);
}
console.log(
  JSON.stringify({
    properties: labels,
    'not offered': [...unknown.values()].reduce((a, b) => a + b, 0),
    values,
    unoffered,
    'wrong range': damaged,
    'slowest value': `${slowestValue.toFixed(0)} ms`,
  }),
);
console.log(
  JSON.stringify({
    files: docs.length,
    asked,
    missing,
    slowest: `${slowest.toFixed(0)} ms`,
    ...Object.fromEntries(after),
  }),
);
process.exit((asked || process.env.ONLY) && !missing && !unoffered && !damaged && !lost ? 0 : 1);
