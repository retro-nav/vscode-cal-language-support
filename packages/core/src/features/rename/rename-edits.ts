import type { CalDocument, Edit, Placed } from '../../document/document.ts';
import { endOf, pathTo } from '../../document/place-queries.ts';
import { unquoted } from '../../declarations/names.ts';
import { sectionName } from '../../meaning/scopes/object-sections.ts';
import { foldCase } from '../../platform/platform.ts';
import { SPACE } from '../../text/chars.ts';
import type { TextRange } from '../../text/text-range.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { asWrittenInCode } from '../completion/code-names.ts';

export interface NewName {
  from: string;
  to: string;
}
interface NameEdit extends Edit {
  /** The column of an entry in which the name stands. */
  column?: Column;
}
interface Column {
  place: Placed;
  /** C/SIDE fills the column up to this width (FMT-040). */
  width: number;
}

/** Names in columns and in most properties need no quotes (FMT-041, PRP-002). */
const WITHOUT_QUOTES = new Set<number>([SyntaxKind.Column, SyntaxKind.Name, SyntaxKind.Text]);

/** FMT-040 */
const COLUMN_WIDTHS: Record<string, number> = { FIELDS: 20, KEYS: 40, FIELDGROUPS: 40 };

/** Writes the new name as each place needs it, and changes nothing else (FMT-060). `Field2` says no name, so it stays. */
export function renameEdits(doc: CalDocument, uses: readonly TextRange[], { from, to }: NewName): Edit[] {
  const edits: NameEdit[] = [];
  for (const { start, end } of uses) {
    const written = doc.text.slice(start, end);
    if (foldCase(unquoted(written)) === foldCase(from)) {
      const path = pathTo(doc, start + 1);
      edits.push({ start, end, text: writeName(to, written, path), column: columnIn(doc, path) });
    }
  }
  return withPadding(doc.text, edits);
}

function writeName(name: string, written: string, path: Placed[]): string {
  const reference = path.findLastIndex(({ node }) => node.kind === SyntaxKind.FieldReference);
  if (reference > 0 && path[reference - 1].node.kind === SyntaxKind.RelationTarget) {
    return asWrittenBehindTable(name);
  }
  if (reference < 0 && !WITHOUT_QUOTES.has(path[path.length - 1].node.kind)) {
    return asWrittenInCode(name);
  }
  return written.startsWith('"') ? `"${name}"` : name;
}

/** `"User Setup"."User ID"`, but `"Production Order".No.` (PRP-003). */
const asWrittenBehindTable = (name: string) => (/^[A-Za-z_][\w.]*$/.test(name) ? name : `"${name}"`);

function columnIn(doc: CalDocument, path: Placed[]): Column | undefined {
  const entry = path.findIndex(({ node }) => node.kind === SyntaxKind.Entry);
  const place = path[entry + 1];
  const isColumn = place?.node.kind === SyntaxKind.Column || place?.node.kind === SyntaxKind.FieldList;
  const width = entry > 0 && isColumn ? COLUMN_WIDTHS[sectionName(doc, path[entry - 1])] : undefined;
  return width === undefined ? undefined : { place, width };
}

/** What follows a column keeps its place: the blanks behind the name take up the difference. */
function withPadding(text: string, edits: NameEdit[]): Edit[] {
  const written: Edit[] = [];
  for (const [start, inColumn] of Map.groupBy(edits, ({ column }) => column?.place.start)) {
    const names = inColumn.map((edit) => ({ start: edit.start, end: edit.end, text: edit.text }));
    const { column } = inColumn[0];
    const padding = start !== undefined && column && paddingAfter(text, column, names);
    const last = names[names.length - 1];
    if (padding && padding.start === last.end) {
      names[names.length - 1] = { start: last.start, end: padding.end, text: last.text + padding.text };
    } else if (padding) {
      names.push(padding);
    }
    written.push(...names);
  }
  return written.sort((a, b) => a.start - b.start);
}

function paddingAfter(text: string, { place, width }: Column, names: Edit[]): Edit | undefined {
  const start = endOf(place);
  let end = start;
  while (text.charCodeAt(end) === SPACE) {
    end++;
  }
  // Before the bracket that ends the entry stands one blank more.
  const extra = text[end] === '}' ? 1 : 0;
  const blanksFor = (used: number) => Math.max(width - used, 0) + extra;
  if (end - start !== blanksFor(place.node.width)) {
    return undefined; // somebody has laid it out in another way
  }
  const growth = names.reduce((sum, edit) => sum + edit.text.length - (edit.end - edit.start), 0);
  const blanks = blanksFor(place.node.width + growth);
  return blanks === end - start ? undefined : { start, end, text: ' '.repeat(blanks) };
}
