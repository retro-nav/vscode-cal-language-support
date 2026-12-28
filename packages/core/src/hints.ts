import type { Binding } from './binder.ts';
import { textConstant } from './constant.ts';
import type { CalDocument } from './document.ts';
import type { Meanings } from './meanings.ts';

/** Each kind has its own setting (Q-USE-1). */
export interface HintKinds { objectNames: boolean; textConstants: boolean }
export interface Hint { at: number; text: string; of: Binding }
const LONGEST = 60;

/** What the source leaves out, in this part of the text only. */
export function* hints(doc: CalDocument, meanings: Meanings, start: number, end: number, kinds: HintKinds): Generator<Hint> {
  if (!kinds.objectNames && !kinds.textConstants) return;
  for (const b of meanings.between(start, end)) {
    const { meaning: m } = b;
    if (b.declares) continue;
    if (m.is === 'object') { // F-INL-1
      const written = doc.text.slice(b.start, b.end);
      if (kinds.objectNames && m.object?.name && written !== m.object.name && written.endsWith(String(m.id))) yield { at: b.end, text: m.object.name, of: b };
    } else if (m.is === 'variable' && m.variable.constant && kinds.textConstants) { // F-INL-4
      const texts = textConstant(doc, m.variable.constant).filter(t => t.language !== '@@@'), text = (texts.find(t => t.language === 'ENU') ?? texts[0])?.text;
      if (text) yield { at: b.end, text: text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text, of: b };
    }
  }
}
