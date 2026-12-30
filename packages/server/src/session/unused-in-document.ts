import { type FindingKey, type ObjectDeclaration, foldCase, isAboutProject, isReportedCode } from '@cal/core';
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
    const start = placeOf(key, objects.get(key.object));
    return start !== undefined && isReportedCode(code)
      ? [{ code, details, severity, key, start, end: start + endCharacter - character }]
      : [];
  });
}

/** Undefined when it is not there any more, or has another name. */
function placeOf({ code, place, text }: FindingKey, object: ObjectDeclaration | undefined): number | undefined {
  const isSame = ({ name }: { name: string }) => foldCase(name).trim().replace(/\s+/g, ' ').startsWith(text);
  switch (code) {
    case 'unused-object':
      return object && isSame(object) ? object.at : undefined;
    case 'unused-field':
      return object?.fields.find((field) => place === `fields ${field.id}` && isSame(field))?.at;
    default:
      return object?.functions.find(isSame)?.at;
  }
}
