import { CalDocument, Lines, Meanings, objectTexts } from '@cal/core';
import type { Position, Range } from 'vscode-languageserver/node';
import type { Workbench } from '../session/workbench.ts';
import { fileOf, LARGE_FILE_BYTES, readSource, withFile } from '@cal/workspace';

/** The text around a place of any file of the workspace, open or not, and what its names mean. */
export interface SourceText {
  doc: CalDocument;
  meanings: Meanings;
  offset(position: Position): number;
  range(start: number, end: number): Range;
}

/** Undefined when the file is gone. */
export async function sourceAround(workbench: Workbench, file: string, line: number): Promise<SourceText | undefined> {
  const { index } = workbench;
  const open = [...workbench.documents.values()].find(({ uri }) => fileOf(uri) === file);
  if (open) {
    return {
      doc: open.doc,
      meanings: open.meanings(index),
      offset: (position) => open.offset(position),
      range: (start, end) => open.range(start, end),
    };
  }
  const read = await textAround(file, { line, size: index.size(file), encoding: index.codePage });
  if (!read) {
    return undefined;
  }
  const { text, firstLine } = read;
  const doc = new CalDocument(text);
  const lines = new Lines(text);
  const positionAt = (offset: number): Position => {
    const { line: row, character } = lines.position(offset);
    return { line: firstLine + row, character };
  };
  return {
    doc,
    meanings: new Meanings(doc, index),
    offset: ({ line: row, character }) => lines.start(row - firstLine) + character,
    range: (start, end) => ({ start: positionAt(start), end: positionAt(end) }),
  };
}

interface TextWanted {
  line: number;
  size: number;
  encoding: string | undefined;
}

/** Of a large file only the object at this line; others are let through while it is looked for (Q-PER-4). */
async function textAround(
  file: string,
  { line, size, encoding }: TextWanted,
): Promise<{ text: string; firstLine: number } | undefined> {
  if (size < LARGE_FILE_BYTES) {
    return { text: readSource(file, encoding).text, firstLine: 0 };
  }
  const objects = withFile(file, (bytes, read) => ({
    later: objectTexts({ size: bytes, read, configured: encoding }, {}),
  }));
  for (const { text, line: firstLine, lines } of objects ?? []) {
    if (line < firstLine + lines.count) {
      return { text, firstLine };
    }
    await new Promise(setImmediate);
  }
  return undefined;
}
