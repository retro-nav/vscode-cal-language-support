// B12: every field that a function of CRONUS uses must be the one NAV's compiler used. The compiled C# names the table of each record
// variable and the number of each field; the names come from the listing. Prints numbers and names of objects only.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { K, childrenOf } from './src/index.ts';
import { Binder, type Scope, type Variable } from './src/binder.ts';
import type { FunctionDeclaration, ObjectDeclaration } from './src/declarations.ts';
import { fold } from './src/platform.ts';
import { Parser } from './src/structure.ts';
import { type Type, typeOf } from './src/types.ts';

const root = '.cache/nav2018-product/database';
const KINDS: Record<string, string> = {
  table: 'Table',
  codeunit: 'Codeunit',
  page: 'Page',
  report: 'Report',
  query: 'Query',
  xmlport: 'XMLport',
};
/** Reads the statements of a listing, which has no declarations. */
class Listing extends Parser {
  listing() {
    this.open(K.Block);
    this.start();
    this.statements();
    this.flush();
    this.close();
    return this.take();
  }
}
/** C# writes a space as `_` and any other sign as `a45`. */
const plain = (name: string) =>
  name
    .replace(/^@/, '')
    .replace(/ /g, '_')
    .replace(/[^\p{L}\p{N}_]/gu, (c) => `a${c.codePointAt(0)}`)
    .toLowerCase();
class Variables extends Map<string, Variable> {
  override get(name: string) {
    return super.get(plain(name));
  }
}
const xml = (s: string) =>
  s
    .replace(/&#x([0-9A-F]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const attribute = (tag: string, name: string) => xml(new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? '');

const TRIGGER =
  / - On[A-Z]\w*$|^On(Run|Insert|Modify|Delete|Rename|Init|(Init|Pre|Post)(Report|XMLport)|(Open|Close|QueryClose)Page|Find|Next)Record?$|^On(AfterGet|New|Insert|Modify|Delete|AfterGetCurr)Record$|^OnBeforeOpen$/;
interface Part {
  name: string;
  head: string;
  body: string;
}
const parts = (listing: string): Part[] => {
  const heads = [...listing.matchAll(/^(?=\S)[^\n]*\n?/gm)];
  return heads.map((h, i) => ({
    head: h[0],
    name: h[0].slice(0, h[0].indexOf('(')),
    body: listing.slice(h.index + h[0].length, heads[i + 1]?.index ?? listing.length),
  }));
};
const objects = new Map<string, ObjectDeclaration>();
const byName = new Map<string, ObjectDeclaration>();
const listings = new Map<ObjectDeclaration, Part[]>();
for (const f of readdirSync(`${root}/objects`)) {
  const m = /^(\w+)-(\d+)\.(code|xml)$/.exec(f);
  const type = m && KINDS[m[1]];
  if (!type) {
    continue;
  }
  const key = `${type} ${m[2]}`;
  const text = readFileSync(`${root}/objects/${f}`, 'utf8').replace(/^\uFEFF/, '');
  let o = objects.get(key);
  if (!o) {
    objects.set(
      key,
      (o = {
        type,
        id: Number(m[2]),
        name: '',
        at: 0,
        table: type === 'Table' ? Number(m[2]) : 0,
        fields: [],
        functions: [],
        columns: [],
      }),
    );
  }
  if (m[3] === 'xml') {
    const tag = /<(?:Meta)?(?:Table|Page|Report|Query|XmlPort)\b[^>]*>/i.exec(text)?.[0] ?? '';
    o.name = attribute(tag, 'Name');
    if (type === 'Table') {
      for (const t of text.matchAll(/<Field [^>]*>/g)) {
        o.fields.push({
          id: Number(attribute(t[0], 'ID')),
          name: attribute(t[0], 'Name'),
          at: 0,
          type: attribute(t[0], 'Datatype'),
          class: '',
          options: attribute(t[0], 'OptionString'),
          caption: '',
        });
      }
    }
    for (const t of type === 'Query'
      ? text.matchAll(/<Query(?:Column|Filter)>\s*<ID>\d+<\/ID>\s*<Name>([^<]*)</g)
      : []) {
      o.columns.push({ name: xml(t[1]), at: 0 } as ObjectDeclaration['columns'][number]);
    }
    if (type === 'Page' || type === 'Report') {
      o.table = Number(/ SourceTable(?:ID)?="(\d+)"/.exec(text)?.[1] ?? 0);
    }
  } else {
    const all = parts(text);
    listings.set(o, all);
    for (const p of all) {
      if (!TRIGGER.test(p.name)) {
        o.functions.push({
          name: p.name,
          at: 0,
          local: false,
          parameters: [],
          returns: /\) ?\S* ?: (.*?)\s*$/.exec(p.head)?.[1] ?? '',
        } satisfies FunctionDeclaration);
      }
    }
  }
}
for (const o of objects.values()) {
  if (o.name) {
    byName.set(`${o.type} ${fold(o.name)}`, o);
  }
}
const workspace = {
  object: (type: string, id: number) => objects.get(`${type} ${id}`),
  named: (type: string, name: string) => byName.get(`${type} ${fold(name)}`),
};

