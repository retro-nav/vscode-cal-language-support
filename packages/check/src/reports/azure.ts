import type { WriteReport } from './report.ts';
import { lineOf } from './text.ts';

const escaped = (text: string) =>
  text
    .replaceAll('%', '%AZP25')
    .replaceAll(';', '%3B')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A')
    .replaceAll(']', '%5D');

/** Log commands: https://learn.microsoft.com/en-us/azure/devops/pipelines/scripts/logging-commands. They know no hints. */
export const azureReport: WriteReport = ({ findings }) =>
  findings
    .map((finding) => {
      const { severity, file, line, character, code, message } = finding;
      if (severity === 'hint') {
        return lineOf(finding);
      }
      const place = `sourcepath=${escaped(file)};linenumber=${line};columnnumber=${character};code=${escaped(code)};`;
      return `##vso[task.logissue type=${severity};${place}]${escaped(message)}\n`;
    })
    .join('');
