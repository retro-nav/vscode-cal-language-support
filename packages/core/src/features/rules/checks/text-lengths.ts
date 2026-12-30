import type { Placed } from '../../../document/document.ts';
import { endOf } from '../../../document/place-queries.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import { type KnownTexts, shownTexts } from './shown-texts.ts';

/** Values that may have more characters than the text they are assigned to has room for (SEM-062). */
export function textsTooLong(code: Placed, types: ExpressionTypes, known: KnownTexts): CodeProblem<'text-too-long'>[] {
  const lengths = new Lengths(types, known);
  const assignments: Placed[] = [];
  const measured = new Set<string>();
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    if (place.node.kind === SyntaxKind.Assignment && !place.node.hasProblem) {
      assignments.push(place);
    }
    const [value] = lengths.valuesOf('strlen', place) ?? [];
    if (value) {
      for (const part of lengths.partsMeasuredWith(value)) {
        measured.add(part);
      }
    }
    waiting.push(...(place.node.children ? partsOf(place) : []));
  }
  return assignments.flatMap((assignment) => {
    const [target, sign, value] = partsOf(assignment);
    const type = types.of(target);
    if (!type.length || type.array || sign.node.kind !== SyntaxKind.Assign || !value) {
      return [];
    }
    const longest = lengths.longest(value, {
      spelling: lengths.spelling(target),
      isCode: foldCase(type.kind) === 'code',
    });
    // Who asks for the length has thought of it.
    if (longest === undefined || longest <= type.length || lengths.isMeasured(value, measured)) {
      return [];
    }
    return [
      { code: 'text-too-long', start: value.start, end: endOf(value), details: [`${longest}`, `${type.length}`] },
    ];
  });
}

/** What gets the value. */
interface Target {
  spelling: string;
  isCode: boolean;
}

class Lengths {
  private readonly types: ExpressionTypes;
  private readonly known: KnownTexts;

  constructor(types: ExpressionTypes, known: KnownTexts) {
    this.types = types;
    this.known = known;
  }

  /** The most characters that a value can have; undefined when nobody knows. A `Code` loses the blanks around it (TYP-036). */
  longest(place: Placed, target?: Target): number | undefined {
    switch (place.node.kind) {
      case SyntaxKind.Parenthesized: {
        const [inside] = valuesIn(place);
        return inside && this.longest(inside, target);
      }
      case SyntaxKind.Sum:
        return this.longestSum(place, target);
    }
    const texts = shownTexts(place, this.types, this.known);
    if (texts?.length) {
      return Math.max(...texts.map((text) => (target?.isCode ? text.trim() : text).length));
    }
    const copied = this.valuesOf('copystr', place);
    return copied ? this.longestCopy(copied) : this.lengthOfType(place);
  }

  /** The arguments, if this is a call of that function of the platform. */
  valuesOf(name: string, place: Placed): Placed[] | undefined {
    const parts = place.node.kind === SyntaxKind.Postfix ? partsOf(place) : [];
    const [called, list] = parts.slice(-2);
    if (list?.node.kind !== SyntaxKind.Arguments) {
      return undefined;
    }
    const meaning = this.types.certain(called)?.meaning;
    return meaning?.is === 'platform function' && foldCase(meaning.function.name) === name ? valuesIn(list) : undefined;
  }

  isMeasured(value: Placed, measured: ReadonlySet<string>): boolean {
    const isSum = value.node.kind === SyntaxKind.Sum || value.node.kind === SyntaxKind.Parenthesized;
    return (
      measured.has(this.spelling(value)) || (isSum && partsOf(value).some((part) => this.isMeasured(part, measured)))
    );
  }

  /** Who asks for the length of `A + B + ','` knows those of `A` and `B`. */
  partsMeasuredWith(value: Placed): string[] {
    const isJoined = value.node.kind === SyntaxKind.Sum || value.node.kind === SyntaxKind.Parenthesized;
    const parts = isJoined ? valuesIn(value).filter(({ node }) => node.kind !== SyntaxKind.String) : [];
    return [this.spelling(value), ...parts.flatMap((part) => this.partsMeasuredWith(part))];
  }

  spelling = (place: Placed): string => foldCase(this.types.textOf(place)).replace(/\s+/g, '');

  /** In `Line := Line + ','` nobody knows how much the text holds already, so only what is added counts. */
  private longestSum(place: Placed, target?: Target): number | undefined {
    let sum = 0;
    const isAdded = (part: Placed) => part.node.kind !== SyntaxKind.Plus && this.spelling(part) !== target?.spelling;
    for (const part of partsOf(place)) {
      const length = isAdded(part) ? this.longest(part) : 0;
      if (length === undefined) {
        return undefined;
      }
      sum += length;
    }
    return sum;
  }

  /** `COPYSTR(Text,1,20)` */
  private longestCopy([text, from, count]: Placed[]): number | undefined {
    const whole = text && this.longest(text);
    const first = from?.node.kind === SyntaxKind.Integer ? Number(this.types.textOf(from)) : undefined;
    const lengths = [whole === undefined || !first ? undefined : Math.max(whole - first + 1, 0)];
    if (count?.node.kind === SyntaxKind.Integer) {
      lengths.push(Number(this.types.textOf(count)));
    } else if (count) {
      return undefined;
    }
    const known = lengths.filter((length) => length !== undefined);
    return known.length ? Math.min(...known) : undefined;
  }

  private lengthOfType(place: Placed): number | undefined {
    const { length, array } = this.types.of(place);
    return array ? undefined : length;
  }
}
