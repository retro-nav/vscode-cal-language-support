import type { Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';

/** Where a statement leads: to the next one, out of the loop, or out of the function. */
type Way = 'on' | 'out of the loop' | 'out';

const ENDING_ANYWHERE = ['error', 'fielderror'];
/** Of `CurrReport` and `currXMLport`. */
const ENDING_THE_TRIGGER = ['quit', 'skip', 'break'];
const REPORTS = ['report', 'xmlport'];

/** Statements that never run, because the one before them always leads elsewhere (SEM-092, STM-043). */
export function unreachableCode(code: Placed, types: ExpressionTypes): CodeProblem<'unreachable-code'>[] {
  const flow = new Flow(types);
  flow.follow(code);
  return flow.unreachable;
}

class Flow {
  readonly unreachable: CodeProblem<'unreachable-code'>[] = [];
  private readonly types: ExpressionTypes;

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
        this.follow(behind(place, SyntaxKind.Do));
        return 'on'; // it may run no time at all
      case SyntaxKind.ExitStatement:
        return 'out';
      case SyntaxKind.BreakStatement:
        return 'out of the loop';
      case SyntaxKind.Call:
        return this.endsExecution(place) ? 'out' : 'on';
      default:
        return 'on'; // code behind ASSERTERROR runs (STM-050)
    }
  }

  private list(parts: Placed[]): Way {
    const statements = parts.filter(({ node }) => node.kind >= SyntaxKind.Block && node.kind <= SyntaxKind.Call);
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
    const way = this.list(partsOf(place));
    return way === 'out' && !holdsBreak(place) ? 'out' : 'on';
  }

  private endsExecution(call: Placed): boolean {
    const meaning = this.types.certain(partsOf(call)[0])?.meaning;
    if (meaning?.is !== 'platform function') {
      return false;
    }
    const name = foldCase(meaning.function.name);
    return (
      ENDING_ANYWHERE.includes(name) || (ENDING_THE_TRIGGER.includes(name) && REPORTS.includes(foldCase(meaning.owner)))
    );
  }
}

/** The statement behind `THEN`, `ELSE`, `DO` or a colon; none when it is empty. */
function behind(place: Placed, word: number): Placed | undefined {
  const parts = partsOf(place);
  const at = parts.findIndex(({ node }) => node.kind === word);
  const next = at < 0 ? undefined : parts[at + 1];
  return next && next.node.kind >= SyntaxKind.Block && next.node.kind <= SyntaxKind.Call ? next : undefined;
}

function together(ways: Way[]): Way {
  if (ways.includes('on')) {
    return 'on';
  }
  return ways.includes('out of the loop') ? 'out of the loop' : 'out';
}

const holdsBreak = (place: Placed): boolean =>
  place.node.kind === SyntaxKind.BreakStatement || partsOf(place).some(holdsBreak);
