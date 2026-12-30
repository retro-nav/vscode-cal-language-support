import type { FieldDeclaration } from '../../../declarations/declarations.ts';
import { certainValueNumbersIn } from '../../../declarations/placeholders.ts';
import type { Placed } from '../../../document/document.ts';
import { endOf, isName } from '../../../document/place-queries.ts';
import type { Meaning } from '../../../meaning/binding/binding.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { UNKNOWN, typeOf } from '../../../platform/types.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import type { KnownTables } from './record-calls.ts';
import { type KnownTexts, shownTexts } from './shown-texts.ts';

/** SEM-051, 053, 054, 055, 056, 057, 061, 072 */
export type CallProblemCode =
  | 'field-not-calculated'
  | 'too-many-key-values'
  | 'filter-as-value'
  | 'formula-in-one-language'
  | 'placeholder-without-value'
  | 'untranslated-name'
  | 'temporary-record-for-page'
  | 'fields-do-not-fit'
  | 'value-as-filter'
  | 'text-not-translatable'
  | 'needless-strsubstno';

type CallProblem = CodeProblem<CallProblemCode>;

/** What the checks need to know beside the names in the code. */
export interface KnownDeclarations extends KnownTables, KnownTexts {}

type PlatformCall = Extract<Meaning, { is: 'platform function' }>;
interface Call {
  /** In small letters. */
  name: string;
  called: PlatformCall;
  place: Placed;
  values: Placed[];
}

/** Functions of the platform that show a text or build one, and which of their arguments is the first value for it. */
const FIRST_VALUE = new Map([
  ['message', 1],
  ['error', 1],
  ['strsubstno', 1],
  ['confirm', 2],
]);
const SHOWING = new Set(['message', 'error', 'confirm']);
const CALCULATING = new Set(['calcfields', 'setautocalcfields']);
const NAMES_FOR_DEVELOPERS = new Map([
  ['fieldname', 'FIELDCAPTION'],
  ['tablename', 'TABLECAPTION'],
]);

/** Calls of the platform that C/SIDE accepts, and that fail or do something else than they seem to. */
export function callProblems(code: Placed, types: ExpressionTypes, known: KnownDeclarations): CallProblem[] {
  return new CallChecker(types, known).check(code);
}

class CallChecker {
  private readonly types: ExpressionTypes;
  private readonly known: KnownDeclarations;

  constructor(types: ExpressionTypes, known: KnownDeclarations) {
    this.types = types;
    this.known = known;
  }

  check(code: Placed): CallProblem[] {
    const found: CallProblem[] = [];
    const waiting = [code];
    for (let place = waiting.pop(); place; place = waiting.pop()) {
      if (!place.node.children) {
        continue;
      }
      const call = this.callAt(place);
      if (call) {
        found.push(...this.problemsOf(call));
      }
      waiting.push(...partsOf(place));
    }
    return found;
  }

  private callAt(place: Placed): Call | undefined {
    const isBare = place.node.kind === SyntaxKind.Ident;
    if ((!isBare && place.node.kind !== SyntaxKind.Postfix) || place.node.hasProblem) {
      return undefined;
    }
    const parts = isBare ? [place] : partsOf(place);
    const last = parts[parts.length - 1];
    const isCall = last.node.kind === SyntaxKind.Arguments;
    const called = this.types.certain(isCall ? parts[parts.length - 2] : last)?.meaning;
    return called?.is === 'platform function'
      ? { name: foldCase(called.function.name), called, place, values: isCall ? valuesIn(last) : [] }
      : undefined;
  }

  private problemsOf(call: Call): CallProblem[] {
    const { name, called } = call;
    if (called.owner === 'Record' && CALCULATING.has(name)) {
      return this.fieldsNotCalculated(call);
    }
    if (called.owner === 'Record' && name === 'get') {
      return this.tooManyKeyValues(call);
    }
    if (called.owner === 'Record' && name === 'transferfields') {
      return this.fieldsOfOtherTypes(call);
    }
    if (called.owner === 'Record' && name === 'setfilter') {
      return this.valuesAsFilters(call);
    }
    if (called.owner === 'Page' && name === 'setrecord') {
      return this.temporaryRecords(call);
    }
    if (name === 'setrange') {
      return this.filtersAsValues(call);
    }
    if (called.function.form !== 'global') {
      return [];
    }
    if (name === 'calcdate') {
      return this.formulasInOneLanguage(call);
    }
    return [...this.placeholderProblems(call), ...(SHOWING.has(name) ? this.shownProblems(call) : [])];
  }

  private textOf = (place: Placed) => this.types.textOf(place);

  // ---- records

  /** SEM-051 */
  private fieldsNotCalculated({ values }: Call): CallProblem[] {
    return values
      .filter((value) => {
        const meaning = this.types.certain(value)?.meaning;
        const isStored = meaning?.is === 'field' && ['Normal', 'FlowFilter'].includes(meaning.field.class);
        return isStored && this.types.of(value).kind !== 'BLOB';
      })
      .map((value) => problemAt('field-not-calculated', value, [this.textOf(value)]));
  }

  /** SEM-053 */
  private tooManyKeyValues({ called, place, values }: Call): CallProblem[] {
    const table = called.table ? this.known.table(called.table) : undefined;
    return table?.keyLength && values.length > table.keyLength
      ? [problemAt('too-many-key-values', place, [table.name, `${table.keyLength}`, `${values.length}`])]
      : [];
  }

  /** SEM-061 */
  private temporaryRecords({ values }: Call): CallProblem[] {
    return values
      .filter((value) => this.types.of(value).temporary)
      .map((value) => problemAt('temporary-record-for-page', value, [this.textOf(value)]));
  }

