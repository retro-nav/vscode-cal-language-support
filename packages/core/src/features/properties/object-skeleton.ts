import { LAYOUT_SECTIONS } from '../../parser/structure.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { childrenOfKind, endOf, firstOfKind } from '../../document/place-queries.ts';
import { foldCase } from '../../text/fold-case.ts';
import { isSection, propertyName, sectionName } from './property-position.ts';

/** Properties that say which record something belongs to, and those of entries that are a record or a page themselves. */
const KEPT = new Set([
  'sourcetable',
  'sourcetabletemporary',
  'temporary',
  'dataitemtable',
  'dataitemlinkreference',
  'datasource',
  'linktable',
  'pagepartid',
  'providerid',
  'runobject',
  'name',
  'variablename',
  'methodtype',
  'method',
]);
const RECORDS = new Set(['dataitemtable', 'sourcetable', 'pagepartid']);
const WITHOUT_RECORDS = new Set(['CODE', 'OBJECT-PROPERTIES', ...LAYOUT_SECTIONS]);

export interface Skeleton {
  /** Up to the value that is left out. */
  before: string;
  after: string;
}

/** The object with only the properties that decide which names a value can hold, and without the value of `property`. */
export const objectSkeleton = (doc: CalDocument, object: Placed, property: Placed): Skeleton =>
  new SkeletonWriter(doc, property).write(object);

class SkeletonWriter {
  private readonly doc: CalDocument;
  private readonly target: Placed;
  private before = '';
  private written = '';

  constructor(doc: CalDocument, target: Placed) {
    this.doc = doc;
    this.target = target;
  }

  write(object: Placed): Skeleton {
    const header = firstOfKind(object, SyntaxKind.ObjectHeader);
    if (!header) {
      throw new Error(`the object at ${object.start} has no header`);
    }
    this.written = `${this.doc.slice(header).trimEnd()}\r\n{\r\n`;
    for (const section of childrenOfKind(object, SyntaxKind.Section)) {
      this.section(section);
    }
    return { before: this.before, after: `${this.written}}\r\n` };
  }

  private section(section: Placed) {
    const name = sectionName(this.doc, section);
    if (WITHOUT_RECORDS.has(name)) {
      return;
    }
    let isOpen = false;
    for (const child of childrenOf(section)) {
      if (child.node.kind === SyntaxKind.LBrace) {
        this.written += `${this.doc.text.slice(section.start, child.start)}{\r\n`;
        isOpen = true;
      } else if (isOpen) {
        this.sectionPart(child, name);
      }
    }
    if (isOpen) {
      this.written += '}\r\n';
    }
  }
  private sectionPart(part: Placed, section: string) {
    if (part.node.kind === SyntaxKind.Property) {
      this.property(part);
    } else if (part.node.kind === SyntaxKind.Entry) {
      // Text elements are parents too.
      if (section === 'ELEMENTS' || this.isNeeded(part)) {
        this.entry(part);
      }
    } else if (isSection(part)) {
      this.section(part);
    }
  }

  private isNeeded(entry: Placed): boolean {
    return (
      this.holdsTarget(entry) ||
      childrenOfKind(entry, SyntaxKind.Property).some((property) =>
        RECORDS.has(foldCase(propertyName(this.doc, property))),
      )
    );
  }
  private entry(entry: Placed) {
    const properties = childrenOfKind(entry, SyntaxKind.Property);
    if (!properties.length) {
      this.written += `${this.doc.slice(entry)}\r\n`;
      return;
    }
    this.written += this.doc.text.slice(entry.start, properties[0].start);
    for (const property of properties) {
      this.property(property);
    }
    this.written += ' }\r\n';
  }

  private property(property: Placed) {
    const name = propertyName(this.doc, property);
    if (property.start === this.target.start) {
      this.before = `${this.written}${name}=`;
      this.written = ';\r\n';
    } else if (this.holdsTarget(property)) {
      this.written += `${name}=`;
      for (const actions of childrenOfKind(property, SyntaxKind.ActionList)) {
        this.section(actions);
      }
      this.written += ';\r\n';
    } else if (KEPT.has(foldCase(name))) {
      this.written += `${this.doc.slice(property).replace(/;\s*$/, '')};\r\n`;
    }
  }
  private holdsTarget(place: Placed): boolean {
    return place.start <= this.target.start && endOf(place) >= endOf(this.target);
  }
}
