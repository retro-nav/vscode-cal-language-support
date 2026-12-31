import type { TextRange } from '../../text/text-range.ts';
import { JsonError, type JsonNode, readJson } from './json-tree.ts';

export interface JsonMistake extends TextRange {
  message: string;
}
type ReadValue = (value: JsonNode) => void;

/** Reads a file of the project, and notes each mistake with its place. */
export class JsonChecker {
  readonly mistakes: JsonMistake[] = [];

  /** Undefined when there is any mistake: half of a file would be a guess. */
  check<Content>(text: string, read: (root: JsonNode) => Content, parse = readJson): Content | undefined {
    try {
      const content = read(parse(text));
      return this.mistakes.length ? undefined : content;
    } catch (error) {
      if (!(error instanceof JsonError)) {
        throw error;
      }
      this.mistake(error.place, error.message);
      return undefined;
    }
  }

  protected readMembers(node: JsonNode, readers: Record<string, ReadValue>) {
    this.eachMember(node, (name, value, key) => {
      if (Object.hasOwn(readers, name)) {
        readers[name](value);
      } else {
        const known = Object.keys(readers).filter((reader) => !reader.startsWith('$'));
        this.mistake(key, `'${name}' is not known here. There are: ${known.join(', ')}.`);
      }
    });
  }

  protected eachMember(node: JsonNode, use: (name: string, value: JsonNode, key: JsonNode) => void) {
    if (node.is !== 'object') {
      this.mistake(node, 'Names with values belong here.');
      return;
    }
    const seen = new Set<string>();
    for (const { key, value } of node.members) {
      if (seen.has(key.value)) {
        this.mistake(key, `'${key.value}' stands here twice.`);
      } else {
        seen.add(key.value);
        use(key.value, value, key);
      }
    }
  }

  protected mistake({ start, end }: TextRange, message: string) {
    this.mistakes.push({ start, end, message });
  }
}
