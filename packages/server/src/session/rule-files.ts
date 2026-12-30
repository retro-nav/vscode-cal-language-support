import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Lines,
  RULE_FILE,
  type RuleFile,
  type RuleFileMistake,
  type WrittenProject,
  newRuleFile,
  readRuleFile,
} from '@cal/core';
import { fileOf } from '@cal/workspace';
import { type Connection, type Diagnostic, DiagnosticSeverity } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';

/** The answer to who wants a rule file. */
export interface CreatedRuleFile {
  uri: string;
  /** False when there was one already; nobody has touched it. */
  isNew: boolean;
}

/**
 * The rule file of the workspace, as it is saved, so that the editor judges like the build server (F-RUL-2). Its mistakes are marked in it,
 * and until they are repaired it counts for nothing. It is small, so it is read at once, and nothing happens in between.
 */
export class RuleFiles {
  private readonly connection: Connection;
  private readonly folders: () => string[];
  /** The text of each rule file that exists, or the reason why it cannot be read. */
  private found = new Map<string, { text: string } | { failure: string }>();
  private marked: string[] = [];
  /** What counts; undefined without a file, and while it has a mistake. */
  current: RuleFile | undefined;

  constructor(connection: Connection, folders: () => string[]) {
    this.connection = connection;
    this.folders = folders;
  }

  isOne(uri: string): boolean {
    return this.paths().includes(fileOf(uri));
  }

  /** False when all is as it was. */
  read(): boolean {
    const before = JSON.stringify([...this.found]);
    this.found = new Map(this.paths().flatMap((path) => readIfThere(path)));
    if (JSON.stringify([...this.found]) === before) {
      return false;
    }
    this.judge();
    return true;
  }

  /** Writes a file into the first folder, unless there is one in any of them. Undefined without a folder on this computer. */
  create(written: WrittenProject): CreatedRuleFile | undefined {
    const paths = this.paths();
    const existing = paths.find((path) => existsSync(path));
    if (existing) {
      return { uri: uriOf(existing), isNew: false };
    }
    const [path] = paths;
    if (path === undefined) {
      return undefined;
    }
    writeFileSync(path, newRuleFile(written), { flag: 'wx' });
    return { uri: uriOf(path), isNew: true };
  }

  private paths(): string[] {
    return this.folders().map((folder) => join(folder, RULE_FILE));
  }

  /** The first one counts for the whole workspace, because there is one index and one list of problems for all of it. */
  private judge() {
    this.current = undefined;
    const marks = new Map<string, Diagnostic[]>();
    const [counting, ...others] = this.found;
    if (counting) {
      const [path, content] = counting;
      marks.set(path, this.take(content));
    }
    for (const [path, content] of others) {
      const message = `This file does not count: a workspace has one, and that is ${counting[0]}.`;
      const text = 'text' in content ? content.text : '';
      marks.set(path, [toDiagnostic({ start: 0, end: 1, message }, new Lines(text), DiagnosticSeverity.Warning)]);
    }
    for (const path of new Set([...this.marked, ...marks.keys()])) {
      void this.connection.sendDiagnostics({ uri: uriOf(path), diagnostics: marks.get(path) ?? [] });
    }
    this.marked = [...marks.keys()];
  }

  private take(content: { text: string } | { failure: string }): Diagnostic[] {
    if ('failure' in content) {
      return [toDiagnostic({ start: 0, end: 0, message: content.failure }, new Lines(''))];
    }
    const result = readRuleFile(content.text);
    if ('file' in result) {
      this.current = result.file;
      return [];
    }
    const lines = new Lines(content.text);
    return result.mistakes.map((mistake) => toDiagnostic(mistake, lines));
  }
}

function readIfThere(path: string): [string, { text: string } | { failure: string }][] {
  try {
    return [[path, { text: readFileSync(path, 'utf8') }]];
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    return isMissing ? [] : [[path, { failure: `This file cannot be read: ${(error as Error).message}` }]];
  }
}

function toDiagnostic(
  { start, end, message }: RuleFileMistake,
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
