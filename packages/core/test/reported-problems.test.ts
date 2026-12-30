import { expect, test } from 'vitest';
import { CalDocument, Meanings, everyRule, problemsToReport } from '../src/index.ts';
import { listSources, readSource } from './sources.ts';

const NOTHING_ELSE = { object: () => undefined, named: () => undefined };
const PIECES = 12;

test('Q-COR-3: looking for problems survives every text that somebody may be in the middle of', () => {
  for (const text of listSources('conformance').map(readSource)) {
    for (let i = 1; i <= PIECES; i++) {
      const cut = Math.floor((text.length * i) / PIECES);
      for (const damaged of [text.slice(0, cut), text.slice(cut), text.slice(0, cut) + text.slice(cut + 9)]) {
        const doc = new CalDocument(damaged);
        for (const { start, end } of [
          ...problemsToReport(doc, new Meanings(doc, NOTHING_ELSE), { rules: everyRule }),
        ].flat()) {
          expect(start).toBeLessThan(end);
          expect(end).toBeLessThanOrEqual(damaged.length);
        }
      }
    }
  }
});
