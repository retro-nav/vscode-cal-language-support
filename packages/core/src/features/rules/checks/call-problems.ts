import type { LanguageText } from '../../../declarations/constant.ts';
import type { ObjectDeclaration } from '../../../declarations/declarations.ts';
import { certainValueNumbersIn } from '../../../declarations/placeholders.ts';
import { NOTE } from '../../../declarations/text-constants.ts';
import type { Placed } from '../../../document/document.ts';
import { endOf } from '../../../document/place-queries.ts';
import type { Meaning, Variable } from '../../../meaning/binding/binding.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';

/** SEM-051, 053, 055, 056, 057, 072 */
export type CallProblemCode =
  | 'field-not-calculated'
  | 'too-many-key-values'
  | 'filter-as-value'
  | 'formula-in-one-language'
  | 'placeholder-without-value'
  | 'untranslated-name';

type CallProblem = CodeProblem<CallProblemCode>;

/** What the checks need to know beside the names in the code. */
export interface KnownDeclarations {
  /** Undefined unless everything about it is known. */
  table(id: number): ObjectDeclaration | undefined;
  textsOf(variable: Variable): LanguageText[];
}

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
    if (name === 'setrange') {
      return this.filtersAsValues(call);
    }
    if (called.function.form !== 'global') {
      return [];
    }
    if (name === 'calcdate') {
      return this.formulasInOneLanguage(call);
    }
    return [...this.placeholderProblems(call), ...(SHOWING.has(name) ? this.untranslatedNames(call.values) : [])];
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

  /** SEM-055 */
  private filtersAsValues({ values }: Call): CallProblem[] {
    return values
      .filter((value) => value.node.kind === SyntaxKind.String && FILTER_SIGN.test(this.textOf(value)))
      .map((value) => problemAt('filter-as-value', value, [FILTER_SIGN.exec(this.textOf(value))?.[0] ?? '']));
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
    const texts = values[0] && this.shownTexts(values[0]);
    if (first === undefined || !texts?.length) {
      return [];
    }
    const given = values.slice(first).length;
    const missing = texts.flatMap(certainValueNumbersIn).filter((number) => number > given);
    return missing.length ? [problemAt('placeholder-without-value', values[0], [`%${Math.min(...missing)}`])] : [];
  }

  /** In every language, without the note; undefined when nobody knows the text before the program runs. */
  private shownTexts(place: Placed): string[] | undefined {
    if (place.node.kind === SyntaxKind.String) {
      return [this.textOf(place)];
    }
    const meaning = this.types.certain(place)?.meaning;
    return meaning?.is === 'variable'
      ? this.known.textsOf(meaning.variable).flatMap(({ language, text }) => (language === NOTE ? [] : [text]))
      : undefined;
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

/** `...` is no range, but three dots. */
const FILTER_SIGN = /\*|(?<!\.)\.\.(?!\.)/;

const problemAt = (code: CallProblemCode, place: Placed, details: string[]): CallProblem => ({
  code,
  start: place.start,
  end: endOf(place),
  details,
});
