import type { CalDocument, Placed } from '../../document/document.ts';
import { foldCase } from '../../platform/platform.ts';
import { type NumberRanges, numberRanges } from '../looks/ours.ts';
import { objectNumber, objectProperty } from './object-properties.ts';
import type { Routines } from './routines.ts';

/** What tells that an object is test code, beside its subtype. Libraries for tests are ordinary codeunits, so a project adds its own (OBJ-064). */
export interface TestCodeSigns {
  numberRanges: NumberRanges;
  /** Whole tags of `Version List`, in small letters. */
  versionTags: ReadonlySet<string>;
}

const TEST_SUBTYPES = new Set(['test', 'testrunner']);
const TEST_TOOLKIT: NumberRanges[number] = [130000, 139999];
const TEST_TAG = 'test';

export function testCodeSigns(written: { numberRanges?: unknown; versionTags?: unknown } = {}): TestCodeSigns {
  const tags: unknown[] = Array.isArray(written.versionTags) ? written.versionTags : [];
  const ownTags = tags.filter((tag) => typeof tag === 'string').map(asTag);
  return {
    numberRanges: [TEST_TOOLKIT, ...numberRanges(written.numberRanges)],
    versionTags: new Set([TEST_TAG, ...ownTags.filter(Boolean)]),
  };
}

const asTag = (written: string) => foldCase(written.trim());

function isTestObject(doc: CalDocument, object: Placed, { numberRanges: ranges, versionTags }: TestCodeSigns): boolean {
  if (TEST_SUBTYPES.has(foldCase(objectProperty(doc, object, 'Subtype') ?? ''))) {
    return true;
  }
  const id = objectNumber(doc, object);
  if (id !== undefined && ranges.some(([from, to]) => id >= from && id <= to)) {
    return true;
  }
  const versions = objectProperty(doc, object, 'Version List') ?? '';
  return versions.split(',').some((tag) => versionTags.has(asTag(tag)));
}

/** The functions and triggers of a document that are test code. */
export class TestCode {
  private readonly doc: CalDocument;
  private readonly routines: Routines;
  private readonly signs: TestCodeSigns;
  private readonly known = new Map<Placed, boolean>();

  constructor(doc: CalDocument, routines: Routines, signs: TestCodeSigns) {
    this.doc = doc;
    this.routines = routines;
    this.signs = signs;
  }

  has(offset: number): boolean {
    const object = this.routines.around(offset)?.object;
    if (!object) {
      return false;
    }
    const isTest = this.known.get(object) ?? isTestObject(this.doc, object, this.signs);
    this.known.set(object, isTest);
    return isTest;
  }
}
