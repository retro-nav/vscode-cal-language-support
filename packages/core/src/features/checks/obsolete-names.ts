import type { ObsoleteState } from '../../declarations/declarations.ts';
import type { Binding, Meaning } from '../../meaning/binding/binding.ts';
import type { Piece } from '../../meaning/meanings.ts';
import type { CodeProblem } from './code-problem.ts';

/** Uses of tables and fields that are obsolete (OBJ-014), in code and in the types of variables. */
export function obsoleteNames({ declared, code }: Piece): CodeProblem<'obsolete-name'>[] {
  return [...declared, ...code.flatMap(({ names }) => names)].flatMap((name) => {
    const state = name.declares || isUncertain(name) ? undefined : stateOf(name.meaning);
    return state ? [{ code: 'obsolete-name', start: name.start, end: name.end, details: [state] }] : [];
  });
}

const isUncertain = ({ unsure, mayDiffer }: Binding) => !!unsure || !!mayDiffer;

function stateOf(meaning: Meaning): ObsoleteState | undefined {
  switch (meaning.is) {
    case 'field':
      return meaning.field.obsolete;
    case 'object':
      return meaning.object?.obsolete;
    default:
      return undefined;
  }
}
