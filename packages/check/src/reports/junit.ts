import type { ReportedFinding } from '../find.ts';
import type { ReportContent, WriteReport } from './report.ts';

/** XML 1.0 cannot hold these at all, not even escaped. */
const NOT_IN_XML = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;
const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\t': '&#9;',
  '\n': '&#10;',
  '\r': '&#13;',
};
const inXml = (text: string) =>
  text.replace(NOT_IN_XML, '\ufffd').replace(/[&<>"\t\n\r]/g, (character) => ENTITIES[character]);

/** Test results, for the tab `Tests` of Azure DevOps. A finding that does not make the check fail is a test that was skipped. */
export const junitReport: WriteReport = (content) => {
  const { findings, fails } = content;
  const failures = findings.filter(({ severity }) => fails(severity)).length;
  const counts = `tests="${Math.max(1, findings.length)}" failures="${failures}" skipped="${findings.length - failures}"`;
  const cases = findings.length ? findings.map((finding) => caseOf(finding, content)) : [emptyCase(content)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites ${counts}>
  <testsuite name="cal-check" ${counts}>
${cases.join('')}  </testsuite>
</testsuites>
`;
};

function caseOf(finding: ReportedFinding, { fails }: ReportContent): string {
  const { code, message, severity, file, line, character } = finding;
  const element = fails(severity) ? 'failure' : 'skipped';
  const place = `${file}:${line}:${character}`;
  return `    <testcase classname="${inXml(file)}" name="${inXml(`${code} (${line}:${character})`)}">
      <${element} message="${inXml(message)}">${inXml(`${place}: ${severity} ${code}`)}</${element}>
    </testcase>
`;
}

/** Without any test the platform would warn that there are no results. */
const emptyCase = ({ isComplete }: ReportContent) =>
  isComplete
    ? '    <testcase classname="cal-check" name="nothing new was found"/>\n'
    : '    <testcase classname="cal-check" name="some files could not be checked"><skipped/></testcase>\n';
