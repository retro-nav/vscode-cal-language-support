import type { Placed } from '../../document/document.ts';
import { endOf, isName } from '../../document/place-queries.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';

/** Where a statement leads: to the next one, out of the loop, or out of the function. */
type Way = 'on' | 'out of the loop' | 'out';

const ENDING_ANYWHERE = ['error', 'fielderror'];
/** Of `CurrReport` and `currXMLport`, not of a variable that is a report. */
const ENDING_THE_TRIGGER = ['quit', 'skip', 'break'];

/** Statements that never run, because the one before them always leads elsewhere (SEM-092, STM-043). */
export function unreachableCode(code: Placed, types: ExpressionTypes): CodeProblem<'unreachable-code'>[] {
  const flow = new Flow(types);
  flow.follow(code);
  return flow.unreachable;
}

/** A single statement that ends the function, the trigger or the loop. */
export function leavesAtOnce(statement: Placed | undefined, types: ExpressionTypes): boolean {
  let only = statement;
  while (only?.node.kind === SyntaxKind.Block) {
    const inside = statementsOf(only);
    only = inside.length === 1 ? inside[0] : undefined;
  }
  return (
    only !== undefined &&
    LEAVING.has(only.node.kind) &&
    (only.node.kind === SyntaxKind.BreakStatement || new Flow(types).follow(only) === 'out')
  );
}
const LEAVING = new Set<number>([SyntaxKind.ExitStatement, SyntaxKind.BreakStatement, SyntaxKind.Call]);

export const isStatement = ({ node }: Placed) => node.kind >= SyntaxKind.Block && node.kind <= SyntaxKind.Call;
const statementsOf = (place: Placed) => partsOf(place).filter(isStatement);

class Flow {
  readonly unreachable: CodeProblem<'unreachable-code'>[] = [];
  private readonly types: ExpressionTypes;
  private loops = 0;

  constructor(types: ExpressionTypes) {
    this.types = types;
  }

  follow(place: Placed | undefined): Way {
    if (!place || place.node.hasProblem) {
      return 'on';
    }
    switch (place.node.kind) {
      case SyntaxKind.Block:
        return this.list(partsOf(place));
      case SyntaxKind.IfStatement:
        return this.choice(place);
      case SyntaxKind.CaseStatement:
        return this.case(place);
      case SyntaxKind.RepeatStatement:
        return this.repeat(place);
      case SyntaxKind.WithStatement:
        return this.follow(behind(place, SyntaxKind.Do));
      case SyntaxKind.WhileStatement:
      case SyntaxKind.ForStatement:
      case SyntaxKind.ForEachStatement:
        this.inLoop(() => this.follow(behind(place, SyntaxKind.Do)));
        return 'on'; // it may run no time at all
      case SyntaxKind.ExitStatement:
        return 'out';
      case SyntaxKind.BreakStatement:
        return this.loops > 0 ? 'out of the loop' : 'on'; // no rule says what it does elsewhere
      case SyntaxKind.Call:
        return this.endsExecution(place) ? 'out' : 'on';
      default:
        return 'on'; // code behind ASSERTERROR runs (STM-050)
    }
  }

  private list(parts: Placed[]): Way {
    const statements = parts.filter(isStatement);
    for (const [i, statement] of statements.entries()) {
      const way = this.follow(statement);
      if (way === 'on') {
        continue;
      }
      if (i + 1 < statements.length) {
        const end = endOf(statements[statements.length - 1]);
        this.unreachable.push({ code: 'unreachable-code', start: statements[i + 1].start, end });
      }
      return way;
    }
    return 'on';
  }

  private choice(place: Placed): Way {
    const ways = [behind(place, SyntaxKind.Then), behind(place, SyntaxKind.Else)].map((branch) => this.follow(branch));
    return together(ways);
  }

  private case(place: Placed): Way {
    const parts = partsOf(place);
    const ways = parts
      .filter(({ node }) => node.kind === SyntaxKind.CaseLine)
      .map((line) => this.follow(behind(line, SyntaxKind.Colon)));
    const otherwise = parts.find(({ node }) => node.kind === SyntaxKind.CaseElse);
    return together([...ways, otherwise ? this.list(partsOf(otherwise)) : 'on']);
  }

  /** It runs once at least. A `BREAK` anywhere in it may lead to what follows. */
  private repeat(place: Placed): Way {
    const way = this.inLoop(() => this.list(partsOf(place)));
    return way === 'out' && !holdsBreak(place) ? 'out' : 'on';
  }

  private inLoop(follow: () => Way): Way {
    this.loops++;
    const way = follow();
    this.loops--;
    return way;
  }

  private endsExecution(call: Placed): boolean {
    const [called] = partsOf(call);
    const meaning = this.types.certain(called)?.meaning;
    if (meaning?.is !== 'platform function') {
      return false;
    }
    const name = foldCase(meaning.function.name);
    return ENDING_ANYWHERE.includes(name) || (ENDING_THE_TRIGGER.includes(name) && this.isOwnReport(called));
  }

  private isOwnReport(called: Placed): boolean {
    const receiver = partsOf(called).find(isName);
    const meaning = receiver && this.types.certain(receiver)?.meaning;
    return meaning?.is === 'variable' && meaning.variable.scope === 'system';
  }
}

/** The statement behind `THEN`, `ELSE`, `DO` or a colon; none when it is empty. */
export function behind(place: Placed, word: number): Placed | undefined {
  const parts = partsOf(place);
  const at = parts.findIndex(({ node }) => node.kind === word);
  const next = at < 0 ? undefined : parts[at + 1];
  return next && isStatement(next) ? next : undefined;
}

function together(ways: Way[]): Way {
  if (ways.includes('on')) {
    return 'on';
  }
  return ways.includes('out of the loop') ? 'out of the loop' : 'out';
}

const holdsBreak = (place: Placed): boolean =>
  place.node.kind === SyntaxKind.BreakStatement || partsOf(place).some(holdsBreak);
