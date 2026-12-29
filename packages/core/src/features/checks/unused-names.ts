import type { CalDocument } from '../../document/document.ts';
import type { Binding, Variable } from '../../meaning/binding/binding.ts';
import { hiddenBy } from '../../meaning/binding/call-forms.ts';
import type { Piece } from '../../meaning/meanings.ts';
import { foldCase } from '../../platform/platform.ts';
import type { CodeProblem } from './code-problem.ts';
import { isRunByPlatform } from './run-by-platform.ts';
import type { Routines } from './routines.ts';

export type UnusedNameCode = 'unused-variable' | 'unused-parameter';

/** Local variables and parameters that nothing in their function names (SEM-090, SEM-091). */
export function* unusedNames(
  doc: CalDocument,
  { declared, code }: Piece,
  routines: Routines,
): Generator<CodeProblem<UnusedNameCode>> {
  for (const { meaning, start, end } of declared) {
    if (meaning.is !== 'variable' || !['local', 'parameter'].includes(meaning.variable.scope)) {
      continue;
    }
    const { variable } = meaning;
    const around = code.find(({ locals }) => locals.get(foldCase(variable.name)) === variable);
    if (!around || around.names.some((name) => mayMean(doc, name, variable))) {
      continue;
    }
    const routine = routines.around(around.place.start);
    if (!routine) {
      continue;
    }
    if (variable.scope === 'local') {
      yield { code: 'unused-variable', start, end };
    } else if (variable.type.kind !== 'Notification' && !isRunByPlatform(doc, routine)) {
      // Whoever runs a function decides which parameters it has, so that it need not use them all (DCL-032).
      yield { code: 'unused-parameter', start, end };
    }
  }
}

/** In doubt it counts as a use (RES-033). Only what stands behind a dot, or as a field in a call, is certainly something else. */
function mayMean(doc: CalDocument, name: Binding, variable: Variable): boolean {
  const meanings = [name, ...hiddenBy(name)].map(({ meaning }) => meaning);
  if (meanings.some((meaning) => meaning.is === 'variable' && meaning.variable === variable)) {
    return true;
  }
  const isOther = (name.reason === 'member' || name.reason === 'argument') && name.meaning.is !== 'unknown';
  const written = doc.text.slice(name.start, name.end).replace(/^"|"$/g, '');
  return !isOther && foldCase(written) === foldCase(variable.name);
}
