// Proves language rules from CRONUS: compares C/AL with the C# that NAV's own compiler made of it.
import { readFileSync, readdirSync } from 'node:fs';

const DIR = '.cache/nav2018-product/database';
const al = (o: string) => readFileSync(`${DIR}/objects/${o}.code`, 'utf8');
const cs = (o: string) => readFileSync(`${DIR}/csharp/${o}.cs`, 'utf8');
const xml = (o: string) => readFileSync(`${DIR}/objects/${o}.xml`, 'utf8');
/** The compiled body of one function or trigger. */
const body = (o: string, name: string) => {
  const s = cs(o);
  const i = s.search(new RegExp(`class ${name}_Scope\\w* :`));
  if (i < 0) {
    throw new Error(`${o}: no ${name}`);
  }
  const e = s.indexOf('\n    }', i);
  const run = s.indexOf('override void OnRun()', i);
  return s.slice(run < 0 || run > e ? i : run, e);
};
/** The C/AL lines of one function. */
const source = (o: string, name: string) =>
  al(o)
    .split(/\n(?=\S)/)
    .find((f) => f.startsWith(`${name}(`)) ?? '';

const listings = new Set(readdirSync(`${DIR}/objects`));
const sum = { plain: 0, andOr: 0, lazy: 0, notes: 0, longest: 0, byRef: 0, recInOnRun: 0, recElsewhere: 0 };
for (const f of readdirSync(`${DIR}/csharp`)) {
  const s = readFileSync(`${DIR}/csharp/${f}`, 'utf8');
  const usesIn =
    !listings.has(f.replace('.cs', '.code')) ||
    /\bIN\b/i.test(readFileSync(`${DIR}/objects/${f.replace('.cs', '.code')}`, 'utf8'));
  if (!usesIn) {
    sum.plain++;
  }
  for (const line of s.split('\n')) {
    if (!usesIn && line.includes('CStmtHit(')) {
      sum.andOr += line.split(/\)[&|]\(/).length - 2;
    }
    if (!usesIn && !line.includes('__candidate') && /&&|\|\|/.test(line.replace(/"(?:[^"]|"")*"/g, ''))) {
      sum.lazy++;
    }
  }
  sum.notes += s.split('new Int32[] {1,').length - 1;
  sum.byRef += [...s.matchAll(/new ByRef<\w+>\(delegate\(\)\{[^}]*GetFieldValueSafe/g)].length;
  for (const m of s.matchAll(/(?:NavTextConstant|NavText|NavCode|Decimal18|Int32|Boolean) (\w+)(?= =|;)/g)) {
    sum.longest = Math.max(sum.longest, m[1].length);
  }
  if (/NavCodeunitOptions\(\d+, [1-9]/.test(s)) {
    for (const m of s.matchAll(/\n {4}(?:private|public) (?:sealed )?class (\w+?)_Scope\w* :([\s\S]*?)\n {4}\}/g)) {
      if (!/\brec\.Target\./.test(m[2])) {
        continue;
      }
      if (m[1] === 'OnRun') {
        sum.recInOnRun++;
      } else if (!/NavRecordHandle rec;/.test(m[2])) {
        sum.recElsewhere++;
      }
    }
  }
}

// ---- both sides of a link must have the same type of value, if each is read from the right table (PRP-030, PRP-034)

const fieldTypes = new Map<string, Map<string, string>>();
const pageTable = new Map<string, string>();
const attribute = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
for (const f of listings) {
  const m = /^(table|page)-(\d+)\.xml$/.exec(f);
  if (m?.[1] === 'table') {
    fieldTypes.set(
      m[2],
      new Map(
        [...xml(f.slice(0, -4)).matchAll(/<Field [^>]*>/g)].map((t) => [
          attribute(t[0], 'ID'),
          attribute(t[0], 'Datatype').replace(/^(?:Oem)?(?:Text|Code)$/, 'Text'),
        ]),
      ),
    );
  } else if (m) {
    pageTable.set(m[2], / SourceTable="(\d+)"/.exec(xml(f.slice(0, -4)))?.[1] ?? '');
  }
}
const links = { page: [0, 0], part: [0, 0], ownTable: [0, 0], report: [0, 0], parent: [0, 0] };
function link(kind: keyof typeof links, left: string | undefined, right: string | undefined, a: string, b: string) {
  if (!fieldTypes.has(left ?? '') || !fieldTypes.has(right ?? '')) {
    return;
  }
  const type = fieldTypes.get(left!)!.get(a);
  links[kind][type && type === fieldTypes.get(right!)!.get(b) ? 0 : 1]++;
}
for (const [page, own] of pageTable) {
  const parts = xml(`page-${page}`)
    .split(/(?=<(?:Controls|Actions) )/)
    .map((text) => ({ text, tag: /^<[^>]*>/.exec(text)?.[0] ?? '' }));
  const byId = new Map(parts.map((p) => [attribute(p.tag, 'ID'), p.tag]));
  for (const { text, tag } of parts) {
    for (const m of text.matchAll(/<(SubFormLink|TableFilters|Filters) [^>]*>/g)) {
      if (attribute(m[0], 'FilterType') !== 'FIELD') {
        continue;
      }
      const target = pageTable.get(attribute(tag, m[1] === 'SubFormLink' ? 'PagePartID' : 'TargetID'));
      const provider = attribute(tag, 'ProviderID');
      const a = attribute(m[0], 'FieldID');
      const b = attribute(m[0], 'FilterValue');
      if (!provider || provider === '0') {
        link('page', target, own, a, b);
      } else {
        link('part', target, pageTable.get(attribute(byId.get(provider) ?? '', 'PagePartID')), a, b);
        link('ownTable', target, own, a, b);
      }
    }
  }
}
for (const f of listings) {
  if (/^report-\d+\.xml$/.test(f)) {
    const before: { table: string; indent: number; name: string }[] = [];
    for (const text of xml(f.slice(0, -4)).split('<DataItem>').slice(1)) {
      const of = (n: string) => new RegExp(`<${n}>([^<]*)</${n}>`).exec(text)?.[1] ?? '';
      const reference = of('DataItemLinkReference').toLowerCase();
      const item = {
        table: of('DataItemTable'),
        indent: Number(of('DataItemIndent')),
        name: of('DataItemVarName').toLowerCase(),
      };
      const named = before.findLast((b) => b.name === reference);
      const parent = before.findLast((b) => b.indent < item.indent);
      for (const m of of('DataItemLink').matchAll(/Field(\d+)=FIELD\((?:(?:UPPERLIMIT|FILTER)\()?Field(\d+)/g)) {
        link('report', item.table, named?.table, m[1], m[2]);
        if (named && parent && named !== parent) {
          link('parent', item.table, parent.table, m[1], m[2]);
        }
      }
      before.push(item);
    }
  }
}
/** Names of query columns that are made from the field (OBJ-053). */
let columnNames = 0;
for (const f of listings) {
  if (/^query-\d+\.xml$/.test(f)) {
    let table = '';
    for (const m of xml(f.slice(0, -4)).matchAll(
      /<DataItemTable>(\d+)|<QueryColumn>\s*<ID>\d+<\/ID>\s*<Name>([^<]*)<\/Name>\s*<FieldNo>(\d+)/g,
    )) {
      if (m[1]) {
        table = m[1];
        continue;
      }
      const field =
        new RegExp(`<Field ID="${m[3]}"[^>]* Name="([^"]*)"`)
          .exec(listings.has(`table-${table}.xml`) ? xml(`table-${table}`) : '')?.[1]
          .replace(/&\w+;/g, '&') ?? '';
      if (/[^A-Za-z0-9]/.test(field) && field.replace(/[^A-Za-z0-9]+/g, '_').replace(/_$/, '') === m[2]) {
        columnNames++;
      }
    }
  }
}

/** Columns that count (OBJ-053), and filters that take the upper end only (PRP-017). */
const counted = { unnamed: 0, withField: 0 };
for (const f of listings) {
  if (/^query-\d+\.xml$/.test(f)) {
    for (const [column] of xml(f.slice(0, -4)).matchAll(/<QueryColumn>[\s\S]*?<\/QueryColumn>/g)) {
      if (/<TotalingMethod>Count</.test(column)) {
        if (/<Name>Count_</.test(column)) {
          counted.unnamed++;
        }
        if (/<FieldNo>[1-9]/.test(column)) {
          counted.withField++;
        }
      }
    }
  }
}
const limits = (field: string) =>
  (
    new RegExp(`<Field [^>]*Name="${field}"[\\s\\S]*?</Field>`).exec(xml('table-15'))?.[0].match(/OnlyMaxLimit="1"/g) ??
    []
  ).length;

const checks: [rule: string, what: string, ok: boolean][] = [
  [
    'EXP-050',
    `AND and OR evaluate both sides: in ${sum.plain} objects without IN, lists of CASE values aside, ${sum.andOr} compiled with & or |, ${sum.lazy} with && or ||`,
    sum.andOr > 1000 && sum.lazy === 0,
  ],
  [
    'EXP-001',
    'NOT x AND y = TRUE compares the conjunction',
    /\(\(\(!\(.*ALReadPermission\)\)&.*ToBoolean\(\)\)==true\)/.test(cs('table-5965')),
  ],
  [
    'TYP-042',
    'Integer / Integer is a Decimal',
    /\(Decimal18\)\(2\)/.test(body('codeunit-5450', '\\w+')) || /\/\( \(Decimal18\)\(2\)/.test(cs('codeunit-5450')),
  ],
  ['TYP-043', 'Integer DIV Integer is an Integer', /\ba = a\/2;/.test(cs('codeunit-10'))],
  [
    'RES-001',
    'a WITH field wins over a global with the same name',
    /Decimal18 adjAmount/.test(cs('report-595')) &&
      /adjExchRateBuffer\.Target\.GetFieldValueSafe\(5, NavType\.Decimal\)\.ToDecimal\(\)!=0/.test(
        body('report-595', 'HandlePostAdjmt'),
      ),
  ],
  [
    'RES-001',
    'a parameter wins over a field of Rec',
    /ALLowercase\(code\)/.test(body('table-348', 'UpdateText')) && !/Rec\./.test(body('table-348', 'UpdateText')),
  ],
  [
    'RES-002',
    'a table function wins over the platform function GETURL',
    /IF GetURL <> ''/.test(al('table-130')) &&
      /Parent\.Rec\.Invoke\(1, new Object\[\]\{\}\)\)!=@""/.test(cs('table-130')) &&
      !/ALGetUrl/i.test(cs('table-130')),
  ],
  [
    'OBJ-003',
    `a codeunit's Rec exists only in OnRun: used in ${sum.recInOnRun} OnRun triggers and ${sum.recElsewhere} other functions`,
    sum.recInOnRun > 200 && sum.recElsewhere === 0,
  ],
  [
    'OBJ-016',
    'INSERT(TRUE) runs OnInsert on a temporary record: the value it sets is required two lines later',
    /TempDimensionSetEntry\.INSERT\(TRUE\)/.test(source('codeunit-5468', 'GetDimensionSetFromJSON')) &&
      !/Value ID/.test(source('codeunit-5468', 'GetDimensionSetFromJSON')) &&
      /"Dimension Value ID" :=/.test(source('table-480', 'OnInsert')) &&
      /TESTFIELD\("Dimension Value ID"\)/.test(source('table-480', 'GetDimensionSetID')),
  ],
  [
    'PRP-030',
    "SubPageLink and RunPageLink name the target page's field first: field 1 is set to 36 on page 42 and to 18 on page 21, which only the target table can hold",
    /<SubFormLink [^>]*FieldID="1" FilterType="CONST" FilterValue="36"/.test(xml('page-42')) &&
      /<Field ID="1" Datatype="Option"/.test(xml('table-36')) &&
      /<RunFormLink>\s*<TableFilters [^>]*FieldID="1" FilterType="CONST" FilterValue="18"/.test(xml('page-21')) &&
      /<Field ID="1" Datatype="Integer"[^>]*Name="Table ID"/.test(xml('table-352')),
  ],
  [
    'PRP-030',
    `links read from the right tables join fields of one type: ${links.page[0]} on pages, ${links.page[1]} do not; ${links.report[0]} in reports, ${links.report[1]} do not`,
    links.page[0] > 3000 && links.page[1] <= 1 && links.report[0] > 700 && links.report[1] === 0,
  ],
  [
    'PRP-030',
    `DataItemLinkReference counts, not the parent: read from the parent, ${links.parent[1]} of ${links.parent[0] + links.parent[1]} links join different types`,
    links.parent[1] > 100,
  ],
  [
    'PRP-034',
    `ProviderID: ${links.part[0]} links fit the part it names, ${links.part[1]} do not; ${links.ownTable[1]} do not fit the page's own table`,
    links.part[0] > 100 && links.part[1] === 0 && links.ownTable[1] > 50,
  ],
  [
    'PRP-021',
    'ColumnFilter is stored with the number of a column',
    [...listings].some(
      (f) =>
        f.startsWith('query-') &&
        f.endsWith('.xml') &&
        /<ColumnFilter>[\s\S]*?<ColumnID>\d+<\/ColumnID>\s*<\/ColumnFilter>/.test(xml(f.slice(0, -4))),
    ),
  ],
  ['OBJ-053', `a query column is called after its field: ${columnNames} names with signs replaced`, columnNames > 200],
  [
    'OBJ-053',
    `a column that counts has no field and is called Count_, unless it has a name of its own: ${counted.unnamed} times`,
    counted.unnamed > 2 && counted.withField === 0,
  ],
  [
    'PRP-017',
    'Balance at Date and Net Change of table 15 differ in UPPERLIMIT only, stored as OnlyMaxLimit',
    limits('Balance at Date') === 1 && limits('Net Change') === 0,
  ],
  [
    'RES-003',
    'a field wins over a platform function without parameters: TableName on a page of table Field',
    /\bTableName\b/.test(al('page-6218')) &&
      /Rec\.GetFieldValueSafe\(3, NavType\.Text\)/.test(cs('page-6218')) &&
      !/ALTableName/.test(cs('page-6218')),
  ],
  ['EXP-022', `a record field may be passed by reference: ${sum.byRef} times`, sum.byRef > 1000],
  ['DCL-012', `the translator's note is stored as language 1: ${sum.notes} times`, sum.notes > 1000],
  ['LEX-004', `the longest name has ${sum.longest} characters`, sum.longest === 128],
];
for (const [rule, what, ok] of checks) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${rule} ${what}`);
}
process.exit(checks.every((c) => c[2]) ? 0 : 1);
