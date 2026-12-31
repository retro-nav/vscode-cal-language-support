import { stringify } from 'yaml';
import { type WrittenProject, projectOf } from './rule-file.ts';

/** The text of a new rule file (F-RUL-3): only what is set now and differs from the usual. What it leaves out counts as usual. */
export function newRuleFile(written: WrittenProject): string {
  const { encoding = 'auto', completeWorkspace, numberRanges = [], tests = {} } = projectOf(written);
  const testCode = Object.fromEntries(Object.entries(tests).filter(([, listed]) => listed.length));
  const settings = {
    ...(numberRanges.length && { numberRanges }),
    ...(Object.keys(testCode).length && { tests: testCode }),
    ...(encoding !== 'auto' && { encoding }),
    ...(completeWorkspace && { completeWorkspace }),
  };
  const lines = Object.keys(settings).length ? `\n${stringify(settings)}` : '';
  return `# C/AL settings of this project. Every code rule is on unless this file says otherwise.\n${lines}`;
}
