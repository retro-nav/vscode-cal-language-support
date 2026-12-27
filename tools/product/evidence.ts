// Proves language rules from CRONUS: compares C/AL with the C# that NAV's own compiler made of it.
import { readFileSync, readdirSync } from 'node:fs';

const DIR = '.cache/nav2018-product/database';
const al = (o: string) => readFileSync(`${DIR}/objects/${o}.code`, 'utf8');
const cs = (o: string) => readFileSync(`${DIR}/csharp/${o}.cs`, 'utf8');
const xml = (o: string) => readFileSync(`${DIR}/objects/${o}.xml`, 'utf8');
/** The compiled body of one function or trigger. */
const body = (o: string, name: string) => {
  const s = cs(o), i = s.search(new RegExp(`class ${name}_Scope\\w* :`));
  if (i < 0) throw new Error(`${o}: no ${name}`);
  const e = s.indexOf('\n    }', i), run = s.indexOf('override void OnRun()', i);
  return s.slice(run < 0 || run > e ? i : run, e);
};
/** The C/AL lines of one function. */
const source = (o: string, name: string) => al(o).split(/\n(?=\S)/).find(f => f.startsWith(`${name}(`)) ?? '';

const listings = new Set(readdirSync(`${DIR}/objects`));
const sum = { plain: 0, andOr: 0, lazy: 0, notes: 0, longest: 0, byRef: 0, recInOnRun: 0, recElsewhere: 0 };
for (const f of readdirSync(`${DIR}/csharp`)) {
  const s = readFileSync(`${DIR}/csharp/${f}`, 'utf8');
  const usesIn = !listings.has(f.replace('.cs', '.code')) || /\bIN\b/i.test(readFileSync(`${DIR}/objects/${f.replace('.cs', '.code')}`, 'utf8'));
  if (!usesIn) sum.plain++;
  for (const line of s.split('\n')) {
    if (!usesIn && line.includes('CStmtHit(')) sum.andOr += line.split(/\)[&|]\(/).length - 2;
    if (!usesIn && !line.includes('__candidate') && /&&|\|\|/.test(line.replace(/"(?:[^"]|"")*"/g, ''))) sum.lazy++;
  }
  sum.notes += s.split('new Int32[] {1,').length - 1;
  sum.byRef += [...s.matchAll(/new ByRef<\w+>\(delegate\(\)\{[^}]*GetFieldValueSafe/g)].length;
  for (const m of s.matchAll(/(?:NavTextConstant|NavText|NavCode|Decimal18|Int32|Boolean) (\w+)(?= =|;)/g)) sum.longest = Math.max(sum.longest, m[1].length);
  if (/NavCodeunitOptions\(\d+, [1-9]/.test(s))
    for (const m of s.matchAll(/\n    (?:private|public) (?:sealed )?class (\w+?)_Scope\w* :([\s\S]*?)\n    \}/g)) {
      if (!/\brec\.Target\./.test(m[2])) continue;
      if (m[1] === 'OnRun') sum.recInOnRun++;
      else if (!/NavRecordHandle rec;/.test(m[2])) sum.recElsewhere++;
    }
}

const checks: [rule: string, what: string, ok: boolean][] = [
  ['EXP-050', `AND and OR evaluate both sides: in ${sum.plain} objects without IN, lists of CASE values aside, ${sum.andOr} compiled with & or |, ${sum.lazy} with && or ||`, sum.andOr > 1000 && sum.lazy === 0],
  ['EXP-001', 'NOT x AND y = TRUE compares the conjunction', /\(\(\(!\(.*ALReadPermission\)\)&.*ToBoolean\(\)\)==true\)/.test(cs('table-5965'))],
  ['TYP-042', 'Integer / Integer is a Decimal', /\(Decimal18\)\(2\)/.test(body('codeunit-5450', '\\w+')) || /\/\( \(Decimal18\)\(2\)/.test(cs('codeunit-5450'))],
  ['TYP-043', 'Integer DIV Integer is an Integer', /\ba = a\/2;/.test(cs('codeunit-10'))],
  ['RES-001', 'a WITH field wins over a global with the same name', /Decimal18 adjAmount/.test(cs('report-595')) && /adjExchRateBuffer\.Target\.GetFieldValueSafe\(5, NavType\.Decimal\)\.ToDecimal\(\)!=0/.test(body('report-595', 'HandlePostAdjmt'))],
  ['RES-001', 'a parameter wins over a field of Rec', /ALLowercase\(code\)/.test(body('table-348', 'UpdateText')) && !/Rec\./.test(body('table-348', 'UpdateText'))],
  ['RES-002', 'a table function wins over the platform function GETURL', /IF GetURL <> ''/.test(al('table-130')) && /Parent\.Rec\.Invoke\(1, new Object\[\]\{\}\)\)!=@""/.test(cs('table-130')) && !/ALGetUrl/i.test(cs('table-130'))],
  ['OBJ-003', `a codeunit's Rec exists only in OnRun: used in ${sum.recInOnRun} OnRun triggers and ${sum.recElsewhere} other functions`, sum.recInOnRun > 200 && sum.recElsewhere === 0],
  ['OBJ-016', 'INSERT(TRUE) runs OnInsert on a temporary record: the value it sets is required two lines later',
    /TempDimensionSetEntry\.INSERT\(TRUE\)/.test(source('codeunit-5468', 'GetDimensionSetFromJSON')) && !/Value ID/.test(source('codeunit-5468', 'GetDimensionSetFromJSON')) &&
    /"Dimension Value ID" :=/.test(source('table-480', 'OnInsert')) && /TESTFIELD\("Dimension Value ID"\)/.test(source('table-480', 'GetDimensionSetID'))],
  ['PRP-030', 'SubPageLink and RunPageLink name the target page\'s field first: field 1 is set to 36 on page 42 and to 18 on page 21, which only the target table can hold',
    /<SubFormLink [^>]*FieldID="1" FilterType="CONST" FilterValue="36"/.test(xml('page-42')) && /<Field ID="1" Datatype="Option"/.test(xml('table-36')) &&
    /<RunFormLink>\s*<TableFilters [^>]*FieldID="1" FilterType="CONST" FilterValue="18"/.test(xml('page-21')) && /<Field ID="1" Datatype="Integer"[^>]*Name="Table ID"/.test(xml('table-352'))],
  ['RES-003', 'a field wins over a platform function without parameters: TableName on a page of table Field', /\bTableName\b/.test(al('page-6218')) && /Rec\.GetFieldValueSafe\(3, NavType\.Text\)/.test(cs('page-6218')) && !/ALTableName/.test(cs('page-6218'))],
  ['EXP-022', `a record field may be passed by reference: ${sum.byRef} times`, sum.byRef > 1000],
  ['DCL-012', `the translator's note is stored as language 1: ${sum.notes} times`, sum.notes > 1000],
  ['LEX-004', `the longest name has ${sum.longest} characters`, sum.longest === 128],
];
for (const [rule, what, ok] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${rule} ${what}`);
process.exit(checks.every(c => c[2]) ? 0 : 1);
