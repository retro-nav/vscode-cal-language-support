import type { Binding } from './binder.ts';

/** Only names that every theme knows (F-HL-2). `global` and `temporary` are ours, for those who want to tell them apart. */
export const COLOURS = ['parameter', 'variable', 'property', 'function', 'enumMember', 'class'] as const;
export const SHADES = ['declaration', 'readonly', 'modification', 'defaultLibrary', 'deprecated', 'global', 'temporary'] as const;
export interface Colour { type: (typeof COLOURS)[number]; shades: (typeof SHADES)[number][] }

/** How a name is coloured, or undefined to leave it as the grammar has it: what is not known never looks like an error. */
export function colour(b: Binding, text: string): Colour | undefined {
  const { meaning: m } = b, shades: Colour['shades'] = [];
  const as = (type: Colour['type'], ...more: Colour['shades']): Colour => ({ type, shades: [...more, ...shades] });
  if (b.declares) shades.push('declaration');
  if (b.writes) shades.push('modification');
  switch (m.is) {
    case 'variable': {
      const { variable: v } = m;
      if (v.constant) shades.push('readonly');
      if (v.type.temporary) shades.push('temporary');
      if (v.scope === 'parameter') return as('parameter');
      return v.scope === 'system' ? as('variable', 'defaultLibrary') : v.scope === 'local' || v.scope === 'return value' ? as('variable') : as('variable', 'global');
    }
    case 'field': return m.field.obsolete || m.table.obsolete ? as('property', 'deprecated') : as('property');
    case 'column': case 'control': return as('property');
    case 'function': return as('function');
    case 'platform function': case 'trigger event': return as('function', 'defaultLibrary');
    // A number stays a number, whatever stands behind it.
    case 'option': return /^\d+$/.test(text) ? undefined : as('enumMember');
    case 'object': return /^(?:\w+\s*)?\d+$/.test(text) && text !== m.object?.name ? undefined : m.object?.obsolete ? as('class', 'deprecated') : as('class');
    default: return undefined;
  }
}
