import {
  type CalDocument,
  type Completion,
  STATEMENTS,
  type Snippet,
  foldCase,
  type functionAt,
  functionSnippets,
  subscriber,
} from '@cal/core';
import type { Entry, EntryList } from './completion-entry.ts';
import { MAX_ENTRIES, holdsLetters } from './completion-match.ts';
import type { Index } from '../workspace/index.ts';

type FunctionAt = NonNullable<ReturnType<typeof functionAt>>;

/** ELSE is the next word; only blanks and comments stand before it. */
const ELSE_FOLLOWS = /^(?:\s|\/\/[^\r\n]*(?:[\r\n]|$)|\{[^}]*\})*ELSE\b/i;
/** So far ELSE is looked for. */
const LOOK_AHEAD = 2000;

const snippetEntry = ({ label, text, from }: Snippet): Entry => ({
  name: label,
  insert: text,
  snippet: true,
  description: from,
});

export function statementEntries(doc: CalDocument, { statement, end }: Completion): Entry[] {
  if (!statement) {
    return [];
  }
  // No semicolon stands before the ELSE of an IF (STM-002); before that of a CASE it may be missing.
  const isBeforeElse = ELSE_FOLLOWS.test(doc.text.slice(end, end + LOOK_AHEAD));
  return STATEMENTS.map((snippet) =>
    snippetEntry(isBeforeElse ? { ...snippet, text: snippet.text.replace(/;$/, '') } : snippet),
  );
}

/** New functions, and subscribers of every event that is published (F-CMP-7). */
export function functionEntries(at: FunctionAt, index: Index): EntryList {
  const typed = foldCase(at.typed.replace('[', ''));
  const subscribers = at.object === 'Codeunit' ? subscriberSnippets(index, at.number) : [];
  const all = [...functionSnippets(at.object, at.number), ...subscribers];
  const fitting = all.filter(({ label }) => holdsLetters(foldCase(label), typed));
  return {
    list: fitting.slice(0, MAX_ENTRIES).map((snippet) => ({
      ...snippetEntry(snippet),
      filter: at.typed.startsWith('[') ? `[${snippet.label.replace('[', '')}` : snippet.label.replace(/[[\]]/g, ''),
    })),
    more: fitting.length > MAX_ENTRIES,
  };
}

function subscriberSnippets(index: Index, number: number): Snippet[] {
  const snippets = new Map<string, Snippet>();
  for (const { object } of index.all()) {
    for (const event of object.functions) {
      if (!event.publishes) {
        continue;
      }
      const key = `${object.type} ${object.id} ${foldCase(event.name)}`;
      if (!snippets.has(key)) {
        snippets.set(key, subscriber(object, event, number));
      }
    }
  }
  return [...snippets.values()];
}
