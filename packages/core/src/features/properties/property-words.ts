import type { ValueKind } from '../../parser/property-kinds.ts';
import { depthOf, isInside } from './value-text.ts';

const FORMULAS = ['Sum', 'Average', 'Exist', 'Count', 'Min', 'Max', 'Lookup'];
const COMPARISONS = ['FIELD', 'CONST', 'FILTER'];

const OPEN_WHERE = /\bWHERE\s*\(/i;
const LAST_ELSE = /\bELSE\b(?![\s\S]*\bELSE\b)/i;
const LEADING_CONDITION = /^IF\s*\((?:[^()]|\([^()]*\))*\)\s*/i;

/** The words that can follow what stands before them in a value. */
export function wordsAfter(kind: ValueKind, before: string): string[] {
  const text = before.trimEnd();
  const endsWithBlank = text.length < before.length;
  if (kind === 'formula' && (!text || text === '-')) {
    return FORMULAS;
  }
  const depth = depthOf(text);
  if (text.endsWith('=') && depth <= 2 && !isInside(text, 'FILTER')) {
    return COMPARISONS;
  }
  switch (kind) {
    case 'view':
      return depth === 0 ? viewWords(text) : [];
    case 'formula':
      return depth === 1 && endsWithBlank ? formulaWords(text) : [];
    case 'relation':
      return depth === 0 ? relationWords(text, endsWithBlank) : [];
    default:
      return [];
  }
}

function viewWords(text: string): string[] {
  if (!text) {
    return ['SORTING', 'WHERE'];
  }
  if (OPEN_WHERE.test(text)) {
    return [];
  }
  if (/\bORDER\s*\(/i.test(text)) {
    return ['WHERE'];
  }
  return /\bSORTING\s*\(/i.test(text) ? ['ORDER', 'WHERE'] : ['SORTING', 'ORDER', 'WHERE'];
}

const formulaWords = (text: string): string[] => (/[(=,.]$/.test(text) || OPEN_WHERE.test(text) ? [] : ['WHERE']);

function relationWords(text: string, endsWithBlank: boolean): string[] {
  const target = text
    .slice(Math.max(0, text.search(LAST_ELSE)))
    .replace(/^ELSE\b\s*/i, '')
    .replace(LEADING_CONDITION, '');
  if (!target) {
    return text.endsWith(')') ? [] : ['IF'];
  }
  if (!endsWithBlank || /[.,]$/.test(text)) {
    return [];
  }
  const words = OPEN_WHERE.test(target) ? [] : ['WHERE'];
  return /^IF\s*\(/i.test(text) ? [...words, 'ELSE'] : words;
}
