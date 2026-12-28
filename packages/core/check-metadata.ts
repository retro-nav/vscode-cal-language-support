// The CRONUS database holds no property text, but its metadata says what every property means. This writes the properties of all
// objects in C/SIDE's notation, reads them with the parser, and compares: chapter 08 against 4,580 real objects.
import { readFileSync, readdirSync } from 'node:fs';
import {
  CalDocument,
  K,
  type ObjectDeclaration,
  type Placed,
  type Workspace,
  bindings,
  childrenOf,
  declarations,
  fold,
  isTrivia,
  valueBindings,
} from './src/index.ts';

const DIR = '.cache/nav2018-product/database/objects';
interface Node {
  tag: string;
  attr: Record<string, string>;
  inside: Node[];
}
const entity: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string) =>
  s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (_, x, d, n) =>
    x ? String.fromCharCode(Number.parseInt(x, 16)) : d ? String.fromCharCode(Number(d)) : entity[n],
  );
function xml(text: string): Node {
  const root: Node = { tag: '', attr: {}, inside: [] };
  const open = [root];
  for (const m of text.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) {
      open.pop();
      continue;
    }
    const n: Node = { tag: m[2], attr: {}, inside: [] };
    for (const a of m[3].matchAll(/([\w:]+)="([^"]*)"/g)) {
      n.attr[a[1]] = plain(a[2]);
    }
    open[open.length - 1].inside.push(n);
    if (!m[4]) {
      open.push(n);
    }
  }
  return root;
}
const all = (n: Node): Node[] => {
  const out: Node[] = [];
  const stack = [n];
  while (stack.length) {
    const x = stack.pop()!;
    out.push(x);
    stack.push(...x.inside);
  }
  return out;
};

const files = readdirSync(DIR).filter((f) => f.endsWith('.xml'));
const trees = new Map(files.map((f) => [f, xml(readFileSync(`${DIR}/${f}`, 'utf8'))]));
const tables = new Map<string, { name: string; fields: Map<string, string> }>();
for (const [f, t] of trees) {
  const id = /^table-(\d+)/.exec(f)?.[1];
  if (!id) {
    continue;
  }
  const nodes = all(t);
  tables.set(id, {
    name: nodes.find((n) => n.tag === 'MetaTable' || n.attr.Name)?.attr.Name ?? '',
    fields: new Map(
      nodes.filter((n) => n.tag === 'Field' && n.attr.ID && n.attr.Datatype).map((n) => [n.attr.ID, n.attr.Name]),
    ),
  });
}

const declared = new Map(
  [...tables].map(([id, t]): [string, ObjectDeclaration] => [
    id,
    {
      type: 'Table',
      id: Number(id),
      name: t.name,
      at: 0,
      table: Number(id),
      functions: [],
      columns: [],
      fields: [...t.fields].map(([n, name]) => ({
        id: Number(n),
        name,
        at: 0,
        type: '',
        class: '',
        options: '',
        caption: '',
      })),
    },
  ]),
);
const byName = new Map([...declared.values()].map((o) => [fold(o.name), o]));
const workspace: Workspace = {
  object: (type, id) => (type === 'Table' ? declared.get(`${id}`) : undefined),
  named: (type, name) => (type === 'Table' ? byName.get(fold(name)) : undefined),
};
let bound = 0;

const done: Record<string, number> = {};
const failures: string[] = [];
let failed = 0;
const leaves = (doc: CalDocument, p: Placed): Placed[] =>
  p.node.children ? [...childrenOf(p)].flatMap((c) => leaves(doc, c)) : isTrivia(p.node.kind) ? [] : [p];
function find(p: Placed, kind: number): Placed[] {
  return p.node.kind === kind ? [p] : p.node.children ? [...childrenOf(p)].flatMap((c) => find(c, kind)) : [];
}
const bracket = (v: string) => (/;|^[ [\]]|[ ]$|[\r\n]/.test(v) ? `[${v}]` : v);

