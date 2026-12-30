import type { Severity } from '@cal/core';
import type { WriteReport } from './report.ts';

const SEVERITY: Record<Severity, string> = { error: 'major', warning: 'minor', hint: 'info' };

/** Code Quality: https://docs.gitlab.com/ci/testing/code_quality/. No byte order mark. */
export const gitlabReport: WriteReport = ({ findings }) =>
  `${JSON.stringify(
    findings.map(({ code, message, fingerprint, severity, file, line }) => ({
      description: message,
      check_name: code,
      fingerprint,
      severity: SEVERITY[severity],
      location: { path: file, lines: { begin: line } },
    })),
    null,
    2,
  )}\n`;
