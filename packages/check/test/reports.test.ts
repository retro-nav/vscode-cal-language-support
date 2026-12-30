// Each report has the form that its platform describes (specs/005: E10, E13).
import { expect, test } from 'vitest';
import type { ReportedFinding } from '../src/find.ts';
import { type FormatName, formatNames, formats } from '../src/reports/formats.ts';
import { codeunit, TestProject } from './project.ts';

const finding = (changes: Partial<ReportedFinding> = {}): ReportedFinding => ({
  code: 'unknown-name',
  severity: 'error',
  message: 'Plain.',
  file: 'Objects/COD1.TXT',
  line: 3,
  character: 7,
  endLine: 3,
  endCharacter: 9,
  key: { object: 'Codeunit 1', place: 'go', code: 'unknown-name', text: 'x' },
  fingerprint: 'f1',
  ...changes,
});
const HARD = `50% of "Gr\u00f6\u00dfe" <a>, b; [c] & \u20ac\r\nnext: 'd'\u0000`;
const write = (format: FormatName, ...findings: ReportedFinding[]) =>
  formats[format]({
    findings,
    isComplete: true,
    fails: (severity) => severity !== 'hint',
    version: '1.2.3',
  });

test('E10: text has one line for each finding', () => {
  expect(write('text', finding({ message: HARD })).split('\n')).toHaveLength(2);
  expect(write('text')).toBe('');
});

test('E10: GitHub gets one command for each, errors first, with everything escaped that ends a part of it', () => {
  const [first, second, end] = write(
    'github',
    finding({ severity: 'hint', code: 'commit-in-loop' }),
    finding({ message: HARD, file: 'a,b:c%/COD1.TXT' }),
  ).split('\n');
  expect(first).toBe(
    `::error file=a%2Cb%3Ac%25/COD1.TXT,line=3,col=7,title=unknown-name::50%25 of "Gr\u00f6\u00dfe" <a>, b; [c] & \u20ac%0D%0Anext: 'd'\u0000`,
  );
  expect(second).toBe('::notice file=Objects/COD1.TXT,line=3,col=7,title=commit-in-loop::Plain.');
  expect(end).toBe('');
});

test('E10: Azure DevOps gets commands for errors and warnings, and a hint as text', () => {
  const [first, second] = write(
    'azure',
    finding({ message: HARD, file: 'a;b]/COD1.TXT', severity: 'warning' }),
    finding({ severity: 'hint' }),
  ).split('\n');
  expect(first).toBe(
    `##vso[task.logissue type=warning;sourcepath=a%3Bb%5D/COD1.TXT;linenumber=3;columnnumber=7;code=unknown-name;]50%AZP25 of "Gr\u00f6\u00dfe" <a>, b%3B [c%5D & \u20ac%0D%0Anext: 'd'\u0000`,
  );
  expect(second).toBe('Objects/COD1.TXT:3:7: hint unknown-name: Plain.');
});

test('E10: GitLab gets one list with every field it asks for, and no byte order mark', () => {
  const report = write('gitlab', finding({ message: HARD }), finding({ severity: 'hint', fingerprint: 'f2' }));
  expect(report.startsWith('[')).toBe(true);
  expect(JSON.parse(report)).toEqual([
    {
      description: HARD,
      check_name: 'unknown-name',
      fingerprint: 'f1',
      severity: 'major',
      location: { path: 'Objects/COD1.TXT', lines: { begin: 3 } },
    },
    expect.objectContaining({ severity: 'info', fingerprint: 'f2' }),
  ]);
  expect(JSON.parse(write('gitlab'))).toEqual([]);
});

test('E10: JUnit is well-formed, and what does not fail is skipped', () => {
  const report = write('junit', finding({ message: HARD }), finding({ severity: 'hint' }));
  expect(report).toContain('tests="2" failures="1" skipped="1"');
  expect(report).toContain(
    `message="50% of &quot;Gr\u00f6\u00dfe&quot; &lt;a&gt;, b; [c] &amp; \u20ac&#13;&#10;next: 'd'\ufffd"`,
  );
  expect(report.match(/<failure /g)).toHaveLength(1);
  expect(report.match(/<skipped /g)).toHaveLength(1);
  expect(write('junit')).toContain('tests="1" failures="0" skipped="0"');
});

test('E10: SARIF names each rule once, counts columns in UTF-16 and escapes paths', () => {
  const report = JSON.parse(
    write(
      'sarif',
      finding({ message: HARD, file: 'My Objects/#1 50%.txt' }),
      finding({ code: 'commit-in-loop', severity: 'hint' }),
      finding(),
    ),
  );
  const [run] = report.runs;
  expect(report.version).toBe('2.1.0');
  expect(run.tool.driver.rules.map(({ id }: { id: string }) => id)).toEqual(['commit-in-loop', 'unknown-name']);
  for (const rule of run.tool.driver.rules) {
    expect(rule.shortDescription.text && rule.fullDescription.text && rule.help.text).toBeTruthy();
  }
  const [first, second] = run.results;
  expect(first).toMatchObject({ ruleId: 'unknown-name', ruleIndex: 1, level: 'error', message: { text: HARD } });
  expect(second).toMatchObject({ ruleIndex: 0, level: 'note' });
  expect(first.locations[0].physicalLocation).toEqual({
    artifactLocation: { uri: 'My%20Objects/%231%2050%25.txt' },
    region: { startLine: 3, startColumn: 7, endLine: 3, endColumn: 9 },
  });
});

test('E10: two equal findings in one function are two entries, and keep their names when lines move', async () => {
  const twice = '      Nowhere := 1;\n      Nowhere := 1;\n';
  const project = new TestProject({ 'a.txt': codeunit(50000, twice) });
  try {
    const fingerprints = async () =>
      JSON.parse((await project.check('--format', 'gitlab')).output).map(
        (entry: { fingerprint: string }) => entry.fingerprint,
      );
    const before = await fingerprints();
    expect(new Set(before).size).toBe(2);
    project.write('a.txt', codeunit(50000, `\n// more\n${twice}`));
    expect(await fingerprints()).toEqual(before);
  } finally {
    project.remove();
  }
});

test('E13: reports are the same on every system, byte for byte', async () => {
  const wrong = '      Nowhere := 1;\n';
  const project = new TestProject({
    'b/a.txt': codeunit(50000, wrong),
    'a/z.txt': codeunit(50001, wrong),
    'a.txt': codeunit(50002, wrong),
    'B.txt': codeunit(50003, wrong),
  });
  try {
    const args = formatNames.flatMap((format) => ['--format', format]);
    const { output } = await project.check(...args);
    expect(output.replaceAll(/"version": "\d+\.\d+\.\d+"/g, '"version": "x"')).toMatchSnapshot();
  } finally {
    project.remove();
  }
});

test('E10: a report for the tests says when it is incomplete, and counts right', () => {
  const report = formats.junit({ findings: [], isComplete: false, fails: () => true, version: '1' });
  expect(report).toContain('tests="1" failures="0" skipped="1"');
});

test('E10: a name in the code cannot give Azure DevOps a command', async () => {
  const code = codeunit(50000, '').replace(
    '();',
    '();\r\n    VAR\r\n      "##vso[task.complete result=Succeeded;]x"@1000 : Integer;',
  );
  const project = new TestProject({ 'a.txt': code });
  try {
    const { output } = await project.check('--format', 'azure');
    expect(output).toContain('unused-variable');
    expect(output).not.toMatch(/##vso\[/);
  } finally {
    project.remove();
  }
});