/** Reads one property in a field between two others; neither may be harmed. */
function check(
  where: string,
  property: string,
  value: string,
  wanted: Partial<Record<'T' | 'F' | 'O' | 'L', string[]>>,
  owner = '',
  ids: string[] = [],
) {
  const text = `OBJECT Table 1 A\r\n{\r\n  FIELDS\r\n  {\r\n    { 1   ;   ;A                   ;Code20        ;Description=before;\r\n                                                   ${property}=${bracket(value)};\r\n                                                   Description=after }\r\n    { 2   ;   ;B                   ;Code20        ;${property}=${bracket(value)} }\r\n    { 3   ;   ;C                   ;Code20         }\r\n  }\r\n}\r\n`;
  const doc = new CalDocument(text);
  const root = { node: doc.root, start: 0 };
  done[property] = (done[property] ?? 0) + 1;
  const names = (kind: number, twice: boolean) => {
    const found = find(root, kind).map((p) =>
      leaves(doc, p)
        .filter(
          (l) =>
            l.node.kind !== K.Comma &&
            l.node.kind !== K.Semicolon &&
            l.node.kind !== K.LangCode &&
            l.node.kind !== K.Eq,
        )
        .map((l) => doc.slice(l))
        .join('')
        .replace(/^"(.*)"$/s, kind === K.LanguageText ? '"$1"' : '$1'),
    );
    if (!twice) {
      return found;
    }
    const half = found.length / 2;
    return JSON.stringify(found.slice(0, half)) === JSON.stringify(found.slice(half)) ? found.slice(0, half) : found;
  };
  const wrong: string[] = [];
  if (doc.problems().length) {
    wrong.push(`${doc.problems()[0].code} ${doc.problems()[0].detail ?? ''}`);
  }
  if (doc.gaps()) {
    wrong.push('not understood');
  }
  if (find(root, K.Entry).length !== 3 || find(root, K.Property).length !== 4) {
    wrong.push('it ran into its neighbours');
  }
  for (const [k, kind] of [
    ['T', K.TableReference],
    ['F', K.FieldReference],
    ['O', K.OptionMember],
    ['L', K.LanguageText],
  ] as const) {
    const w = wanted[k];
    if (w && JSON.stringify(names(kind, true)) !== JSON.stringify(w)) {
      wrong.push(
        `${k}: ${JSON.stringify(names(kind, true)).slice(0, 200)} instead of ${JSON.stringify(w).slice(0, 200)}`,
      );
    }
  }
  // Every name must be the field with the number that the metadata has (PRP-013).
  if (owner) {
    const value = find(root, property === 'CalcFormula' ? K.CalcFormula : K.TableRelation)[0];
    const record = { kind: 'Record', id: Number(owner) };
    const got = valueBindings(workspace, text, value, property, {
      object: declared.get(owner)!,
      left: record,
      right: record,
      records: new Map(),
    })
      .filter((b) => b.meaning.is !== 'object' && b.meaning.is !== 'option')
      .map((b) => (b.meaning.is === 'field' ? `${b.meaning.table.id}.${b.meaning.field.id}` : b.meaning.is));
    bound += got.length;
    if (JSON.stringify(got) !== JSON.stringify(ids)) {
      wrong.push(`bound to ${got.join(' ')} instead of ${ids.join(' ')}`);
    }
  }
  if (wrong.length) {
    failed++;
    if (failures.length < 30) {
      failures.push(`${where} ${property}=${value.slice(0, 160)}\n    ${wrong.join('; ')}`);
    }
  }
}

const quoted = (n: string) => (/^[A-Za-z_]\w*$/.test(n) ? n : `"${n}"`);
interface Filter {
  id: string;
  type: string;
  value: string;
  upper?: boolean;
  valueIsFilter?: boolean;
}
const filterText = (list: Filter[], target: string, owner: string, used: string[], ids: string[]) =>
  list
    .map((f) => {
      const left = tables.get(target)?.fields.get(f.id) ?? `Field${f.id}`;
      used.push(left);
      const id = (table: string, field: string) =>
        tables.get(table)?.fields.has(field) ? `${table}.${field}` : tables.has(table) ? 'no member' : 'unknown';
      ids.push(id(target, f.id));
      if (f.type !== 'FIELD') {
        return `${left}=${f.type}(${f.value})`;
      }
      const right = tables.get(owner)?.fields.get(f.value) ?? `Field${f.value}`;
      used.push(right);
      ids.push(id(owner, f.value));
      return `${left}=FIELD(${f.upper ? `UPPERLIMIT(${right})` : f.valueIsFilter ? `FILTER(${right})` : right})`;
    })
    .join(',');
