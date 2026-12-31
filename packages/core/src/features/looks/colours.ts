import type { Binding, Meaning, Variable } from '../../meaning/binding/binding.ts';
import { type NumberRanges, isOwnNumber } from '../../declarations/number-ranges.ts';

/** Only names that every theme knows (F-HL-2). */
export const COLOURS = ['parameter', 'variable', 'property', 'function', 'enumMember', 'class'] as const;
/** `global`, `temporary` and `outside` are ours, for those who want to tell them apart. */
export const SHADES = [
  'declaration',
  'readonly',
  'modification',
  'defaultLibrary',
  'deprecated',
  'global',
  'temporary',
  'outside',
] as const;
type ColourType = (typeof COLOURS)[number];
type Shade = (typeof SHADES)[number];
export interface Colour {
  type: ColourType;
  shades: Shade[];
}

/** How a name is coloured, or undefined to leave it as the grammar has it: what is not known never looks like an error. */
export function colourOf(name: Binding, text: string, ranges: NumberRanges = []): Colour | undefined {
  const own = meaningColour(name.meaning, text);
  if (!own) {
    return undefined;
  }
  const shades = [...own.shades];
  if (name.declares) {
    shades.push('declaration');
  }
  if (name.writes) {
    shades.push('modification');
  }
  if (isOutside(name.meaning, ranges)) {
    shades.push('outside');
  }
  if (name.meaning.is === 'variable') {
    shades.push(...variableShades(name.meaning.variable));
  }
  return { type: own.type, shades };
}

const as = (type: ColourType, ...shades: Shade[]): Colour => ({ type, shades });

function meaningColour(meaning: Meaning, text: string): Colour | undefined {
  switch (meaning.is) {
    case 'variable':
      return scopeColour(meaning.variable.scope);
    case 'field':
      return meaning.field.obsolete || meaning.table.obsolete ? as('property', 'deprecated') : as('property');
    case 'column':
    case 'control':
      return as('property');
    case 'function':
      return as('function');
    case 'platform function':
    case 'trigger event':
      return as('function', 'defaultLibrary');
    // A number stays a number, whatever stands behind it.
    case 'option':
      return /^\d+$/.test(text) ? undefined : as('enumMember');
    case 'object':
      if (/^(?:\w+\s*)?\d+$/.test(text) && text !== meaning.object?.name) {
        return undefined;
      }
      return meaning.object?.obsolete ? as('class', 'deprecated') : as('class');
    default:
      return undefined;
  }
}

function scopeColour(scope: Variable['scope']): Colour {
  switch (scope) {
    case 'parameter':
      return as('parameter');
    case 'system':
      return as('variable', 'defaultLibrary');
    case 'local':
    case 'return value':
      return as('variable');
    default:
      return as('variable', 'global');
  }
}

function variableShades({ constant, type }: Variable): Shade[] {
  const shades: Shade[] = [];
  if (constant) {
    shades.push('readonly');
  }
  if (type.temporary) {
    shades.push('temporary');
  }
  return shades;
}

function isOutside(meaning: Meaning, ranges: NumberRanges): boolean {
  const ids = owningNumbers(meaning);
  return ids.length > 0 && !ids.some((id) => isOwnNumber(ranges, id));
}
function owningNumbers(meaning: Meaning): (number | undefined)[] {
  switch (meaning.is) {
    // A field of ours in the table of somebody else is ours (F-WSP-12).
    case 'field':
      return [meaning.field.id, meaning.table.id];
    case 'function':
      return [meaning.object.id];
    case 'object':
      return [meaning.object?.id ?? meaning.id];
    default:
      return [];
  }
}
