// Reads single properties with the parser and the binder, and compares the names in them with those of the metadata.
import {
  CalDocument,
  SyntaxKind,
  type ObjectDeclaration,
  type Placed,
  type Workspace,
  childrenOf,
  isTrivia,
  ValueBinder,
} from '../src/index.ts';

/** The names that must stand in a property, by what they name. */
export interface ExpectedNames {
  tables?: string[];
  fields?: string[];
  options?: string[];
  texts?: string[];
}
export interface CheckedProperty {
  where: string;
  property: string;
  value: string;
  names?: ExpectedNames;
  /** The table with the property, and for each name `table.field` or why it has no meaning (PRP-013). */
  meanings?: { owner: ObjectDeclaration; expected: string[] };
}

const KINDS_OF_NAMES: [keyof ExpectedNames, number][] = [
  ['tables', SyntaxKind.TableReference],
  ['fields', SyntaxKind.FieldReference],
  ['options', SyntaxKind.OptionMember],
  ['texts', SyntaxKind.LanguageText],
];
const NOT_IN_NAMES = new Set<number>([SyntaxKind.Comma, SyntaxKind.Semicolon, SyntaxKind.LangCode, SyntaxKind.Eq]);
const MOST_FAILURES = 30;

export class PropertyCheck {
  readonly counts: Record<string, number> = {};
  readonly failures: string[] = [];
  failed = 0;
  boundNames = 0;
  private readonly workspace: Workspace;

  constructor(workspace: Workspace) {
    this.workspace = workspace;
  }

  fail(message: string) {
    this.failed++;
    if (this.failures.length < MOST_FAILURES) {
      this.failures.push(message);
    }
  }

  check(checked: CheckedProperty) {
    const { where, property, value, names = {} } = checked;
    this.counts[property] = (this.counts[property] ?? 0) + 1;
    const doc = new CalDocument(tableWith(property, value));
    const wrong = [...damageIn(doc), ...namesNotAsExpected(doc, names), ...this.meaningsNotAsExpected(doc, checked)];
    if (wrong.length) {
      this.fail(`${where} ${property}=${value.slice(0, 160)}\n    ${wrong.join('; ')}`);
    }
  }

  private meaningsNotAsExpected(doc: CalDocument, { property, meanings }: CheckedProperty): string[] {
    if (!meanings) {
      return [];
    }
    const { owner, expected } = meanings;
    const [value] = find(rootOf(doc), property === 'CalcFormula' ? SyntaxKind.CalcFormula : SyntaxKind.TableRelation);
    const record = { kind: 'Record', id: owner.id };
    const sides = { object: owner, left: record, right: record, records: new Map() };
    const found = new ValueBinder({ workspace: this.workspace, text: doc.text, property, sides })
      .bind(value)
      .map(({ meaning }) => meaning)
      .filter(({ is }) => is !== 'object' && is !== 'option')
      .map((meaning) => (meaning.is === 'field' ? `${meaning.table.id}.${meaning.field.id}` : meaning.is));
    this.boundNames += found.length;
    return isEqual(found, expected) ? [] : [`bound to ${found.join(' ')} instead of ${expected.join(' ')}`];
  }
}

/** The property twice: between two others and as the last one. Neither neighbour may be harmed. */
function tableWith(property: string, value: string): string {
  const written = `${property}=${/;|^[ [\]]|[ ]$|[\r\n]/.test(value) ? `[${value}]` : value}`;
  return [
    'OBJECT Table 1 A',
    '{',
    '  FIELDS',
    '  {',
    '    { 1   ;   ;A                   ;Code20        ;Description=before;',
    `                                                   ${written};`,
    '                                                   Description=after }',
    `    { 2   ;   ;B                   ;Code20        ;${written} }`,
    '    { 3   ;   ;C                   ;Code20         }',
    '  }',
    '}',
    '',
  ].join('\r\n');
}

const rootOf = (doc: CalDocument): Placed => ({ node: doc.root, start: 0 });
const isEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function find(place: Placed, kind: number): Placed[] {
  if (place.node.kind === kind) {
    return [place];
  }
  return place.node.children ? [...childrenOf(place)].flatMap((child) => find(child, kind)) : [];
}

function leaves(place: Placed): Placed[] {
  if (place.node.children) {
    return [...childrenOf(place)].flatMap(leaves);
  }
  return isTrivia(place.node.kind) ? [] : [place];
}

function damageIn(doc: CalDocument): string[] {
  const damage: string[] = [];
  const [problem] = doc.problems();
  if (problem) {
    damage.push(`${problem.code} ${problem.detail ?? ''}`);
  }
  if (doc.gaps()) {
    damage.push('not understood');
  }
  if (find(rootOf(doc), SyntaxKind.Entry).length !== 3 || find(rootOf(doc), SyntaxKind.Property).length !== 4) {
    damage.push('it ran into its neighbours');
  }
  return damage;
}

function namesNotAsExpected(doc: CalDocument, names: ExpectedNames): string[] {
  return KINDS_OF_NAMES.flatMap(([what, kind]) => {
    const expected = names[what];
    if (!expected) {
      return [];
    }
    const found = namesOfOneProperty(doc, kind);
    return isEqual(found, expected)
      ? []
      : [`${what}: ${JSON.stringify(found).slice(0, 200)} instead of ${JSON.stringify(expected).slice(0, 200)}`];
  });
}

/** The property stands there twice and must be read the same both times; if not, the names of both are given. */
function namesOfOneProperty(doc: CalDocument, kind: number): string[] {
  const names = find(rootOf(doc), kind).map((place) => nameIn(doc, place));
  const first = names.slice(0, names.length / 2);
  const second = names.slice(names.length / 2);
  return isEqual(first, second) ? first : names;
}

function nameIn(doc: CalDocument, place: Placed): string {
  const written = leaves(place)
    .filter(({ node }) => !NOT_IN_NAMES.has(node.kind))
    .map((leaf) => doc.slice(leaf))
    .join('');
  return place.node.kind === SyntaxKind.LanguageText ? written : written.replace(/^"(.*)"$/s, '$1');
}
