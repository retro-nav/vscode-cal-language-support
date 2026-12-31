import { isAboutProject, isReportedCode, placeOfUnused } from '@cal/core';
import type { Finding } from '@cal/workspace';
import type { FoundProblem, OpenDocument } from './open-document.ts';

/** What nothing in the project uses, where an open document declares it now: text that is not saved may have moved it. */
export function unusedInDocument(document: OpenDocument, findings: readonly Finding[]): FoundProblem[] {
  const unused = findings.filter(({ code }) => isAboutProject(code));
  if (!unused.length) {
    return [];
  }
  const objects = new Map(document.objects().map((object) => [`${object.type} ${object.id}`, object]));
  return unused.flatMap(({ code, details, severity, key, character, endCharacter }) => {
    const start = placeOfUnused(key, objects.get(key.object));
    return start !== undefined && isReportedCode(code)
      ? [{ code, details, severity, key, start, end: start + endCharacter - character }]
      : [];
  });
}
