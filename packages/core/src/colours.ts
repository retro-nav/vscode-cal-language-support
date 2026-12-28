import type { Binding } from './binder.ts';
import { type NumberRanges, isOurs } from './ours.ts';

/** Only names that every theme knows (F-HL-2). `global`, `temporary` and `outside` are ours, for those who want to tell them apart. */
export const COLOURS = ['parameter', 'variable', 'property', 'function', 'enumMember', 'class'] as const;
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
export interface Colour {
  type: (typeof COLOURS)[number];
  shades: (typeof SHADES)[number][];
}

/** How a name is coloured, or undefined to leave it as the grammar has it: what is not known never looks like an error. */
export function colour(b: Binding, text: string, ranges: NumberRanges = []): Colour | undefined {
  const { meaning: m } = b;
  const shades: Colour['shades'] = [];
  const as = (type: Colour['type'], ...more: Colour['shades']): Colour => ({ type, shades: [...more, ...shades] });
  if (b.declares) {
    shades.push('declaration');
  }
  if (b.writes) {
    shades.push('modification');
  }
  // A field of ours in the table of somebody else is ours (F-WSP-12).
  const ids =
    m.is === 'field'
      ? [m.field.id, m.table.id]
      : m.is === 'function'
        ? [m.object.id]
        : m.is === 'object'
          ? [m.object?.id ?? m.id]
          : [];
  if (ids.length && !ids.some((id) => isOurs(ranges, id))) {
    shades.push('outside');
  }
  switch (m.is) {
    case 'variable': {
      const { variable: v } = m;
      if (v.constant) {
        shades.push('readonly');
      }
      if (v.type.temporary) {
        shades.push('temporary');
      }
      if (v.scope === 'parameter') {
        return as('parameter');
      }
      return v.scope === 'system'
        ? as('variable', 'defaultLibrary')
        : v.scope === 'local' || v.scope === 'return value'
          ? as('variable')
          : as('variable', 'global');
    }
    case 'field':
      return m.field.obsolete || m.table.obsolete ? as('property', 'deprecated') : as('property');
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
      return /^(?:\w+\s*)?\d+$/.test(text) && text !== m.object?.name
        ? undefined
        : m.object?.obsolete
          ? as('class', 'deprecated')
          : as('class');
    default:
      return undefined;
  }
}
