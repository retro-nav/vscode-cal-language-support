import {
  CalDocument,
  type Completion,
  Meanings,
  type PropertyAt,
  type ValueOffer,
  completion,
  functionAt,
  propertyAt,
  typeAt,
  valueKind,
  valueOffer,
  valuesOf,
} from '@cal/core';
import type { CancellationToken, CompletionItem, CompletionList } from 'vscode-languageserver/node';
import { type Entry, asBinding, completionItem } from '../completion/completion-entry.ts';
import { nameEntries, undeclaredEntries } from '../completion/completion-names.ts';
import { propertyEntries, valueEntries } from '../completion/completion-properties.ts';
import { functionEntries, statementEntries } from '../completion/completion-snippets.ts';
import { typeEntries } from '../completion/completion-types.ts';
import { propertyText } from '../hover/hover.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import { describeName } from '../hover/describe-name.ts';
import { markdown } from '../hover/markdown.ts';
import { MAX_WAIT_MS, type TextPlace } from '../session/workbench.ts';

type ValueAt = PropertyAt & { is: 'value' };
/** Something else stands behind the cursor before the value ends. */
const TEXT_ON_LINE = /^[^\r\n;}]*\S/;

/** The cursor in a document, as the text is at this moment. */
interface Cursor {
  document: OpenDocument;
  offset: number;
}
interface CodeCursor extends Cursor {
  names: Completion;
}
interface PropertyCursor extends Cursor {
  property: PropertyAt;
  offer: ValueOffer | undefined;
}
/** What one list offers, and which part of the text a choice replaces. */
interface Offered {
  entries: Entry[];
  start: number;
  end: number;
  /** The quote before the name is typed already. */
  isQuoted?: boolean;
  /** Typing on may bring other entries, so the editor must ask again. */
  isIncomplete?: boolean;
}
interface Request {
  place: TextPlace;
  token: CancellationToken;
  /** The character that opened the list by itself. */
  trigger: string | undefined;
}
/** Undefined: the place is of another kind. Null: it is of this kind, and nothing is to be shown. */
type Answer = CompletionList | null | undefined;

const opensArguments = (trigger: string | undefined) => trigger === '(' || trigger === ',';

export function registerCompletion(session: Session) {
  const handler = new CompletionHandler(session);
  session.connection.onCompletion((params, token) =>
    handler.complete({ place: params, token, trigger: params.context?.triggerCharacter }),
  );
  session.connection.onCompletionResolve((chosen) => handler.resolve(chosen));
}

class CompletionHandler {
  private readonly session: Session;
  /** The list shown last: the text beside an entry is made only when the user stops at it. */
  private shown: { id: number; entries: Entry[]; uri: string; offset: number } = {
    id: 0,
    entries: [],
    uri: '',
    offset: 0,
  };

  constructor(session: Session) {
    this.session = session;
  }

  async complete(request: Request): Promise<CompletionList | null> {
    const code = this.codeAt(request.place);
    if (!code) {
      const declaration = await this.completeDeclaration(request);
      const answer = declaration === undefined ? await this.completeProperty(request) : declaration;
      if (answer !== undefined) {
        return answer;
      }
    }
    return request.trigger === '=' ? null : this.completeCode(request, code);
  }

  resolve(chosen: CompletionItem): CompletionItem {
    const [listId, order]: [number, number] = chosen.data;
    const entry = listId === this.shown.id ? this.shown.entries[order] : undefined;
    const text = entry && this.describe(entry);
    return text ? { ...chosen, documentation: markdown(text) } : chosen;
  }

  private describe(entry: Entry): string | undefined {
    if (entry.property) {
      return propertyText(entry.property, valuesOf(entry.property.name, entry.element ?? ''));
    }
    const document = this.session.documents.get(this.shown.uri);
    const name = asBinding(entry);
    return (
      document && name && describeName(this.session, name, { document, offset: this.shown.offset, isComplete: true })
    );
  }

  /** The type of a variable, or a new function. */
  private async completeDeclaration({ place, token, trigger }: Request): Promise<Answer> {
    if (!this.declarationAt(place, trigger)) {
      return undefined;
    }
    const isReady = await this.session.index.ready(MAX_WAIT_MS);
    const cursor = token.isCancellationRequested ? undefined : this.declarationAt(place, trigger);
    if (!cursor) {
      return null;
    }
    const { type, routine } = cursor;
    if (type && !opensArguments(trigger)) {
      const { list } = typeEntries(type, this.session.index);
      return this.show(cursor, { entries: list, start: type.start, end: type.end, isIncomplete: true });
    }
    if (routine) {
      const { list, more } = functionEntries(routine, this.session.index);
      const { start, end } = routine;
      return this.show(cursor, { entries: list, start, end, isIncomplete: more || !isReady });
    }
    return null;
  }

  private declarationAt(place: TextPlace, trigger: string | undefined) {
    const cursor = this.cursorAt(place);
    if (!cursor) {
      return undefined;
    }
    const { doc } = cursor.document;
    const type = typeAt(doc, cursor.offset);
    const routine = trigger ? undefined : functionAt(doc, cursor.offset);
    return type || routine ? { ...cursor, type, routine } : undefined;
  }