  /** SEM-054. With `FALSE` the primary key stays as it is, and nobody asks here which fields it has. */
  private fieldsOfOtherTypes({ called, place, values: [from, withKey] }: Call): CallProblem[] {
    const { id, kind } = from ? this.types.of(from) : UNKNOWN;
    const [source, target] = [id, called.table].map((table) => (table ? this.known.table(table) : undefined));
    if (kind !== 'Record' || !source || !target || (withKey && withKey.node.kind !== SyntaxKind.True)) {
      return [];
    }
    const wanted = new Map(target.fields.map((field) => [field.id, field]));
    for (const field of source.fields) {
      const other = wanted.get(field.id);
      if (other && isStored(field) && isStored(other) && !canTake(other, field)) {
        const types = [field, other].map(({ type }) => typeOf(type).kind);
        return [problemAt('fields-do-not-fit', place, [`${field.id}`, types[0], types[1]])];
      }
    }
    return [];
  }

  /** SEM-055 */
  private filtersAsValues({ values }: Call): CallProblem[] {
    return values
      .filter((value) => value.node.kind === SyntaxKind.String && FILTER_SIGN.test(this.textOf(value)))
      .map((value) => problemAt('filter-as-value', value, [FILTER_SIGN.exec(this.textOf(value))?.[0] ?? '']));
  }

  /** SEM-078: only an ordinary field as it is. In a text that is joined, somebody has thought of the filter. */
  private valuesAsFilters({ values: [, filter, ...inserted] }: Call): CallProblem[] {
    if (!filter || inserted.length) {
      return [];
    }
    const isPath = isName(filter) || filter.node.kind === SyntaxKind.Postfix;
    const meaning = isPath ? this.types.certain(filter)?.meaning : undefined;
    const isText = ['text', 'code'].includes(foldCase(this.types.of(filter).kind));
    return meaning?.is === 'field' && isText && isStored(meaning.field) && !HOLDS_FILTER.test(meaning.field.name)
      ? [problemAt('value-as-filter', filter, [this.textOf(filter)])]
      : [];
  }

  // ---- texts

  /** SEM-056 */
  private formulasInOneLanguage({ values: [formula] }: Call): CallProblem[] {
    const isWritten = formula?.node.kind === SyntaxKind.String;
    const text = isWritten ? this.textOf(formula) : '';
    return /[A-Za-z]/.test(text) && !text.includes('<') ? [problemAt('formula-in-one-language', formula, [text])] : [];
  }

  /** SEM-057. A value too many does no harm, and CRONUS has 93 of them. */
  private placeholderProblems({ name, values }: Call): CallProblem[] {
    const first = FIRST_VALUE.get(name);
    const texts = values[0] && shownTexts(values[0], this.types, this.known);
    if (first === undefined || !texts?.length) {
      return [];
    }
    const given = values.slice(first).length;
    const missing = texts.flatMap(certainValueNumbersIn).filter((number) => number > given);
    return missing.length ? [problemAt('placeholder-without-value', values[0], [`%${Math.min(...missing)}`])] : [];
  }

  private shownProblems({ name, values }: Call): CallProblem[] {
    const [text] = values;
    const isFilledIn = text && this.callAt(text)?.name === 'strsubstno';
    return [
      ...this.untranslatedNames(values),
      ...(text ? this.untranslatableTexts(text) : []),
      ...(isFilledIn ? [problemAt('needless-strsubstno', text, [name.toUpperCase()])] : []),
    ];
  }

  /** SEM-079: also inside a text that is joined or filled in on the spot. */
  private untranslatableTexts(text: Placed): CallProblem[] {
    if (text.node.kind === SyntaxKind.String) {
      return WORD.test(this.textOf(text).replace(ADDRESS, '')) ? [problemAt('text-not-translatable', text, [])] : [];
    }
    if (text.node.kind === SyntaxKind.Sum || text.node.kind === SyntaxKind.Parenthesized) {
      return valuesIn(text).flatMap((part) => this.untranslatableTexts(part));
    }
    const call = this.callAt(text);
    return call?.name === 'strsubstno' && call.values[0] ? this.untranslatableTexts(call.values[0]) : [];
  }

  /** SEM-072: also inside a text that is joined or filled in on the spot. */
  private untranslatedNames(values: Placed[]): CallProblem[] {
    return values.flatMap((value) => {
      if (value.node.kind === SyntaxKind.Sum || value.node.kind === SyntaxKind.Parenthesized) {
        return this.untranslatedNames(valuesIn(value));
      }
      const call = this.callAt(value);
      if (call?.name === 'strsubstno') {
        return this.untranslatedNames(call.values);
      }
      const better = call?.called.owner === 'Record' ? NAMES_FOR_DEVELOPERS.get(call.name) : undefined;
      return better ? [problemAt('untranslated-name', value, [call?.name.toUpperCase() ?? '', better])] : [];
    });
  }
}

const isStored = ({ class: kind, isDisabled }: FieldDeclaration) => kind === 'Normal' && !isDisabled;

/** The same type, or both of them texts. */
function canTake(target: FieldDeclaration, source: FieldDeclaration): boolean {
  const [to, from] = [target, source].map(({ type }) => foldCase(typeOf(type).kind));
  const isText = (kind: string) => kind === 'text' || kind === 'code';
  return !to || !from || to === from || (isText(to) && isText(from));
}

/** Not `kg`, and no address. */
const WORD = /\p{L}{3}/u;
const ADDRESS = /\S+:\/\/\S*/g;
const HOLDS_FILTER = /filter|totaling|formula|range/i;

/** `...` is no range, but three dots. */
const FILTER_SIGN = /\*|(?<!\.)\.\.(?!\.)/;

const problemAt = (code: CallProblemCode, place: Placed, details: string[]): CallProblem => ({
  code,
  start: place.start,
  end: endOf(place),
  details,
});
