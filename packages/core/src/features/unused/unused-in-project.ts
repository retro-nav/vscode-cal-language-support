import { foldCase } from '../../platform/platform.ts';
import type { DeclaredReason, DeclaredThing, FileUses } from './file-uses.ts';

/** Why something is kept although nothing names it: `copied` by `TRANSFERFIELDS`, or its number or name stands in the code. */
export type KeptReason = DeclaredReason | 'copied' | 'number' | 'text';

export type Unused<Thing extends DeclaredThing = DeclaredThing> = Omit<Thing, 'kept'> & {
  /** RES-030 */
  state: 'unnamed' | 'named only';
  kept?: KeptReason;
};

const WORDS = /[\p{L}\p{N}_]+/gu;

/** Is there another object with this type and number, or name (OBJ-080)? */
type IsAmbiguous = (object: DeclaredThing['object']) => boolean;

/** Puts together what every file of a project says. All of them have to be added before `unused` is asked. */
export class ProjectUses<Thing extends DeclaredThing = DeclaredThing> {
  private readonly isAmbiguous: IsAmbiguous;
  private readonly declared: Thing[] = [];
  private readonly used = new Set<string>();
  private readonly named = new Set<string>();
  private readonly doubtful = new Set<string>();
  private readonly copied = new Set<number>();
  private readonly numbers = new Set<number>();
  private readonly fieldNumbers = new Set<number>();
  private readonly texts = new Set<string>();

  constructor(isAmbiguous: IsAmbiguous) {
    this.isAmbiguous = isAmbiguous;
  }

  add({ declared, ...uses }: Omit<FileUses, 'declared'> & { declared: Thing[] }) {
    for (const thing of declared) {
      this.declared.push(thing);
    }
    for (const key of ['used', 'named', 'doubtful', 'texts'] as const) {
      for (const item of uses[key]) {
        this[key].add(item);
      }
    }
    for (const key of ['copied', 'numbers', 'fieldNumbers'] as const) {
      for (const item of uses[key]) {
        this[key].add(item);
      }
    }
  }

  /** Everything that nothing uses, also what there is a reason to keep. */
  *unused(): Generator<Unused<Thing>> {
    for (const thing of this.declared) {
      if (!this.used.has(thing.identity) && !this.isDoubtful(thing) && !this.isAmbiguous(thing.object)) {
        const state = this.named.has(thing.identity) ? 'named only' : 'unnamed';
        yield { ...thing, state, kept: thing.kept ?? this.reasonToKeep(thing) };
      }
    }
  }

  /** In doubt it is used (RES-033). */
  private isDoubtful({ kind, name: written, id }: Thing): boolean {
    const name = foldCase(written);
    const words = name.match(WORDS) ?? [];
    return (
      this.doubtful.has(name) ||
      (words.length > 0 && words.every((word) => this.doubtful.has(word))) ||
      (kind === 'object' && this.doubtful.has(String(id))) ||
      (kind === 'field' && this.doubtful.has(`field${id}`))
    );
  }

  private reasonToKeep({ kind, name, id = 0, object }: Thing): KeptReason | undefined {
    switch (kind) {
      case 'function':
        return this.texts.has(foldCase(name)) ? 'text' : undefined;
      case 'object':
        return this.numbers.has(id) ? 'number' : undefined;
      case 'field':
        if (this.copied.has(object.id)) {
          return 'copied';
        }
        return this.fieldNumbers.has(id) ? 'number' : undefined;
    }
  }
}
