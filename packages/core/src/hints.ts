import { type Binding, unproven } from './binder.ts';
import { textConstant } from './constant.ts';
import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';
import type { Meanings } from './meanings.ts';

/** Each kind has its own setting (Q-USE-1). */
export interface HintKinds {
  objectNames: boolean;
  textConstants: boolean;
  parameterNames: 'off' | 'literals' | 'all';
  optionNumbers: boolean;
  withRecords: boolean;
  temporaryRecords: boolean;
}
export interface Hint {
  at: number;
  text: string;
  of?: Binding /** It stands before what it explains. */;
  before?: true;
}
const LONGEST = 60;
const short = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > LONGEST ? `${one.slice(0, LONGEST - 1)}…` : one;
};
/** Record functions that change the database, unless the record is temporary. */
const CHANGES = new Set(['INSERT', 'MODIFY', 'MODIFYALL', 'DELETE', 'DELETEALL', 'RENAME']);

/** What the source leaves out, in this part of the text only, in the order of the text. */
export function hints(doc: CalDocument, meanings: Meanings, start: number, end: number, kinds: HintKinds): Hint[] {
  if (!Object.values(kinds).some((k) => k !== false && k !== 'off')) {
    return [];
  }
  const found: Hint[] = [];
  const names = new Map<number, Binding>();
  // A hint has no room to say that it may be wrong, so it says nothing where a hover would (RES-004, OQ-14). What stands behind such a name is as uncertain.
  const doubtful = (b: Binding) => !!b.unsure || unproven(b, /^\s*\(/.test(doc.text.slice(b.end, b.end + 20)));
  let doubt = -1;
  for (const b of meanings.between(start, end)) {
    const { meaning: m } = b;
    if (b.declares) {
      continue;
    }
    names.set(b.start, b);
    if (doubtful(b) || (doubt >= 0 && /^(?:\.|::)$/.test(doc.text.slice(doubt, b.start)))) {
      doubt = b.end;
      continue;
    }
    if (m.is === 'object') {
      // F-INL-1
      const written = doc.text.slice(b.start, b.end);
      if (kinds.objectNames && m.object?.name && written !== m.object.name && written.endsWith(String(m.id))) {
        found.push({ at: b.end, text: m.object.name, of: b });
      }
    } else if (m.is === 'variable' && m.variable.constant && kinds.textConstants) {
      // F-INL-4
      const texts = textConstant(doc, m.variable.constant).filter((t) => t.language !== '@@@');
      const text = (texts.find((t) => t.language === 'ENU') ?? texts[0])?.text;
      if (text) {
        found.push({ at: b.end, text: text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text, of: b });
      }
    } else if (m.is === 'option' && kinds.optionNumbers) {
      // F-INL-3; the numbers of platform options are not in the catalog
      if (m.of && doc.text.slice(b.start - 2, b.start) === '::' && !/^\d/.test(doc.text[b.start])) {
        found.push({ at: b.end, text: `${m.ordinal}`, of: b });
      }
    }
    if (b.through && m.is !== 'unknown' && kinds.withRecords) {
      found.push({ at: b.end, text: short(b.through) }); // F-INL-5
    }
    if (b.temporary && kinds.temporaryRecords && m.is === 'platform function' && CHANGES.has(m.function.name)) {
      found.push({ at: b.end, text: 'temporary' }); // F-INL-6
    }
  }
  if (kinds.parameterNames !== 'off') {
    parameters({ node: doc.root, start: 0 });
  }
  return found.sort((a, b) => a.at - b.at);

  /** F-INL-2 */
  function parameters(place: Placed) {
    let called: Placed | undefined;
    for (const c of childrenOf(place)) {
      if (c.start > end) {
        return;
      }
      if (c.node.kind === K.Arguments && place.node.kind === K.Postfix && called && c.start + c.node.width >= start) {
        call(called, c);
      }
      if (c.node.kind === K.Ident || c.node.kind === K.QuotedIdent) {
        called = c;
      } else if (c.node.kind === K.Member) {
        called = [...childrenOf(c)].findLast((p) => p.node.kind === K.Ident || p.node.kind === K.QuotedIdent);
      } else if (!isTrivia(c.node.kind)) {
        called = undefined;
      }
      if (c.node.children && c.start + c.node.width >= start) {
        parameters(c);
      }
    }
  }
  function call(name: Placed, list: Placed) {
    // A call over several lines may begin above the part that is asked for.
    const b = names.get(name.start) ?? meanings.at(name.start);
    const m = b && !doubtful(b) ? b.meaning : undefined;
    const given = [...childrenOf(list)].filter(
      (p) => !isTrivia(p.node.kind) && p.node.kind !== K.LParen && p.node.kind !== K.RParen,
    );
    let n = 0;
    for (const p of given) {
      if (p.node.kind === K.Comma) {
        n++;
        continue;
      }
      if (p.start < start || p.start > end || !p.node.width || (kinds.parameterNames === 'literals' && !isLiteral(p))) {
        continue;
      }
      const word =
        m?.is === 'function'
          ? m.function.parameters[n]?.name
          : m?.is === 'platform function'
            ? told(
                m.function.signatures.find(
                  (s) => s.params.length >= given.filter((g) => g.node.kind !== K.Comma).length,
                )?.params[n],
              )
            : undefined;
      if (!word || says(doc.slice(p), word) || names.get(p.start)?.meaning.is === 'object') {
        continue;
      }
      found.push({ at: p.start, text: `${word}:`, before: true });
    }
  }
}
/** Names like `String` or `Value1` say nothing that is not seen anyway, and a field says its own name. */
const told = (p: { name: string; type?: string; repeats?: boolean } | undefined) =>
  !p ||
  p.repeats ||
  p.type === 'Any' ||
  p.type === 'Field' ||
  p.type === 'SameAsField' ||
  /^(?:String|Number|Value|Text|NewValue|FromValue|ToValue)\d*$/.test(p.name)
    ? undefined
    : p.name;
function isLiteral(p: Placed): boolean {
  const { kind } = p.node;
  if (kind === K.Unary) {
    const parts = [...childrenOf(p)].filter((c) => !isTrivia(c.node.kind));
    return parts.length === 2 && isLiteral(parts[1]);
  }
  return (kind >= K.Integer && kind <= K.String) || kind === K.True || kind === K.False;
}
/** Does the argument say already what the parameter is? `Cust."Post Code"` for `PostCode`. */
function says(written: string, name: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return !!plain(name) && plain(written).endsWith(plain(name));
}
