import { JsonChecker, type JsonMistake } from '../json/json-checker.ts';
import type { JsonNode } from '../json/json-tree.ts';
import type { FindingKey } from './finding-key.ts';

/** Stands beside the rule file and holds the findings that a project accepts (F-RUL-4). */
export const BASELINE_FILE = 'cal-baseline.json';

/** Grows when `FindingKey` changes after the first release, so that an old file is refused and not silently without effect. */
const VERSION = 1;

/** How often something was accepted. */
interface Accepted {
  key: FindingKey;
  count: number;
}
export type BaselineResult = { baseline: Baseline } | { mistakes: JsonMistake[] };

export interface Comparison {
  /** For each finding, whether it is more than what was accepted. Of equal ones the last are new. */
  isNew: boolean[];
  /** So many accepted ones are not found any more. */
  unneeded: number;
}

const kindOf = (object: string, code: string) => `${object} ${code}`;
const idOf = ({ object, place, code, text }: FindingKey) => JSON.stringify([object, place, code, text]);

/** The findings that a project accepts. It never changes: `updated` and `extended` give another one. */
export class Baseline {
  private readonly accepted: ReadonlyMap<string, Accepted>;
  private readonly kinds: ReadonlySet<string>;
  /** How many findings are accepted. */
  readonly size: number;

  constructor(accepted: Iterable<Accepted> = []) {
    this.accepted = new Map([...accepted].map((entry) => [idOf(entry.key), entry]));
    const entries = [...this.accepted.values()];
    this.kinds = new Set(entries.map(({ key }) => kindOf(key.object, key.code)));
    this.size = entries.reduce((sum, { count }) => sum + count, 0);
  }

  static of(found: Iterable<FindingKey>): Baseline {
    return new Baseline(countsOf(found).values());
  }

  /** Whether it accepts anything of this kind in this object: finding the whole key takes longer. */
  mayAccept(object: string, code: string): boolean {
    return this.kinds.has(kindOf(object, code));
  }

  /** Takes as long as there are findings, however much is accepted: an editor asks with every key (Q-PER-1). */
  compare(found: readonly FindingKey[]): Comparison {
    const used = new Map<string, number>();
    let matched = 0;
    const isNew = found.map((key) => {
      const id = idOf(key);
      const count = used.get(id) ?? 0;
      if (count >= (this.accepted.get(id)?.count ?? 0)) {
        return true;
      }
      used.set(id, count + 1);
      matched++;
      return false;
    });
    return { isNew, unneeded: this.size - matched };
  }

  /** How many accepted findings are of these kinds. */
  countOf(isMeant: (code: string) => boolean): number {
    return [...this.accepted.values()].reduce((sum, { key, count }) => sum + (isMeant(key.code) ? count : 0), 0);
  }

  /** Without what is not found any more. Nothing is added. */
  updated(found: Iterable<FindingKey>): Baseline {
    const counts = countsOf(found);
    return new Baseline(
      [...this.accepted]
        .map(([id, { key, count }]) => ({ key, count: Math.min(count, counts.get(id)?.count ?? 0) }))
        .filter(({ count }) => count > 0),
    );
  }

  /** With everything that is found. Nothing is removed. */
  extended(found: Iterable<FindingKey>): Baseline {
    const both = new Map(this.accepted);
    for (const [id, { key, count }] of countsOf(found)) {
      both.set(id, { key, count: Math.max(count, both.get(id)?.count ?? 0) });
    }
    return new Baseline(both.values());
  }

  /** In a fixed order and with one line for each kind of finding, so that changes in it can be reviewed and merged. */
  toText(): string {
    const entries = [...this.accepted.values()].sort((a, b) => compareKeys(a.key, b.key));
    const texts = (ofCode: Accepted[]) => ofCode.map((entry): [string, Accepted] => [entry.key.text, entry]);
    const written = inBraces(grouped(entries, 'object'), 1, (inObject) =>
      inBraces(grouped(inObject, 'place'), 2, (inPlace) =>
        inBraces(grouped(inPlace, 'code'), 3, (ofCode) => inBraces(texts(ofCode), 4, ({ count }) => `${count}`)),
      ),
    );
    return `{\n  "version": ${VERSION},\n  "accepted": ${written}\n}\n`;
  }
}

function countsOf(found: Iterable<FindingKey>): Map<string, Accepted> {
  const counts = new Map<string, Accepted>();
  for (const key of found) {
    const id = idOf(key);
    counts.set(id, { key, count: (counts.get(id)?.count ?? 0) + 1 });
  }
  return counts;
}

// ---- writing

const compareTexts = (a: string, b: string) => Number(a > b) - Number(a < b);

/** `Table 9` stands before `Table 18`. */
function compareObjects(a: string, b: string): number {
  const [[typeA, idA], [typeB, idB]] = [a.split(' '), b.split(' ')];
  return compareTexts(typeA, typeB) || Number(idA) - Number(idB);
}

const compareKeys = (a: FindingKey, b: FindingKey) =>
  compareObjects(a.object, b.object) ||
  compareTexts(a.place, b.place) ||
  compareTexts(a.code, b.code) ||
  compareTexts(a.text, b.text);

const grouped = (entries: Accepted[], part: keyof FindingKey): [string, Accepted[]][] => [
  ...Map.groupBy(entries, ({ key }) => key[part]),
];

function inBraces<Item>(members: [string, Item][], depth: number, write: (item: Item) => string): string {
  if (!members.length) {
    return '{}';
  }
  const indent = '  '.repeat(depth);
  const lines = members.map(([name, item]) => `${indent}  ${JSON.stringify(name)}: ${write(item)}`);
  return `{\n${lines.join(',\n')}\n${indent}}`;
}

// ---- reading

class BaselineReader extends JsonChecker {
  read(root: JsonNode): Baseline {
    const accepted: Accepted[] = [];
    let version: JsonNode | undefined;
    this.readMembers(root, {
      version: (value) => {
        version = value;
      },
      accepted: (value) => {
        this.readAccepted(value, accepted);
      },
    });
    if (!version) {
      this.mistake(root, `The version is missing: "version": ${VERSION}.`);
    } else if (version.is !== 'other' || version.value !== VERSION) {
      this.mistake(version, `This program reads version ${VERSION} only. Accept the findings again to write it anew.`);
    }
    return new Baseline(accepted);
  }

  private readAccepted(node: JsonNode, accepted: Accepted[]) {
    this.eachMember(node, (object, places) =>
      this.eachMember(places, (place, codes) =>
        this.eachMember(codes, (code, texts) =>
          this.eachMember(texts, (text, count) => {
            accepted.push({ key: { object, place, code, text }, count: this.readCount(count) });
          }),
        ),
      ),
    );
  }

  private readCount(node: JsonNode): number {
    if (node.is === 'other' && typeof node.value === 'number' && Number.isInteger(node.value) && node.value > 0) {
      return node.value;
    }
    this.mistake(node, 'Write how often it was found: a whole number from 1 on.');
    return 0;
  }
}

export function readBaseline(text: string): BaselineResult {
  const reader = new BaselineReader();
  const baseline = reader.check(text, (root) => reader.read(root));
  return baseline ? { baseline } : { mistakes: reader.mistakes };
}
