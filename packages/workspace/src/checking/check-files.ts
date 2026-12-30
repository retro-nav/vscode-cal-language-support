import { type TestCodeSigns, testCodeSigns } from '@cal/core';
import type { Index } from '../index/workspace-index.ts';
import { type WorkControl, workOnFiles } from '../jobs/file-work.ts';
import type { Check, FileFindings, Finding } from './checker.ts';

export type { FileFindings, Finding } from './checker.ts';

export interface CheckOptions {
  /** The text of open documents, as it is at the beginning. */
  open?: ReadonlyMap<string, string>;
  testCode?: TestCodeSigns;
}
export interface CheckResult {
  /** In the order of the paths, and in each file from top to bottom. */
  files: FileFindings[];
  /** Files that could not be checked, and why. */
  failed: ReadonlyMap<string, string>;
}

/** Everything that the editor would show in the files of the workspace, whether it is on or off at first. */
export async function checkFiles(
  index: Index,
  program: string,
  { open = new Map(), testCode = testCodeSigns() }: CheckOptions,
  control: WorkControl,
): Promise<CheckResult> {
  const { found, failed } = await workOnFiles<Check, FileFindings>({
    program,
    files: index,
    objects: index,
    wanted: { open },
    order: { testCode },
    control,
  });
  const byFile = new Map<string, Finding[]>();
  for (const { item, firstLine } of found) {
    const findings = byFile.get(item.file) ?? [];
    for (const { line, endLine, ...rest } of item.findings) {
      findings.push({ ...rest, line: firstLine + line, endLine: firstLine + endLine });
    }
    byFile.set(item.file, findings);
  }
  const files = [...byFile].map(([file, findings]) => ({ file, findings: findings.sort(inText) }));
  return { files: files.sort((a, b) => (a.file < b.file ? -1 : 1)), failed };
}

const inText = (a: Finding, b: Finding) =>
  a.line - b.line || a.character - b.character || Number(a.code > b.code) - Number(a.code < b.code);
