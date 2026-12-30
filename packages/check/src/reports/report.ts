import type { Severity } from '@cal/core';
import type { ReportedFinding } from '../find.ts';

/** What a report says: only what is new. */
export interface ReportContent {
  findings: readonly ReportedFinding[];
  /** False when some files could not be checked: then there may be more. */
  isComplete: boolean;
  /** Does a finding of this seriousness make the check fail? */
  fails(severity: Severity): boolean;
  version: string;
}
export type WriteReport = (content: ReportContent) => string;
