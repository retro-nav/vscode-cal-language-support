import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASELINE_FILE, Baseline, type JsonMistake, Lines, readBaseline } from '@cal/core';
import { fileOf, isInside } from '@cal/workspace';
import type { Connection } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';
import { type FileContent, contentOf, projectFileIn, toDiagnostic } from './project-file.ts';

const MISSPELT = `This file does not count: its name has to be ${BASELINE_FILE}, in small letters.`;

/** The findings that the project accepts, as they are saved, so that the editor leaves out what the build server leaves out (F-RUL-4). */
export class BaselineFile {
  private readonly connection: Connection;
  private readonly folders: () => string[];
  /** The first one that exists. */
  private path: string | undefined;
  private content: FileContent | undefined;
  private marked: string | undefined;
  private hasMistake = false;
  /** With a mistake in the file it stays as it was: a conflict in a merge must not show thousands of old findings. */
  accepted = new Baseline();

  /** `folders` are those that may hold it, the most important first. */
  constructor(connection: Connection, folders: () => string[]) {
    this.connection = connection;
    this.folders = folders;
  }

  /** The file, or a folder that may have held it. */
  mayConcern(uri: string): boolean {
    const file = fileOf(uri).toLowerCase();
    return this.folders()
      .map((folder) => join(folder, BASELINE_FILE).toLowerCase())
      .some((path) => path === file || isInside(path, file));
  }

  /** False when all is as it was. */
  read(): boolean {
    const files = this.folders().flatMap((folder) => projectFileIn(folder, BASELINE_FILE) ?? []);
    const file = files.find(({ isMisspelt }) => !isMisspelt) ?? files[0];
    const path = file?.path;
    const content = file && (file.isMisspelt ? { failure: MISSPELT } : contentOf(file.path));
    if (path === this.path && JSON.stringify(content) === JSON.stringify(this.content)) {
      return false;
    }
    if (path === undefined || path !== this.path) {
      this.accepted = new Baseline();
    }
    this.path = path;
    this.content = content;
    const mistakes = content ? this.take(content) : [];
    this.hasMistake = mistakes.length > 0;
    this.mark(mistakes, content);
    return true;
  }

  /** Why nobody can say what is new. */
  get obstacle(): string | undefined {
    return this.hasMistake ? `${BASELINE_FILE} has a mistake. Repair it first: it is marked there.` : undefined;
  }

  /** Without a file and without anything to accept none is made. `read` takes it from there. */
  write(baseline: Baseline) {
    const [folder] = this.folders();
    const path = this.path ?? (folder && join(folder, BASELINE_FILE));
    if (path && (this.path || baseline.size)) {
      writeFileSync(path, baseline.toText());
    }
  }

  private take(content: FileContent): JsonMistake[] {
    if ('failure' in content) {
      return [{ start: 0, end: 0, message: content.failure }];
    }
    const result = readBaseline(content.text);
    if ('mistakes' in result) {
      return result.mistakes;
    }
    this.accepted = result.baseline;
    return [];
  }

  private mark(mistakes: JsonMistake[], content: FileContent | undefined) {
    const { path } = this;
    if (this.marked !== undefined && this.marked !== path) {
      void this.connection.sendDiagnostics({ uri: uriOf(this.marked), diagnostics: [] });
    }
    if (path !== undefined) {
      const lines = new Lines(content && 'text' in content ? content.text : '');
      const diagnostics = mistakes.map((mistake) => toDiagnostic(mistake, lines));
      void this.connection.sendDiagnostics({ uri: uriOf(path), diagnostics });
    }
    this.marked = path;
  }
}
