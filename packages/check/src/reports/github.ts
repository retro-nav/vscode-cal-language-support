import type { Severity } from '@cal/core';
import type { WriteReport } from './report.ts';

const COMMAND: Record<Severity, string> = { error: 'error', warning: 'warning', hint: 'notice' };
const RANK: Record<Severity, number> = { error: 0, warning: 1, hint: 2 };

const inMessage = (text: string) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const inProperty = (text: string) => inMessage(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** Annotations: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands. GitHub shows only some, so errors come first. */
export const githubReport: WriteReport = ({ findings }) =>
  findings
    .toSorted((a, b) => RANK[a.severity] - RANK[b.severity])
    .map(({ severity, file, line, character, code, message }) => {
      const place = `file=${inProperty(file)},line=${line},col=${character},title=${inProperty(code)}`;
      return `::${COMMAND[severity]} ${place}::${inMessage(message)}\n`;
    })
    .join('');
