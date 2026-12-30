import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { covers, firstOfKind } from '../../document/place-queries.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { objectIdentity } from '../checks/object-properties.ts';
import { type RuleCode, type Severity, usualSeverity } from './code-rules.ts';
import type { TestCodeSigns } from '../checks/test-code.ts';
import { entriesIn } from '../../document/entries.ts';
import { type NumberRanges, isOwnNumber } from '../looks/ours.ts';

/** What a project says about one rule. What is missing is not limited. */
export type RuleSetting = 'off' | { severity?: Severity; objectTypes?: string[]; numbers?: NumberRanges };

/** Which rules count where. Plain data, so that it can be sent to a thread. */
export interface RuleSettings {
  /** Rules judge nothing else. Empty: every object is ours. */
  ownNumbers: NumberRanges;
  /** A rule that is not named is on everywhere. */
  rules: { readonly [code in RuleCode]?: RuleSetting };
}

/** What a project says about itself, for the checks. */
export interface CheckSettings {
  testCode?: TestCodeSigns;
  /** Undefined without a rule file: then no code rule counts (F-RUL-1). */
  rules?: RuleSettings;
  /** That every text should have, such as `ENU`; without any no text lacks one (F-TRN-1). */
  languages?: readonly string[];
}

export const everyRule: RuleSettings = { ownNumbers: [], rules: {} };

interface Field {
  place: Placed;
  id: number;
}
interface JudgedObject {
  place: Placed;
  type?: string;
  id?: number;
  /** Read only when a number decides something. */
  fields?: Field[];
}

/** Decides for each place of a document whether a rule counts there, and how much (F-RUL-2). */
export class RuleJudge {
  private readonly doc: CalDocument;
  private readonly settings: RuleSettings;
  private readonly objects: JudgedObject[];

  constructor(doc: CalDocument, settings: RuleSettings) {
    this.doc = doc;
    this.settings = settings;
    this.objects = childrenOf({ node: doc.root, start: 0 })
      .filter(({ node }) => node.kind === SyntaxKind.ObjectDecl)
      .map((place) => ({ place, ...objectIdentity(doc, place) }));
  }

  /** Undefined where the rule does not count. */
  severityOf(code: RuleCode, offset: number): Severity | undefined {
    const setting = this.settings.rules[code] ?? {};
    const object = this.objects.find(({ place }) => covers(place, offset));
    if (setting === 'off' || !object) {
      return undefined;
    }
    const { severity = usualSeverity(code), objectTypes, numbers = [] } = setting;
    const type = foldCase(object.type ?? '');
    const isMeant =
      (!objectTypes || objectTypes.some((wanted) => foldCase(wanted) === type)) &&
      [this.settings.ownNumbers, numbers].every((ranges) => this.isInside(ranges, object, offset));
    return isMeant ? severity : undefined;
  }

  /** By the numbers of the project; without any, everything is. */
  isOurs(offset: number): boolean {
    const object = this.objects.find(({ place }) => covers(place, offset));
    return !object || this.isInside(this.settings.ownNumbers, object, offset);
  }

  /** A field of ours in a table of somebody else is ours, with all that stands in it. */
  private isInside(ranges: NumberRanges, object: JudgedObject, offset: number): boolean {
    if (isOwnNumber(ranges, object.id)) {
      return true;
    }
    object.fields ??= this.fieldsOf(object.place);
    const field = object.fields.find(({ place }) => covers(place, offset));
    return field !== undefined && isOwnNumber(ranges, field.id);
  }

  private fieldsOf(object: Placed): Field[] {
    return [...entriesIn(this.doc, object)].flatMap(({ entry, isField }) => {
      const number = isField ? firstOfKind(entry, SyntaxKind.Column) : undefined;
      return number ? [{ place: entry, id: Number(this.doc.slice(number)) }] : [];
    });
  }
}
