import { overrides } from './inputs.ts';
import { plain } from './pages.ts';
import { reportProblem } from './problems.ts';

const unknownTypes = new Set<string>();

/** Free-text types ("Text constant or code") become unions of C/AL type names ("Text | Code"). */
export function normalizeType(raw: string | undefined): string | undefined {
  const text = plain(raw ?? '')
    .replace(/^(types?:\s*)+/i, '')
    .replace(/[.:;]+$/, '')
    .trim();
  if (!text) {
    return undefined;
  }
  const whole = overrides.typeWords[text.toLowerCase()];
  if (whole) {
    return whole;
  }
  const parts = text
    .split(/\s*,\s*(?:or |and )?|\s+or\s+/i)
    .filter(Boolean)
    .map((part) => overrides.typeWords[part.toLowerCase().replace(/^(an?|the) /, '')]);
  if (parts.includes(undefined)) {
    unknownTypes.add(text);
    return undefined;
  }
  return [...new Set(parts)].join(' | ');
}

export function reportUnknownTypes(): void {
  if (unknownTypes.size) {
    reportProblem(`unmapped types: ${[...unknownTypes].join(' ; ')}`);
  }
}
