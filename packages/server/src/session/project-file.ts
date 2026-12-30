// What the files of a project have in common that people write or keep beside their code.
import { readFileSync } from 'node:fs';
import type { JsonMistake, Lines } from '@cal/core';
import { type NamedFile, fileNamed } from '@cal/workspace';
import { type Diagnostic, DiagnosticSeverity } from 'vscode-languageserver/node';

export type FileContent = { text: string } | { failure: string };

/** Undefined also when the folder cannot be read: the index says so. */
export function projectFileIn(folder: string, name: string): NamedFile | undefined {
  try {
    return fileNamed(folder, name);
  } catch {
    return undefined;
  }
}

export function contentOf(path: string): FileContent {
  try {
    // The editor does not count the byte order mark either.
    return { text: readFileSync(path, 'utf8').replace(/^\ufeff/, '') };
  } catch (error) {
    return { failure: `This file cannot be read: ${(error as Error).message}` };
  }
}

export function toDiagnostic(
  { start, end, message }: JsonMistake,
  lines: Lines,
  severity: DiagnosticSeverity = DiagnosticSeverity.Error,
): Diagnostic {
  return {
    range: { start: lines.position(start), end: lines.position(end) },
    severity,
    source: 'C/AL',
    code: 'rule-file',
    message,
  };
}
