import type { Binding, Meaning, Variable } from '../../meaning/binding/binding.ts';
import type { FunctionDeclaration, ObjectDeclaration } from '../../declarations/declarations.ts';

/** LEX-004. The limit of functions is not proven; that of variables is the longest name that C/SIDE is known to take. */
const LONGEST_FIELD = 30;
const LONGEST_NAME = 128;

export interface RenameTarget {
  name: string;
  /** So many characters a new name may have. */
  longest: number;
}
export interface Refusal {
  refusal: string;
}

/** What can be renamed (F-REF-1), or why it cannot. `around` is the object in which somebody asks. */
export function renameTarget(
  { meaning }: Pick<Binding, 'meaning'>,
  around?: ObjectDeclaration,
): RenameTarget | Refusal {
  switch (meaning.is) {
    case 'variable':
      return variableTarget(meaning.variable, around);
    case 'field':
      return declaredTarget(meaning.table, meaning.field, LONGEST_FIELD);
    case 'function':
      return declaredTarget(meaning.object, meaning.function, LONGEST_NAME);
    default:
      return {
        refusal: `Only variables, parameters, functions and fields can be renamed. This is ${describe(meaning)}.`,
      };
  }
}

const DESCRIPTIONS: Partial<Record<Meaning['is'], string>> = {
  'platform function': 'a function of the platform',
  'trigger event': 'an event of the platform',
  option: 'an option',
  object: 'an object',
  column: 'a column',
  control: 'a control',
  word: 'a word of the language',
};
const describe = ({ is }: Meaning): string => DESCRIPTIONS[is] ?? 'a name whose meaning is not known';

function declaredTarget(owner: ObjectDeclaration, { name, at }: { name: string; at: number }, longest: number) {
  if (owner.at < 0 || at < 0) {
    return { refusal: `'${name}' belongs to the platform.` };
  }
  return owner.damaged
    ? { refusal: `${owner.type} ${owner.id} has syntax errors, so not every use of '${name}' can be found.` }
    : { name, longest };
}

const RENAMED_SCOPES: Variable['scope'][] = ['local', 'parameter', 'return value', 'global'];

function variableTarget(variable: Variable, around: ObjectDeclaration | undefined): RenameTarget | Refusal {
  const { name, at, scope, written = '' } = variable;
  if (at < 0 || !RENAMED_SCOPES.includes(scope) || !name) {
    return { refusal: `'${name}' is not declared as a variable here.` };
  }
  if (around?.damaged) {
    return { refusal: `The object has syntax errors, so not every use of '${name}' can be found.` };
  }
  if (/\bWITHEVENTS\b/i.test(written)) {
    return { refusal: `The functions for the events of '${name}' carry its name (DCL-045).` };
  }
  if (scope === 'global' && around?.functions.some(({ publishes }) => publishes?.globals)) {
    return {
      refusal: `Subscribers in other objects may use '${name}', because an event gives them the global variables (DCL-042).`,
    };
  }
  const { publishes, subscribes } = (scope === 'parameter' && functionAround(around, at)) || {};
  if (publishes || subscribes) {
    return {
      refusal: `The publisher and its subscribers must use the same name for the parameter '${name}' (DCL-041).`,
    };
  }
  return { name, longest: LONGEST_NAME };
}

const functionAround = (object: ObjectDeclaration | undefined, offset: number): FunctionDeclaration | undefined =>
  object?.functions.findLast(({ at }) => at <= offset);

/** Why a name cannot be given at all; nothing when it can. */
export function problemOfNewName(name: string, longest: number): string | undefined {
  if (!name) {
    return 'A name needs at least one character.';
  }
  if (/["\u0000-\u001f\u007f]/.test(name)) {
    return 'A name cannot contain a quotation mark or a line break (LEX-002).';
  }
  return name.length > longest
    ? `The name has ${name.length} characters. At most ${longest} are allowed here (LEX-004).`
    : undefined;
}
