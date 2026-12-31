import type { MessagePort } from 'node:worker_threads';
import { type ObjectDeclaration, type Workspace, foldCase } from '@cal/core';

/** An object that a thread needs, by its number or by its name. */
export type AskedObject = { type: string; id: number } | { type: string; name: string };
export interface KnownObject {
  asked: AskedObject;
  object: ObjectDeclaration | null;
  /** There is another one with this type and number (OBJ-080). */
  isDoubled?: boolean;
}

/** An object names others, those name others again; no code goes deeper than this. */
const MAX_ROUNDS = 12;

/** `Table 18` is a number, `Table:18` a name. */
const keyOf = (asked: AskedObject): string =>
  'id' in asked ? `${asked.type} ${asked.id}` : `${asked.type}:${foldCase(asked.name)}`;

/** What a thread knows of the workspace: only what the thread with the index has told it. What is asked and not known is noted, so that it can be fetched. */
export class RemoteWorkspace implements Workspace {
  private readonly port: MessagePort;
  private readonly known = new Map<string, ObjectDeclaration | null>();
  private readonly doubled = new Map<string, boolean>();
  private missing = new Map<string, AskedObject>();
  private wake = () => {};

  constructor(port: MessagePort) {
    this.port = port;
  }

  object(type: string, id: number) {
    return this.find({ type, id });
  }
  named(type: string, name: string) {
    return this.find({ type, name });
  }
  isDoubled({ type, id }: ObjectDeclaration): boolean {
    const key = keyOf({ type, id });
    const isDoubled = this.doubled.get(key);
    if (isDoubled === undefined) {
      this.missing.set(key, { type, id });
    }
    return isDoubled ?? true; // as long as nobody knows, nothing is certain (SEM-100)
  }

  /** Asks again until no declaration is missing for the answer. */
  async complete<Answer>(ask: () => Answer): Promise<Answer> {
    for (let round = 1; ; round++) {
      this.missing = new Map();
      const answer = ask();
      if (!this.missing.size || round >= MAX_ROUNDS) {
        return answer;
      }
      await this.fetchMissing();
    }
  }
  learn(objects: KnownObject[]) {
    for (const { asked, object, isDoubled = false } of objects) {
      this.known.set(keyOf(asked), object);
      this.doubled.set(keyOf(object ? { type: object.type, id: object.id } : asked), isDoubled);
    }
    this.wake();
  }

  private fetchMissing(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
      this.port.postMessage({ need: [...this.missing.values()] });
    });
  }
  private find(asked: AskedObject): ObjectDeclaration | undefined {
    const key = keyOf(asked);
    const object = this.known.get(key);
    if (object === undefined) {
      this.missing.set(key, asked);
    }
    return object ?? undefined;
  }
}