const toFilter = (n: Node): Filter => ({
  id: n.attr.FieldID,
  type: n.attr.FilterType ?? n.attr.ConditionType,
  value: n.attr.FilterValue ?? n.attr.ConditionValue ?? '',
  upper: n.attr.OnlyMaxLimit === '1',
  valueIsFilter: n.attr.ValueIsFilter === '1',
});

const EXPRESSIONS: Record<string, string> = {
  SourceExpression: 'SourceExpr',
  Visible: 'Visible',
  Enabled: 'Enabled',
  Editable: 'Editable',
  StyleExpr: 'StyleExpr',
  HideValue: 'HideValue',
  ShowMandatory: 'ShowMandatory',
  CaptionClass: 'CaptionClass',
  DataCaptionExpr: 'DataCaptionExpr',
};
for (const [file, tree] of trees) {
  const table = /^table-(\d+)/.exec(file)?.[1] ?? '';
  for (const n of all(tree)) {
    const where = `${file.replace('.xml', '')} ${n.attr.Name ?? n.attr.ID ?? ''}`;
    for (const [a, property] of Object.entries(EXPRESSIONS)) {
      const v = n.attr[a];
      if (v && !/^[01]$/.test(v) && !(table && a !== 'CaptionClass')) {
        check(where, property, v, {});
      }
    }
    if (n.attr.CaptionML) {
      const l = n.attr.CaptionML;
      check(where, 'CaptionML', l, /^[A-Z]{3}=/.test(l) && !/;[A-Z@]{3}=/.test(l) ? { L: [l.slice(4)] } : {});
    }
    if (n.attr.OptionString !== undefined && table) {
      check(where, 'OptionString', n.attr.OptionString || ' ', { O: (n.attr.OptionString || ' ').split(',') });
    }
    if (n.tag !== 'Field' || !table) {
      continue;
    }
    const formula = n.inside.find((i) => i.tag === 'CalculationFormula');
    if (formula) {
      const target = tables.get(formula.attr.Table);
      const used: string[] = [];
      const ids: string[] = [];
      const name = target?.name ?? `Table${formula.attr.Table}`;
      const field =
        formula.attr.Field && formula.attr.Field !== '0' ? target?.fields.get(formula.attr.Field) : undefined;
      if (field) {
        used.push(field);
        ids.push(`${formula.attr.Table}.${formula.attr.Field}`);
      }
      const filters = filterText(
        (formula.inside.find((i) => i.tag === 'TableFilters')?.inside ?? []).map(toFilter),
        formula.attr.Table,
        table,
        used,
        ids,
      );
      for (const q of [quoted, (s: string) => s]) {
        check(
          where,
          'CalcFormula',
          `${formula.attr.ReverseSign === '1' ? '-' : ''}${formula.attr.FlowType}(${quoted(name)}${field ? `.${q(field)}` : ''}${filters ? ` WHERE (${filters})` : ''})`,
          { T: [name], F: used },
          table,
          ids,
        );
      }
    }
    const relations = n.inside.filter((i) => i.tag === 'TableRelations');
    if (relations.length) {
      const T: string[] = [];
      const F: string[] = [];
      const ids: string[] = [];
      for (const q of [quoted, (s: string) => s]) {
        T.length = F.length = ids.length = 0;
        const text = relations
          .map((r) => {
            const id = r.attr.TableID;
            const name = tables.get(id)?.name ?? r.attr.TableName;
            const conditions = r.inside.filter((i) => i.tag === 'Conditions').map(toFilter);
            const filters = r.inside.filter((i) => i.tag !== 'Conditions').map(toFilter);
            const when = conditions.length ? `IF (${filterText(conditions, table, table, F, ids)}) ` : '';
            const field = r.attr.FieldID !== '0' ? tables.get(id)?.fields.get(r.attr.FieldID) : undefined;
            T.push(name);
            if (field) {
              F.push(field);
              ids.push(`${id}.${r.attr.FieldID}`);
            }
            const rest = filterText(filters, id, table, F, ids);
            return `${when}${quoted(name)}${field ? `.${q(field)}` : ''}${rest ? ` WHERE (${rest})` : ''}`;
          })
          .join(' ELSE ');
        check(where, 'TableRelation', text, { T: [...T], F: [...F] }, table, [...ids]);
      }
    }
  }
  // Keys: field lists as columns
}
for (const [id, t] of tables) {
  const names = [...t.fields.values()].filter((n) => !n.includes(','));
  if (names.length) {
    check(`table-${id}`, 'DataCaptionFields', names.join(','), { F: names });
  }
}
// Report layouts: every `Fields!` and `Parameters!` leads to the column or label of its name (OBJ-034).
const layouts = { reports: 0, fields: 0, parameters: 0 };
for (const file of files) {
  if (!file.startsWith('report-')) {
    continue;
  }
  const text = readFileSync(`${DIR}/${file}`, 'utf8');
  const wanted = [...text.matchAll(/(Fields|Parameters)!(\w+)/g)];
  if (!wanted.length) {
    continue;
  }
  const columns = [...text.matchAll(/<FriendlyFieldName>([^<]*)</g)].map((m) => plain(m[1]));
  const labels = [...text.matchAll(/<Label>\s*(?:<ID>\d+<\/ID>\s*)?<Name>([^<]*)<\/Name>\s*(<FieldNo>)?/g)].map(
    (m) => ({ name: plain(m[1]), included: !!m[2] }),
  );
  const captions = new Set(labels.filter((l) => l.included).map((l) => l.name));
  const source = `OBJECT Report 1 A\r\n{\r\n  DATASET\r\n  {\r\n${columns.map((c, i) => `    { ${i + 1} ;1 ;Column ;${c} ;${captions.has(`${c}Caption`) ? '\r\n               IncludeCaption=Yes;' : ''}\r\n               SourceExpr=1 }\r\n`).join('')}  }\r\n  LABELS\r\n  {\r\n${labels
    .filter((l) => !l.included)
    .map((l, i) => `    { ${i + 1} ;${l.name} ;CaptionML=ENU=x }\r\n`)
    .join(
      '',
    )}  }\r\n  CODE\r\n  {\r\n    BEGIN\r\n    END.\r\n  }\r\n  RDLDATA\r\n  {\r\n${text}\r\n    END_OF_RDLDATA\r\n  }\r\n}\r\n`;
  const doc = new CalDocument(source);
  const [object] = [...childrenOf({ node: doc.root, start: 0 })].filter((p) => p.node.kind === K.ObjectDecl);
  const at = new Map(
    bindings(doc, object, declarations(doc)[0], workspace)
      .filter((b) => !b.declares)
      .map((b) => [b.start, b]),
  );
  const from = source.indexOf(text);
  layouts.reports++;
  for (const m of wanted) {
    const field = m[1] === 'Fields';
    const b = at.get(from + m.index + m[1].length + 1);
    const called = b?.meaning.is === 'column' ? b.meaning.name : '';
    layouts[field ? 'fields' : 'parameters']++;
    if (called !== m[2] && (field || `${called}Caption` !== m[2])) {
      failed++;
      if (failures.length < 20) {
        failures.push(`${file}: ${m[0]} means ${called || 'nothing'}`);
      }
    }
  }
}
console.log(JSON.stringify({ ...done, bound, layouts }));
if (failed) {
  console.log(`${failed} of ${Object.values(done).reduce((a, b) => a + b, 0)} differ\n${failures.join('\n')}`);
}
process.exit(failed || !done.TableRelation ? 1 : 0);
