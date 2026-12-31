import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { covers, firstOfKind } from '../../document/place-queries.ts';
import { foldCase } from '../../text/fold-case.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { objectIdentity } from '../checks/object-properties.ts';
import { type RuleCode, type Severity, usualLimit, usualSeverity } from './code-rules.ts';
import type { TestCodeSigns } from '../checks/test-code.ts';
import { entriesIn } from '../../document/entries.ts';
import { type NumberRanges, isOwnNumber } from '../../declarations/number-ranges.ts';

/** What a project says about one rule. What is missing is not limited. */
export type RuleSetting = 'off' | LimitedRule;
interface LimitedRule {
  severity?: Severity;
  objectTypes?: string[];
  numbers?: NumberRanges;
  /** Only for a rule that has a limit. */
  limit?: number;
}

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

/** What a rule is asked about: an object, or something in it. */
interface Judged {
  type: string;
  /** Whether it belongs to one of these numbers; without any, everything does. */
  isInside(ranges: NumberRanges): boolean;
}

/** How serious the project calls it there (F-RUL-2). Undefined where the rule does not count. */
export function severityFor(settings: RuleSettings, code: RuleCode, { type, isInside }: Judged): Severity | undefined {
  const setting = settings.rules[code] ?? {};
  if (setting === 'off') {
    return undefined;
  }
  const { severity = usualSeverity(code), objectTypes, numbers = [] } = setting;
  const isMeant =
    (!objectTypes || objectTypes.some((wanted) => foldCase(wanted) === foldCase(type))) &&
    [settings.ownNumbers, numbers].every(isInside);
  return isMeant ? severity : undefined;
}

/** More than this is found. Undefined for a rule that is off, or has no limit. */
export function limitFor({ rules }: RuleSettings, code: RuleCode): number | undefined {
  const setting = rules[code] ?? {};
  return setting === 'off' ? undefined : (setting.limit ?? usualLimit(code));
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
    const object = this.objects.find(({ place }) => covers(place, offset));
    return (
      object &&
      severityFor(this.settings, code, {
        type: object.type ?? '',
        isInside: (ranges) => this.isInside(ranges, object, offset),
      })
    );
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
