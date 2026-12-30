import type { Placed } from '../../../document/document.ts';
import { isName } from '../../../document/place-queries.ts';
import type { Binding, Variable } from '../../../meaning/binding/binding.ts';
import { hiddenBy } from '../../../meaning/binding/call-forms.ts';
import type { CodeWithNames, Piece } from '../../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';

/** SEM-117 to 119 */
export type VariableHintCode = 'assigned-not-used' | 'name-hides-another' | 'temporary-without-temp';

interface VariableHint {
  code: VariableHintCode;
  details?: string[];
}

/** What the declaration of a variable leads its reader to believe. They are marked where they are declared. */
export function* variableHints(
  { declared, code }: Piece,
  typesOf: (code: CodeWithNames) => ExpressionTypes,
): Generator<CodeProblem<VariableHintCode>> {
  const read = new Map<CodeWithNames, VariableUses>();
  const usesIn = (around: CodeWithNames) => {
    const uses = read.get(around) ?? new VariableUses(around, typesOf(around));
    read.set(around, uses);
    return uses;
  };
  for (const { meaning, start, end } of declared) {
    if (meaning.is !== 'variable') {
      continue;
    }
    const { variable } = meaning;
    const isInFunction = variable.scope === 'local' || variable.scope === 'parameter';
    const around = isInFunction && code.find(({ locals }) => locals.get(foldCase(variable.name)) === variable);
    const hints = [...hintsOfName(variable), ...(around ? usesIn(around).hintsOf(variable) : [])];
    yield* hints.map((hint) => ({ ...hint, start, end }));
  }
}

/** `TempItem`, `ItemTmp`, but not `Attempt` or `Template`. */
const SAYS_TEMPORARY = /^[Tt]e?mp(?!late)|T(?:e?mp|E?MP)(?!late)/;

const DECLARED_BY_USER = new Set<Variable['scope']>(['local', 'parameter', 'global']);

/** SEM-119 */
export function hintsOfName({ name, type, scope }: Variable): VariableHint[] {
  const isMisleading = type.temporary && DECLARED_BY_USER.has(scope) && !SAYS_TEMPORARY.test(name);
  return isMisleading ? [{ code: 'temporary-without-temp', details: [name] }] : [];
}

/** The uses of all variables in one function, read once. */
export class VariableUses {
  private readonly uses = new Map<Variable, Binding[]>();
  private readonly assigned: ReadonlySet<number>;

  constructor({ place, names }: CodeWithNames, types: ExpressionTypes) {
    this.assigned = assignedNames(place, types);
    for (const name of names) {
      if (name.meaning.is === 'variable') {
        const { variable } = name.meaning;
        const uses = this.uses.get(variable) ?? [];
        uses.push(name);
        this.uses.set(variable, uses);
      }
    }
  }

  hintsOf(variable: Variable): VariableHint[] {
    const { name, scope } = variable;
    const uses = this.uses.get(variable) ?? [];
    const hints: VariableHint[] = [];
    const hidden = uses
      .filter(({ reason, unsure }) => reason === 'local' && !unsure)
      .flatMap(hiddenBy)
      .find(({ meaning, reason }) => (meaning.is === 'variable' && reason === 'global') || meaning.is === 'field');
    if (hidden) {
      const other = hidden.meaning.is === 'field' ? `a field of ${hidden.meaning.table.name}` : 'a global variable';
      hints.push({ code: 'name-hides-another', details: [name, other] });
    }
    if (scope === 'local' && uses.length && uses.every(({ start }) => this.assigned.has(start))) {
      hints.push({ code: 'assigned-not-used', details: [name] });
    }
    return hints;
  }
}

/** Where the names begin that get a value, unless it had to go somewhere: `Ok := Rec.INSERT` keeps an error away (EXP-023). */
function assignedNames(code: Placed, types: ExpressionTypes): Set<number> {
  const found = new Set<number>();
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    const parts = place.node.children ? partsOf(place) : [];
    if (place.node.kind === SyntaxKind.Assignment && parts[2] && isVariable(parts[0]) && !holdsCall(parts[2], types)) {
      found.add(parts[0].start);
    }
    waiting.push(...parts);
  }
  return found;
}

/** `Total` or `Totals[1]`, but not `Boat.Name`. */
const isVariable = (target: Placed): boolean =>
  isName(target) || partsOf(target).every((part) => isName(part) || part.node.kind === SyntaxKind.Index);

/** Also `NOT Rec.INSERT`. */
function holdsCall(value: Placed, types: ExpressionTypes): boolean {
  if (!isName(value) && value.node.kind !== SyntaxKind.Postfix) {
    return partsOf(value).some((part) => holdsCall(part, types));
  }
  const is = types.certain(value)?.meaning.is;
  return is === undefined || is === 'platform function' || is === 'function' || is === 'unknown';
}
