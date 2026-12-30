import type { ReportedFinding } from '../find.ts';
import type { WriteReport } from './report.ts';

/** Azure DevOps looks for its commands anywhere in a line, and a name in the code may look like one. */
const withoutCommands = (line: string) => line.replace(/##(?=\[|vso\[)/gi, '## ');

/** `Objects/COD50000.TXT:12:7: warning commit-in-loop: …` */
export const lineOf = ({ file, line, character, severity, code, message }: ReportedFinding): string =>
  withoutCommands(`${file}:${line}:${character}: ${severity} ${code}: ${message.replace(/[\r\n]+/g, ' ')}\n`);

export const textReport: WriteReport = ({ findings }) => findings.map(lineOf).join('');
