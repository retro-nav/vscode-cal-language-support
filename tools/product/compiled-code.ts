import { compiledObjects, compiledOf, hasListing, listingOf } from './cronus.ts';

/** What the compiled C# of all objects shows, counted. */
export interface CompiledCounts {
  /** Objects without `IN`: only there `&&` and `||` could come from `AND` and `OR`. */
  objectsWithoutIn: number;
  fullOperators: number;
  shortOperators: number;
  translatorNotes: number;
  longestName: number;
  fieldsByReference: number;
  recInOnRun: number;
  recElsewhere: number;
}

const DECLARED_NAME = /(?:NavTextConstant|NavText|NavCode|Decimal18|Int32|Boolean) (\w+)(?= =|;)/g;
const FIELD_BY_REFERENCE = /new ByRef<\w+>\(delegate\(\)\{[^}]*GetFieldValueSafe/g;
const SCOPE_CLASS = /\n {4}(?:private|public) (?:sealed )?class (\w+?)_Scope\w* :([\s\S]*?)\n {4}\}/g;
const CODEUNIT_WITH_TABLE = /NavCodeunitOptions\(\d+, [1-9]/;

export function countCompiled(): CompiledCounts {
  const counts: CompiledCounts = {
    objectsWithoutIn: 0,
    fullOperators: 0,
    shortOperators: 0,
    translatorNotes: 0,
    longestName: 0,
    fieldsByReference: 0,
    recInOnRun: 0,
    recElsewhere: 0,
  };
  for (const object of compiledObjects()) {
    const code = compiledOf(object);
    const isWithoutIn = hasListing(object) && !/\bIN\b/i.test(listingOf(object));
    if (isWithoutIn) {
      counts.objectsWithoutIn++;
      countOperators(code, counts);
    }
    counts.translatorNotes += code.split('new Int32[] {1,').length - 1;
    counts.fieldsByReference += [...code.matchAll(FIELD_BY_REFERENCE)].length;
    for (const [, name] of code.matchAll(DECLARED_NAME)) {
      counts.longestName = Math.max(counts.longestName, name.length);
    }
    if (CODEUNIT_WITH_TABLE.test(code)) {
      countRec(code, counts);
    }
  }
  return counts;
}

function countOperators(code: string, counts: CompiledCounts) {
  for (const line of code.split('\n')) {
    if (line.includes('CStmtHit(')) {
      counts.fullOperators += line.split(/\)[&|]\(/).length - 2;
    }
    // The compiler makes `__candidate` of the values of a CASE.
    if (!line.includes('__candidate') && /&&|\|\|/.test(line.replace(/"(?:[^"]|"")*"/g, ''))) {
      counts.shortOperators++;
    }
  }
}

/** Where the implicit `Rec` of a codeunit is used. */
function countRec(code: string, counts: CompiledCounts) {
  for (const [, name, body] of code.matchAll(SCOPE_CLASS)) {
    if (!/\brec\.Target\./.test(body)) {
      continue;
    }
    const isOwnVariable = /NavRecordHandle rec;/.test(body);
    if (name === 'OnRun') {
      counts.recInOnRun++;
    } else if (!isOwnVariable) {
      counts.recElsewhere++;
    }
  }
}
