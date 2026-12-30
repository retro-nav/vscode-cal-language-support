import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  BASELINE_FILE,
  Baseline,
  type CheckSettings,
  type FindingKey,
  type JsonMistake,
  Lines,
  RULE_FILE,
  type RuleFile,
  checkSettings,
  readBaseline,
  readRuleFile,
  ruleCodes,
} from '@cal/core';
import { fileNamed } from '../files/named-file.ts';
import { normalized } from '../files/paths.ts';
import { ProjectFiles } from '../files/project-files.ts';
import { replaceFile } from '../files/replace-file.ts';

/** Nobody may take this for a clean project. */
export class NotAbleToCheck extends Error {
  readonly reasons: readonly string[];

  constructor(reasons: readonly string[]) {
    super(reasons.join('\n'));
    this.reasons = reasons;
  }
}

/** What the baseline becomes: `update` only loses entries, `accept` only gets some (F-RUL-4). */
export type BaselineChange = 'update' | 'accept';

export interface Project {
  folder: string;
  settings: CheckSettings;
  /** Undefined: found out for each file. */
  encoding: string | undefined;
  /** Undefined: all files. */
  files: ProjectFiles | undefined;
  patterns: string[];
  baselinePath: string;
  baseline: Baseline;
  /** Rules that count although the rule file does not name them, as after an update. */
  unnamedRules: string[];
}

/** The folder as the system knows it, and as paths are compared here. */
export function folderAt(written: string): string {
  const path = resolve(written);
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
    throw new NotAbleToCheck([`There is no folder ${path}.`]);
  }
  return normalized(realpathSync.native(path));
}

export function readProject(folder: string): Project {
  const rulePath = join(folder, RULE_FILE);
  const file = readRules(folder, rulePath);
  const patterns = file?.files?.map(({ pattern }) => pattern) ?? [];
  const baselinePath = join(folder, BASELINE_FILE);
  return {
    folder,
    settings: checkSettings(file ?? {}, file?.rules),
    encoding: file?.encoding === 'auto' ? undefined : file?.encoding,
    files: patterns.length ? new ProjectFiles(rulePath, patterns, [folder]) : undefined,
    patterns,
    baselinePath,
    baseline: readAccepted(folder, baselinePath),
    unnamedRules: file ? ruleCodes.filter((code) => !Object.hasOwn(file.rules, code)) : [],
  };
}

/** Undefined when the file stays as it is. `keys` are of all that was found. */
export function changedBaseline(
  { baseline, baselinePath }: Project,
  change: BaselineChange,
  keys: readonly FindingKey[],
): Baseline | undefined {
  const changed = change === 'accept' ? baseline.extended(keys) : baseline.updated(keys);
  const isSame = changed.toText() === baseline.toText() || (!changed.size && !existsSync(baselinePath));
  return isSame ? undefined : changed;
}

/** Refuses when somebody else has written the baseline since the project was read, which may be a minute ago. */
export function writeBaseline({ folder, baseline, baselinePath }: Project, changed: Baseline) {
  if (readAccepted(folder, baselinePath).toText() !== baseline.toText()) {
    throw new NotAbleToCheck([`${baselinePath} was changed by somebody else during the check, so it was left alone.`]);
  }
  try {
    replaceFile(baselinePath, changed.toText());
  } catch (error) {
    throw new NotAbleToCheck([`${baselinePath} cannot be written: ${(error as Error).message}`]);
  }
}

function readRules(folder: string, path: string): RuleFile | undefined {
  const text = textOf(folder, RULE_FILE);
  if (text === undefined) {
    return undefined;
  }
  const result = readRuleFile(text);
  if ('mistakes' in result) {
    throw mistakesIn(path, text, result.mistakes);
  }
  return result.file;
}

function readAccepted(folder: string, path: string): Baseline {
  const text = textOf(folder, BASELINE_FILE);
  if (text === undefined) {
    return new Baseline();
  }
  const result = readBaseline(text);
  if ('mistakes' in result) {
    throw mistakesIn(path, text, result.mistakes);
  }
  return result.baseline;
}

/** Undefined when there is no such file. */
function textOf(folder: string, name: string): string | undefined {
  try {
    const file = fileNamed(folder, name);
    if (file?.isMisspelt) {
      throw new NotAbleToCheck([`${file.path}: its name has to be ${name}, in small letters.`]);
    }
    return file && readFileSync(file.path, 'utf8').replace(/^\ufeff/, '');
  } catch (error) {
    if (error instanceof NotAbleToCheck) {
      throw error;
    }
    throw new NotAbleToCheck([`${join(folder, name)} cannot be read: ${(error as Error).message}`]);
  }
}

function mistakesIn(path: string, text: string, mistakes: JsonMistake[]): NotAbleToCheck {
  const lines = new Lines(text);
  return new NotAbleToCheck(
    mistakes.map(({ start, message }) => {
      const { line, character } = lines.position(start);
      return `${path}:${line + 1}:${character + 1}: ${message}`;
    }),
  );
}