const HANDLES: Record<string, string> = {
  Record: 'Record',
  Codeunit: 'Codeunit',
  Form: 'Page',
  Page: 'Page',
  Report: 'Report',
  Query: 'Query',
  XmlPort: 'XMLport',
  TestPage: 'TestPage',
};
function variables(code: string, scope: Variable['scope']): Variables {
  const found = new Variables();
  const add = (name: string, type: Type) => found.set(plain(name), { name, type, at: 0, scope });
  // Every field of the class is a variable, also those whose type does not matter here.
  for (const m of code.matchAll(
    /^ {4,6}(?:public|private|internal) (?:static )?([\w<>[\],. ]+?) (@?[\w\\]+)(?: = [^;]*)?;/gm,
  )) {
    add(m[2], { kind: /^Nav(Text|Code|Option)/.exec(m[1])?.[1] ?? 'Value' });
  }
  for (const m of code.matchAll(/([\w]+)_metadata = NCLOptionMetadata\.Create\(@"((?:[^"]|"")*)"\)/g)) {
    add(m[1], typeOf('Option', m[2].replace(/""/g, '"')));
  }
  for (const m of code.matchAll(/([\w]+) = new Nav(\w+?)Handle\(this, (\d+)/g)) {
    if (HANDLES[m[2]]) {
      add(m[1], { kind: HANDLES[m[2]], id: Number(m[3]) });
    }
  }
  for (const m of code.matchAll(/([\w]+) = new NavArray<Nav(\w+?)Handle>\(new \w+\.Factory\(this, (\d+)/g)) {
    if (HANDLES[m[2]]) {
      add(m[1], { kind: HANDLES[m[2]], id: Number(m[3]), array: true });
    }
  }
  // The numbers of parameters; before the first scope they belong to the signatures of all functions.
  if (scope === 'local') {
    for (const m of code.matchAll(/NavObjectId\(ObjectId = (\d+)\)\]I?Nav(\w+?)Handle (@?\w+)/g)) {
      if (HANDLES[m[2]]) {
        add(m[3], { kind: HANDLES[m[2]], id: Number(m[1]) });
      }
    }
  }
  return found;
}
const ONE =
  'GetFieldValueSafe|SetFieldValueSafe|GetFieldRefSafe|ClearFieldValue|AL(?:SetRange|Validate|TestField|TestFieldNavValue|ModifyAll|GetRangeMax|GetRangeMin)Safe|AL(?:Validate|FieldNo|FieldCaption|FieldName|FieldActive|SetFilter|GetFilter|SetRange|FieldError|TestField|SetAscending|GetAscending|Relation)';
const MANY = 'AL(?:CalcFields|CalcSums|SetCurrentKey|SetAutoCalcFields)(?:Safe)?';
const INDEX = String.raw`(?:\[(?:[^[\]]|\[[^\]]*\])*\])?`;
const USE = new RegExp(
  String.raw`(\w+)${INDEX}(?:\.Target)?\.(?:(?:${ONE})\((?:DataError\.\w+, ?)?(\d+)|(?:${MANY})\((?:DataError\.\w+, ?)?(\d+(?:, ?\d+)*)|ALCopyFilter\((\d+), ?(?:\w+\.)*?(\w+)${INDEX}\.Target, ?(\d+))`,
  'g',
);
// `PAGE.RUN(0,Rec,Field)`; and a field of a filter page, which is compiled to its number without the table.
const RUN = new RegExp(String.raw`NavForm\.Run\w*\([^;]*?(\w+)${INDEX}(?:\.Target)?, ?(\d+)\)`, 'g');
const LOOSE = /ALAddField\((?:DataError\.\w+, ?)?[^;]*?, ?(\d+)(?=[,)])/g;

let functions = 0;
let uses = 0;
let skipped = 0;
let unsure = 0;
let absent = 0;
let prefixed = 0;
let unproven = 0;
let unattributed = 0;
const why = new Map<string, number>();
const wrong: string[] = [];
const examples = Number(process.env.SHOW ?? 0);
for (const [o, all] of listings) {
  const file = `${root}/csharp/${fold(o.type)}-${o.id}.cs`;
  if (!existsSync(file)) {
    continue;
  }
  const code = readFileSync(file, 'utf8').replace(/\\u03b[0-9]/g, 'Q');
  const first = code.search(/^ {4}private class \w+_Scope\b/m);
  if (first < 0) {
    continue;
  }
  const globals = variables(code.slice(0, first), 'global');
  const scopes = new Map<string, string[]>();
  for (const s of code.slice(first).split(/^(?= {4}(?:private|public|internal) (?:sealed )?class )/m)) {
    const name = /class (\w+)_Scope\b/.exec(s)?.[1];
    if (name) {
      scopes.set(plain(name), [...(scopes.get(plain(name)) ?? []), s]);
    }
  }
  if (o.type === 'Codeunit') {
    o.table = Number(/NavCodeunitOptions\([^,]*, (\d+)/.exec(code)?.[1] ?? 0);
  }
  const record: Type | undefined = o.table ? { kind: 'Record', id: o.table } : undefined;
  for (const p of all) {
    const compiled = scopes.get(plain(p.name));
    if (!p.body.trim() || compiled?.length !== 1 || all.filter((q) => plain(q.name) === plain(p.name)).length !== 1) {
      skipped++;
      continue;
    }
    const locals = variables(compiled[0], 'local');
    for (const name of ['Rec', 'xRec']) {
      if (record && o.type !== 'Codeunit') {
        globals.set(fold(name), { name, type: record, at: 0, scope: 'system' });
      }
    }
    if (record && o.type === 'Codeunit' && p.name === 'OnRun') {
      for (const name of ['rec', 'qrec']) {
        locals.set(name, { name: 'Rec', type: record, at: 0, scope: 'system' }); // `\u03b5rec` in C#
      }
    }
    for (const [name, on] of [
      ['CurrPage', 'Page'],
      ['CurrReport', 'Report'],
      ['currXMLport', 'XMLport'],
      ['RequestOptionsPage', 'Report'],
    ]) {
      if (on === o.type) {
        globals.set(plain(name), { name, type: { kind: /Page/.test(name) ? 'CurrPage' : on }, at: 0, scope: 'system' });
      }
    }
    if (o.type === 'Table') {
      globals.set('currfieldno', { name: 'CurrFieldNo', type: { kind: 'Integer' }, at: 0, scope: 'system' });
    }
    // What the compiler used: the table of the variable, and the number of the field.
    const theirs = new Set<string>();
    const used = (name: string, numbers: string) => {
      const v = locals.get(name) ?? globals.get(name);
      if (!v) {
        unattributed++;
      } else if (v.type.kind === 'Record' && v.type.id) {
        for (const n of numbers.split(',')) {
          theirs.add(`${v.type.id}.${n.trim()}`);
        }
      }
    };
    for (const m of compiled[0].matchAll(USE)) {
      used(m[1], m[2] ?? m[3] ?? m[4]);
      if (m[5]) {
        used(m[5], m[6]);
      }
    }
    for (const m of compiled[0].matchAll(RUN)) {
      used(m[1], m[2]);
    }
    const loose = new Set([...compiled[0].matchAll(LOOSE)].map((m) => m[1]));
    const scope: Scope = {
      object: o,
      locals,
      globals,
      implicit:
        o.type === 'Query'
          ? { kind: 'Query', id: o.id }
          : ((o.type === 'Report' && p.name.includes(' - ')
              ? globals.get(p.name.slice(0, p.name.lastIndexOf(' - ')))?.type
              : undefined) ?? (o.type === 'Codeunit' && p.name !== 'OnRun' ? undefined : record)),
    };
    const binder = new Binder(workspace, p.body, scope);
    for (const c of childrenOf({ node: new Listing(p.body).listing(), start: 0 })) {
      if (c.node.children) {
        binder.code(c);
      }
    }
    // A field before `::` is often only a name for the compiler, and then nothing here proves it: such fields are counted as unproven.
    const ours = new Set<string>();
    const prefixes = new Set<string>();
    for (const b of binder.found) {
      if (b.meaning.is === 'field') {
        (/^\s*::/.test(p.body.slice(b.end, b.end + 40)) ? prefixes : ours).add(
          `${b.meaning.table.id}.${b.meaning.field.id}`,
        );
      } else if (b.meaning.is === 'no member' || b.meaning.is === 'unknown') {
        if (b.meaning.is === 'unknown') {
          unsure++;
        } else {
          absent++;
        }
        const key = `${b.meaning.is}: ${b.meaning.is === 'no member' ? b.meaning.of : b.meaning.why}`;
        why.set(key, (why.get(key) ?? 0) + 1);
        if (b.meaning.is === 'no member' && process.env.NAMES) {
          console.log(`${o.type} ${o.id} ${p.name}: no ${p.body.slice(b.start, b.end)}`);
        }
      }
    }
    functions++;
    for (const t of prefixes) {
      prefixed++;
      if (!theirs.has(t)) {
        unproven++;
      }
    }
    uses += theirs.size;
    const missing = [...theirs].filter((t) => !ours.has(t) && !prefixes.has(t));
    const extra = [...ours].filter((t) => !theirs.has(t) && !loose.has(t.split('.')[1]));
    if (missing.length || extra.length) {
      wrong.push(
        `${o.type} ${o.id} ${p.name}: not found ${missing.join(' ') || '-'}; not used ${extra.join(' ') || '-'}`,
      );
    }
  }
}
for (const w of wrong.slice(0, examples)) {
  console.log(w);
}
console.log(
  JSON.stringify({
    functions,
    fields: uses,
    wrong: wrong.length,
    absent,
    skipped,
    unattributed,
    prefixed,
    unproven,
    unsure,
    ...Object.fromEntries(why),
  }),
);
process.exit(functions && !wrong.length && !absent ? 0 : 1);
