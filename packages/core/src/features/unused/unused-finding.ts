import { type FindingKey, onOneLine } from '../baseline/finding-key.ts';
import { type NumberRanges, isOwnNumber } from '../../declarations/number-ranges.ts';
import type { ObjectDeclaration } from '../../declarations/declarations.ts';
import type { RuleCode, Severity } from '../rules/code-rules.ts';
import { type CheckSettings, severityFor } from '../rules/rule-judge.ts';
import type { DeclaredThing } from './file-uses.ts';
import type { Unused } from './unused-in-project.ts';

const RULES = {
  object: 'unused-object',
  field: 'unused-field',
  function: 'unused-function',
} as const satisfies Record<DeclaredThing['kind'], RuleCode>;

export interface UnusedFinding {
  code: RuleCode;
  severity: Severity;
  details: string[];
  key: FindingKey;
}

/** Whether any rule asks for what nothing uses: finding it takes time. */
export const wantsUnused = ({ rules }: CheckSettings): boolean =>
  rules !== undefined && Object.values(RULES).some((code) => rules.rules[code] !== 'off');

/** A field of ours in a table of somebody else is ours (F-WSP-12). */
export const isOurThing = (
  ranges: NumberRanges,
  { kind, object, id }: Pick<DeclaredThing, 'kind' | 'object' | 'id'>,
): boolean => isOwnNumber(ranges, object.id) || (kind === 'field' && isOwnNumber(ranges, id));

/** What the rules of the project say about something unused; undefined where there is a reason to keep it, or no rule counts. */
export function unusedFinding(thing: Unused, { rules }: CheckSettings): UnusedFinding | undefined {
  const code = RULES[thing.kind];
  const severity =
    rules && !thing.kept
      ? severityFor(rules, code, { type: thing.object.type, isInside: (ranges) => isOurThing(ranges, thing) })
      : undefined;
  return severity && { code, severity, details: [wordsFor(thing)], key: keyOf(thing, code) };
}

function wordsFor({ kind, name, object, state }: Unused): string {
  if (kind !== 'object') {
    return name;
  }
  const words = `${object.type} ${object.id} '${name}'`;
  return state === 'named only' ? `${words}: it is declared as a variable or stands in permissions, no more` : words;
}

const placeOfField = (id: number | undefined) => `fields ${id}`;

/** The thing itself, whatever its state is, so that a change between the states is nothing new. */
const keyOf = ({ kind, name, id, object }: Unused, code: RuleCode): FindingKey => ({
  object: `${object.type} ${object.id}`,
  place: { object: '', field: placeOfField(id), function: onOneLine(name) }[kind],
  code,
  text: onOneLine(name),
});

/** Where the object has now what a key names. Undefined when it is not there any more, or has another name. */
export function placeOfUnused(
  { code, place, text }: FindingKey,
  object: ObjectDeclaration | undefined,
): number | undefined {
  const isSame = ({ name }: { name: string }) => onOneLine(name) === text;
  switch (code) {
    case 'unused-object':
      return object && isSame(object) ? object.at : undefined;
    case 'unused-field':
      return object?.fields.find((field) => place === placeOfField(field.id) && isSame(field))?.at;
    default:
      return object?.functions.find(isSame)?.at;
  }
}