  /** Properties and their values (F-CMP-5). */
  private async completeProperty(request: Request): Promise<Answer> {
    const { place, token, trigger } = request;
    const first = this.propertyAt(place);
    if (!first) {
      return undefined;
    }
    const mayImprove = !!(first.offer?.objects || first.offer?.unseen);
    const isReady = await this.session.index.ready(mayImprove ? MAX_WAIT_MS : 0);
    if (token.isCancellationRequested) {
      return null;
    }
    const cursor = mayImprove ? this.propertyAt(place) : first;
    if (!cursor) {
      return null;
    }
    const { property, offer } = cursor;
    if (property.is === 'name') {
      const { start, end } = property;
      return trigger
        ? null
        : this.show(cursor, { entries: propertyEntries(cursor.document.doc, property), start, end });
    }
    if (!offer) {
      return opensArguments(trigger) ? null : this.completeEmptyExpression(cursor, property, isReady);
    }
    const isSpaced = !/view/i.test(property.property);
    const { list, more } = valueEntries(cursor.document.doc, offer, isSpaced, this.session.index);
    return this.show(cursor, {
      entries: list,
      start: offer.start,
      end: offer.end,
      isIncomplete: more || !isReady || offer.words.length > 0 || offer.typed.includes(' '),
    });
  }

  private propertyAt(place: TextPlace): PropertyCursor | undefined {
    const cursor = this.cursorAt(place);
    const property = cursor && propertyAt(cursor.document.doc, cursor.offset);
    if (!property) {
      return undefined;
    }
    const { document, offset } = cursor;
    const declared = this.session.objectAt(document, offset);
    const offer =
      property.is === 'value' && declared
        ? valueOffer(document.doc, offset, property, { workspace: this.session.index, declared })
        : undefined;
    return { ...cursor, property, offer };
  }

  /** An expression that is still empty is read as if its first letter stood there. */
  private completeEmptyExpression(cursor: Cursor, property: ValueAt, isReady: boolean): CompletionList | null {
    const { document, offset } = cursor;
    const { text } = document.doc;
    const isEmpty = !text.slice(property.start, offset).trim() && !TEXT_ON_LINE.test(text.slice(offset, property.end));
    if (valueKind(property.property) !== 'expression' || !isEmpty) {
      return null;
    }
    // A document of its own: an edit changes the tree of the open one in place. It costs a full reading, once, while the value is empty.
    const copy = new CalDocument(`${text.slice(0, offset)}x${text.slice(offset)}`);
    const { index } = this.session;
    const names = completion(copy, new Meanings(copy, index), index, offset);
    if (!names) {
      return null;
    }
    const constants = valuesOf(property.property, property.element).map((name): Entry => ({ name }));
    const { list, more } = nameEntries(names, index);
    return this.show(cursor, {
      entries: [...constants, ...list.filter(({ name }) => name !== 'TRUE' && name !== 'FALSE')],
      start: offset,
      end: offset,
      isIncomplete: more || !isReady,
    });
  }

  private async completeCode(
    { place, token, trigger }: Request,
    first: CodeCursor | undefined,
  ): Promise<CompletionList | null> {
    // Nothing to show may only mean that the object has not been read yet (Q-PER-5).
    const mayImprove = !first || first.names.objects !== undefined || !!first.names.unseen;
    const editsBefore = first?.document.edits;
    const isReady = await this.session.index.ready(mayImprove ? MAX_WAIT_MS : 0);
    if (token.isCancellationRequested) {
      return null;
    }
    const isStale = mayImprove || first.document.edits !== editsBefore;
    const cursor = isStale ? this.codeAt(place) : first;
    if (!cursor || !fitsTrigger(trigger, cursor.names)) {
      return null;
    }
    const { document, offset, names } = cursor;
    const { index } = this.session;
    const { list, more } = nameEntries(names, index);
    const dependsOnIndex = !!names.unseen || names.objects !== undefined;
    return this.show(cursor, {
      entries: [
        ...list,
        ...statementEntries(document.doc, names),
        ...undeclaredEntries(document.doc, names, index, offset),
      ],
      start: names.start,
      end: names.end,
      isQuoted: names.quoted,
      isIncomplete: more || names.after === 'nothing' || (!isReady && dependsOnIndex),
    });
  }

  private codeAt(place: TextPlace): CodeCursor | undefined {
    const cursor = this.cursorAt(place);
    if (!cursor) {
      return undefined;
    }
    const { document, offset } = cursor;
    const { index } = this.session;
    const names = completion(document.doc, document.meanings(index), index, offset);
    return names && { ...cursor, names };
  }

  private cursorAt({ textDocument, position }: TextPlace): Cursor | undefined {
    const document = this.session.documents.get(textDocument.uri);
    return document && { document, offset: document.offset(position) };
  }

  private show({ document, offset }: Cursor, offered: Offered): CompletionList {
    const id = this.shown.id + 1;
    this.shown = { id, entries: offered.entries, uri: document.uri, offset };
    const replaced = document.range(offered.start, offered.end);
    const items = offered.entries.flatMap((entry, order): CompletionItem[] => {
      if (entry.snippet && !this.session.support.snippets) {
        return [];
      }
      const range = entry.at ? document.range(entry.at.start, entry.at.end) : replaced;
      const shown = completionItem(entry, { order, quoted: offered.isQuoted === true, range, data: [id, order] });
      const { also } = entry;
      return also
        ? [{ ...shown, additionalTextEdits: [{ range: document.range(also.start, also.end), newText: also.text }] }]
        : [shown];
    });
    return { isIncomplete: offered.isIncomplete === true, items };
  }
}

/** A bracket or a comma opens the list only where a field must stand; one colon says nothing. */
function fitsTrigger(trigger: string | undefined, { after }: Completion): boolean {
  if (opensArguments(trigger)) {
    return after === 'argument';
  }
  return trigger !== ':' || after === 'colons';
}
