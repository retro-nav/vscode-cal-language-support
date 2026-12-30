import type { ReportedFinding } from '../find.ts';
import type { WriteReport } from './report.ts';

/** `Objects/COD50000.TXT:12:7: warning commit-in-loop: …` */
export const lineOf = ({ file, line, character, severity, code, message }: ReportedFinding): string =>
  `${file}:${line}:${character}: ${severity} ${code}: ${message.replace(/[\r\n]+/g, ' ')}\n`;

export const textReport: WriteReport = ({ findings }) => findings.map(lineOf).join('');
