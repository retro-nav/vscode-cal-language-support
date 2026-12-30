import { azureReport } from './azure.ts';
import { githubReport } from './github.ts';
import { gitlabReport } from './gitlab.ts';
import { junitReport } from './junit.ts';
import type { WriteReport } from './report.ts';
import { sarifReport } from './sarif.ts';
import { textReport } from './text.ts';

export const formats = {
  text: textReport,
  github: githubReport,
  sarif: sarifReport,
  gitlab: gitlabReport,
  azure: azureReport,
  junit: junitReport,
} satisfies Record<string, WriteReport>;

export type FormatName = keyof typeof formats;

export const isFormatName = (name: string): name is FormatName => Object.hasOwn(formats, name);
export const formatNames: readonly FormatName[] = Object.keys(formats).filter(isFormatName);
