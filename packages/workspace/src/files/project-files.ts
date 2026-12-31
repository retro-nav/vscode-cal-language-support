import { dirname, sep } from 'node:path';
import { FilePattern, pathParts } from '@cal/core';
import { isInside } from './paths.ts';

/** Which files of the folders are read. */
export interface FileChoice {
  accepts(file: string): boolean;
  /** Could a file in this folder be accepted? Others need not be looked through. */
  mayHold(folder: string): boolean;
}

export const everyFile: FileChoice = { accepts: () => true, mayHold: () => true };

/** What a rule file says about the files of its own folder (F-RUL-2). Other folders of the workspace are read whole, also inside of it. */
export class ProjectFiles implements FileChoice {
  private readonly root: string;
  private readonly patterns: readonly FilePattern[];
  private readonly written: readonly string[];
  /** The other folders of the workspace that lie in this one. */
  private readonly nested: readonly string[];

  constructor(ruleFile: string, patterns: readonly string[], folders: readonly string[]) {
    this.root = dirname(ruleFile);
    this.written = patterns;
    this.patterns = patterns.map((pattern) => new FilePattern(pattern));
    this.nested = folders.filter((folder) => isInside(folder, this.root));
  }

  accepts(file: string): boolean {
    const parts = this.partsOf(file);
    return !parts || this.patterns.some((pattern) => pattern.fits(parts));
  }

  mayHold(folder: string): boolean {
    const parts = this.partsOf(folder);
    return (
      !parts ||
      this.patterns.some((pattern) => pattern.mayFitIn(parts)) ||
      this.nested.some((inner) => isInside(inner, folder))
    );
  }

  /** The patterns that certainly find nothing: not when a file or folder that nobody could read may be meant (SEM-100). */
  idlePatterns(files: readonly string[], unread: readonly string[]): string[] {
    const known = files.map((file) => this.partsOf(file)).filter((parts) => parts !== undefined);
    const unknown = unread.map((path) => this.partsOf(path)).filter((parts) => parts !== undefined);
    const isIdle = (pattern: FilePattern) =>
      !known.some((parts) => pattern.fits(parts)) &&
      !unknown.some((parts) => pattern.fits(parts) || pattern.mayFitIn(parts));
    return this.written.filter((_, i) => isIdle(this.patterns[i]));
  }

  /** Undefined for what this rule file does not speak about. */
  private partsOf(path: string): string[] | undefined {
    if (path === this.root) {
      return [];
    }
    const isOurs =
      isInside(path, this.root) && !this.nested.some((folder) => path === folder || isInside(path, folder));
    return isOurs ? pathParts(path.slice(this.root.length).replaceAll(sep, '/')) : undefined;
  }
}
