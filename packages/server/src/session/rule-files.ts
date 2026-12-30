import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import {
  FilePattern,
  Lines,
  RULE_FILE,
  type ProjectFacts,
  type RuleFile,
  type RuleFileMistake,
  type WrittenPattern,
  type WrittenProject,
  newRuleFile,
  readRuleFile,
} from '@cal/core';
import { fileOf, isInside } from '@cal/workspace';
import { type Connection, type Diagnostic, DiagnosticSeverity } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';

/** What stands in a rule file, or why it cannot count. */
type Content = { text: string } | { failure: string };

/** The answer to who wants a rule file. */
export interface CreatedRuleFile {
  uri: string;
  /** False when there was one already; nobody has touched it. */
  isNew: boolean;
}

/**
 * The rule file of the workspace, as it is saved, so that the editor judges like the build server (F-RUL-2). Its mistakes are marked in it,
 * and until they are repaired no rule counts. It is small, so it is read at once, and nothing happens in between.
 */
export class RuleFiles {
  private readonly connection: Connection;
  private readonly folders: () => string[];
  /** The text of each rule file that exists, or the reason why it cannot be read. */
  private found = new Map<string, Content>();
  private marked: string[] = [];
  private patterns: { written: WrittenPattern; pattern: FilePattern }[] = [];
  /** The patterns that find no C/AL, once every file is read. */
  private idle: WrittenPattern[] = [];
  /** Which file `facts` are from. */
  private source: string | undefined;
  /** What it says about the project. With a mistake in the file they stay as they were: a comma too many must not make us read everything again. */
  facts: ProjectFacts | undefined;
  /** Undefined without a file, and while it has a mistake. */
  rules: RuleFile['rules'] | undefined;

  constructor(connection: Connection, folders: () => string[]) {
    this.connection = connection;
    this.folders = folders;
  }

  /** A rule file, however it is spelt, or a folder that may have held one. */
  mayConcern(uri: string): boolean {
    const file = fileOf(uri).toLowerCase();
    return this.paths().some((path) => path.toLowerCase() === file || isInside(path.toLowerCase(), file));
  }

  /** False when all is as it was. */
  read(): boolean {
    const before = JSON.stringify([...this.found]);
    this.found = new Map(this.folders().flatMap((folder) => ruleFilesIn(folder)));
    if (JSON.stringify([...this.found]) === before) {
      return false;
    }
    this.idle = [];
    this.judge();
    return true;
  }

  /** Does the project say that this file is part of it? It speaks only for its own folder. */
  isOfProject(file: string): boolean {
    const path = this.pathInProject(file);
    return !this.patterns.length || path === undefined || this.patterns.some(({ pattern }) => pattern.fits(path));
  }

  /** `files` are all that hold C/AL. A pattern that finds none, as after a typing error, would make an empty project look clean. */
  filesRead(files: string[]) {
    const paths = this.patterns.length ? files.map((file) => this.pathInProject(file)) : [];
    const idle = this.patterns
      .filter(({ pattern }) => !paths.some((path) => path !== undefined && pattern.fits(path)))
      .map(({ written }) => written);
    if (idle.length || this.idle.length) {
      this.idle = idle;
      this.judge();
    }
  }

  private pathInProject(file: string): string | undefined {
    const root = this.source && dirname(this.source);
    return root && isInside(file, root) ? file.slice(root.length).split(sep).filter(Boolean).join('/') : undefined;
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
    const marks = new Map<string, Diagnostic[]>();
    const [counting, ...others] = this.found;
    if (counting?.[0] !== this.source) {
      this.facts = undefined;
    }
    this.source = counting?.[0];
    this.rules = undefined;
    if (counting) {
      marks.set(counting[0], this.take(counting[1]));
    }
    this.patterns = (this.facts?.files ?? []).map((written) => ({
      written,
      pattern: new FilePattern(written.pattern),
    }));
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

  private take(content: Content): Diagnostic[] {
    if ('failure' in content) {
      return [toDiagnostic({ start: 0, end: 0, message: content.failure }, new Lines(''))];
    }
    const lines = new Lines(content.text);
    const result = readRuleFile(content.text);
    if ('file' in result) {
      this.facts = result.file;
      this.rules = result.file.rules;
      return this.idle.map((place) => toDiagnostic({ ...place, message: 'No C/AL file fits this.' }, lines));
    }
    return result.mistakes.map((mistake) => toDiagnostic(mistake, lines));
  }
}

/** At most one that counts. On Windows and Mac a file is found under any spelling, on a Linux build server only under its own. */
function ruleFilesIn(folder: string): [string, Content][] {
  const names = namesIn(folder).filter((name) => name.toLowerCase() === RULE_FILE);
  if (names.length && !names.includes(RULE_FILE)) {
    const failure = `This file does not count: its name has to be ${RULE_FILE}, in small letters.`;
    return [[join(folder, names[0]), { failure }]];
  }
  return names.length ? [[join(folder, RULE_FILE), contentOf(join(folder, RULE_FILE))]] : [];
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return []; // the index says that this folder cannot be read
  }
}

function contentOf(path: string): Content {
  try {
    // The editor does not count the byte order mark either.
    return { text: readFileSync(path, 'utf8').replace(/^\ufeff/, '') };
  } catch (error) {
    return { failure: `This file cannot be read: ${(error as Error).message}` };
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
