import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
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
import { type FileChoice, ProjectFiles, everyFile, fileOf, isInside } from '@cal/workspace';
import { type Connection, type Diagnostic, DiagnosticSeverity } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';

/** What stands in a rule file, or why it cannot count. */
type Content = { text: string } | { failure: string } | { misspelt: true };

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
  /** Undefined when the file names no patterns. */
  private project: ProjectFiles | undefined;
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

  /** `files` are all that hold C/AL. A pattern that finds none, as after a typing error, would make an empty project look clean. */
  filesRead(files: string[], unread: string[]) {
    const areIdle = this.project?.areIdle(files, unread) ?? [];
    const idle = (this.facts?.files ?? []).filter((_, i) => areIdle[i]);
    if (idle.length || this.idle.length) {
      this.idle = idle;
      this.judge();
    }
  }

  /** Which files are read. */
  get choice(): FileChoice {
    return this.project ?? everyFile;
  }

  /** Another text means that `choice` may be another one. */
  get choiceKey(): string {
    return this.project ? JSON.stringify([this.source, this.facts?.files?.map(({ pattern }) => pattern)]) : '';
  }

  /** For the problem report. */
  get state(): 'none' | 'counts' | 'has mistakes' {
    if (this.rules) {
      return 'counts';
    }
    return this.source ? 'has mistakes' : 'none';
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
    const counting = [...this.found].find(([, content]) => !('misspelt' in content));
    if (counting?.[0] !== this.source) {
      this.facts = undefined;
    }
    this.source = counting?.[0];
    this.rules = undefined;
    const marks = new Map<string, Diagnostic[]>();
    for (const [path, content] of this.found) {
      marks.set(path, path === this.source ? this.take(content) : [toWarning(content, this.source)]);
    }
    const patterns = this.facts?.files?.map(({ pattern }) => pattern);
    this.project = this.source && patterns ? new ProjectFiles(this.source, patterns, this.folders()) : undefined;
    for (const path of new Set([...this.marked, ...marks.keys()])) {
      void this.connection.sendDiagnostics({ uri: uriOf(path), diagnostics: marks.get(path) ?? [] });
    }
    this.marked = [...marks.keys()];
  }

  private take(content: Content): Diagnostic[] {
    if ('misspelt' in content) {
      return [];
    }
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

function toWarning(content: Content, counting: string | undefined): Diagnostic {
  const reason =
    'misspelt' in content
      ? `its name has to be ${RULE_FILE}, in small letters`
      : `a workspace has one, and that is ${counting}`;
  const place = { start: 0, end: 0, message: `This file does not count: ${reason}.` };
  return toDiagnostic(place, new Lines(''), DiagnosticSeverity.Warning);
}

/** At most one that counts. On Windows and Mac a file is found under any spelling, on a Linux build server only under its own. */
function ruleFilesIn(folder: string): [string, Content][] {
  const names = namesIn(folder).filter((name) => name.toLowerCase() === RULE_FILE);
  if (names.length && !names.includes(RULE_FILE)) {
    return [[join(folder, names[0]), { misspelt: true }]];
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
