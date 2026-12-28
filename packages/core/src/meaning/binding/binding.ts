import type { FieldDeclaration, FunctionDeclaration, ObjectDeclaration } from '../../declarations/declarations.ts';
import type { Placed } from '../../document/document.ts';
import type { PlatformFunction, TriggerEvent } from '../../platform/platform.ts';
import { takes } from './call-forms.ts';
import { type Type, UNKNOWN } from '../../platform/types.ts';

/** The objects that are known. System tables need not be in it (OBJ-015). */
export interface Workspace {
  object(type: string, id: number): ObjectDeclaration | undefined;
  named(type: string, name: string): ObjectDeclaration | undefined;
}

export interface Variable {
  name: string;
  type: Type;
  at: number;
  scope: 'local' | 'parameter' | 'return value' | 'global' | 'data item' | 'element' | 'system';
  byReference?: boolean;
  /** The type as it is written. */
  written?: string;
  /** The texts of a text constant. */
  constant?: Placed;
}

/** Why a name means what it does (RES-001). `member` stands behind a dot, `argument` is a field that a function takes by name (EXP-030). */
export type Reason = 'with' | 'local' | 'implicit record' | 'global' | 'platform' | 'member' | 'argument';

/** What cannot be seen, so that the meaning stays open; `rule`: the rules themselves leave it open. */
export type UnknownCause = 'table' | 'object' | 'type' | 'rule';

/** Three results, never two: something, `unknown` when we cannot see enough, and `no member` when we can and it is not there. */
export type Meaning =
  | { is: 'variable'; variable: Variable }
  | { is: 'field'; table: ObjectDeclaration; field: FieldDeclaration }
  | { is: 'function'; object: ObjectDeclaration; function: FunctionDeclaration }
  | {
      is: 'platform function';
      function: PlatformFunction;
      owner: string;
      /** The number of the table, when it is called on a record. */
      table?: number;
    }
  | {
      is: 'option';
      name: string;
      ordinal: number;
      /** The field or variable whose option it is. */
      of?: Meaning;
    }
  | { is: 'trigger event'; event: TriggerEvent; type: string; id?: number; object?: ObjectDeclaration }
  | { is: 'object'; type: string; object?: ObjectDeclaration; name: string; id?: number }
  | {
      is: 'column' | 'control';
      name: string;
      at: number;
      type: Type;
      /** The query that has the column. */
      object?: ObjectDeclaration;
      /** Declared in `LABELS` of a report. */
      label?: true;
    }
  /** DATABASE, a platform option type and the like: they only introduce what follows. */
  | { is: 'word' }
  | { is: 'unknown'; why: UnknownCause; missing?: Type }
  | { is: 'no member'; of: string };

export interface Bound {
  meaning: Meaning;
  reason: Reason;
  type: Type;
  /** What the name would mean if it did not mean this; also shown where the order is not proven (OQ-14). */
  hides?: Bound;
  /** The operand of the WITH that it was found through, as it is written. */
  through?: string;
  /** It belongs to a record that is declared as temporary. */
  temporary?: true;
  /** A scope before this one could not be seen, and might have the name as well (RES-004). */
  unsure?: Meaning;
}

export interface Binding extends Bound {
  start: number;
  end: number;
  /** The name is given here, and not used. */
  declares?: boolean;
  /** What it names gets a new value here (STM-020). */
  writes?: boolean;
  /** How many arguments stand behind it in parentheses; none without parentheses. */
  arguments?: number;
  /** The name is given here although its scope has it already (SEM-004). */
  repeats?: true;
}

/** What may stand at one place of the code, for completion: names in the order of RES-001 with their meaning, or every object of a type. */
export interface Offer {
  after: 'nothing' | 'dot' | 'colons' | 'argument';
  names: (Bound & { name: string })[];
  objects?: string;
  /** An object whose names belong here could not be seen (RES-004). */
  unseen?: boolean;
}

/** What the code of one function or trigger can see. */
export interface Scope {
  object: ObjectDeclaration;
  locals: Map<string, Variable>;
  globals: Map<string, Variable>;
  /** `Rec`, or the record of the data item, whose members need no name in front of them (OBJ-002, OBJ-032). */
  implicit?: Type;
  /** Records around it, of which nobody knows whether their members can be named alone (OQ-22). */
  around?: Type[];
  /** Records whose name nobody knows, because it is that of a table that is not here (OBJ-030). Any name could be theirs. */
  nameless?: Type[];
  /** Named controls, for `CurrPage.Name`. */
  controls?: Map<string, { name: string; at: number; part?: number }>;
}

export const bound = (meaning: Meaning, reason: Reason, type: Type = UNKNOWN): Bound => ({ meaning, reason, type });

/** Nobody has shown which of two names wins (OQ-14, OQ-18, OQ-20, OQ-23). `given`: the number of arguments, if parentheses follow. */
export function unproven({ meaning, reason, hides }: Bound, given: number | undefined): boolean {
  if (!hides) {
    return false;
  }
  if (hides.meaning.is === 'platform function') {
    if (meaning.is === 'function') {
      return hides.meaning.owner !== 'Record' && takes(hides.meaning, given ?? 0); // RES-002
    }
    const isOwnVariable = reason === 'local' || reason === 'global';
    if (reason === 'member' || (given !== undefined && !isOwnVariable)) {
      return true;
    }
  }
  return (reason === 'with' && hides.reason === 'local') || (reason === 'implicit record' && hides.reason === 'global');
}
