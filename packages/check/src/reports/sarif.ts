import { type Severity, generalMessageOf, codeRules, familyOf, isRuleCode, pageOf } from '@cal/core';
import type { ReportedFinding } from '../find.ts';
import type { WriteReport } from './report.ts';

const LEVEL: Record<Severity, string> = { error: 'error', warning: 'warning', hint: 'note' };

/** SARIF 2.1.0, with what GitHub asks for: https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support */
export const sarifReport: WriteReport = ({ findings, isComplete, version }) => {
  const codes = [...new Set(findings.map(({ code }) => code))].sort();
  const run = {
    tool: {
      driver: {
        name: 'cal-check',
        version,
        informationUri: 'https://github.com/retro-nav/vscode-cal-language-support',
        rules: codes.map(toRule),
      },
    },
    invocations: [{ executionSuccessful: isComplete }],
    columnKind: 'utf16CodeUnits',
    results: findings.map((finding) => toResult(finding, codes.indexOf(finding.code))),
  };
  return `${JSON.stringify({ $schema: 'https://json.schemastore.org/sarif-2.1.0.json', version: '2.1.0', runs: [run] }, null, 2)}\n`;
};

function toRule(code: string) {
  const summary = isRuleCode(code) ? `Finds ${codeRules[code].finds}` : generalMessageOf(code);
  return {
    id: code,
    shortDescription: { text: summary },
    fullDescription: { text: generalMessageOf(code) },
    help: { text: `See ${pageOf(code)}` },
    helpUri: pageOf(code),
    ...(isRuleCode(code) && { properties: { tags: [familyOf(code)] } }),
  };
}

const toResult = (finding: ReportedFinding, ruleIndex: number) => ({
  ruleId: finding.code,
  ruleIndex,
  level: LEVEL[finding.severity],
  message: { text: finding.message },
  locations: [
    {
      physicalLocation: {
        artifactLocation: { uri: encodeURI(finding.file).replace(/[?#]/g, encodeURIComponent) },
        region: {
          startLine: finding.line,
          startColumn: finding.character,
          endLine: finding.endLine,
          endColumn: finding.endCharacter,
        },
      },
    },
  ],
  partialFingerprints: { primaryLocationLineHash: `${finding.fingerprint}:1` },
});
