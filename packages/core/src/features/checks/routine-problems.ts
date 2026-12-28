import { attributeParts } from '../../declarations/attributes.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { childrenOfKind, endOf, firstOfKind, solidChildrenOf } from '../../document/place-queries.ts';
import { foldCase, returnsValue } from '../../platform/platform.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';

export type RoutineProblemCode =
  | 'exit-with-value'
  | 'publisher-with-code'
  | 'publisher-with-variables'
  | 'publisher-with-return-value'
  | 'subscriber-with-return-value'
  | 'try-function-with-return-value';

type RoutineProblem = CodeProblem<RoutineProblemCode>;

const PUBLISHERS = ['integration', 'business'];
export const ROUTINES = new Set<number>([SyntaxKind.Function, SyntaxKind.EventHandler, SyntaxKind.TriggerBody]);

/** A function or trigger, and the property that holds the trigger. */
export interface RoutinePlace {
  place: Placed;
  property?: Placed;
}

/** Every function and trigger inside a place. */
export function* routinesIn(outer: Placed, property?: Placed): Generator<RoutinePlace> {
  for (const place of childrenOf(outer)) {
    const { kind, children } = place.node;
    if (ROUTINES.has(kind)) {
      yield { place, property };
    } else if (children) {
      yield* routinesIn(place, kind === SyntaxKind.Property ? place : property);
    }
  }
}

/** What C/SIDE rejects in the head and the body of a function, whatever its names mean (SEM-010, 011, 013, 017). */
export function* routineProblems(doc: CalDocument, routine: RoutinePlace): Generator<RoutineProblem> {
  const parts = [...childrenOf(routine.place)];
  const isDamaged = parts.some(({ node }) => node.kind !== SyntaxKind.Block && node.hasProblem);
  if (isDamaged) {
    return;
  }
  if (returnsNothing(doc, routine)) {
    yield* parts.flatMap(exitsWithValue);
  }
  if (routine.place.node.kind === SyntaxKind.Function) {
    yield* attributeProblems(doc, routine.place);
  }
}

// ---- EXIT(value)

function returnsNothing(doc: CalDocument, { place, property }: RoutinePlace): boolean {
  if (place.node.kind === SyntaxKind.TriggerBody) {
    const name = property && doc.slice([...childrenOf(property)][0]);
    return name !== undefined && returnsValue(name.slice(name.lastIndexOf(':') + 1)) === false;
  }
  const isTryFunction = attributesOf(doc, place).includes('tryfunction'); // returns a Boolean all the same
  return place.node.kind === SyntaxKind.Function && !firstOfKind(place, SyntaxKind.ReturnValue) && !isTryFunction;
}

function exitsWithValue(code: Placed): RoutineProblem[] {
  const found: RoutineProblem[] = [];
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    if (place.node.kind !== SyntaxKind.ExitStatement) {
      waiting.push(...childrenOf(place));
    } else if (hasValue(place) && !place.node.hasProblem) {
      found.push(problemAt('exit-with-value', place));
    }
  }
  return found;
}

/** `EXIT`, `(`, a value, `)` */
const hasValue = (exit: Placed) => solidChildrenOf(exit).length > 3;

// ---- attributes

function* attributeProblems(doc: CalDocument, place: Placed): Generator<RoutineProblem> {
  const attributes = attributesOf(doc, place);
  const returned = firstOfKind(place, SyntaxKind.ReturnValue);
  const isPublisher = attributes.some((name) => PUBLISHERS.includes(name));
  if (isPublisher) {
    yield* publisherProblems(place);
  }
  if (!returned) {
    return;
  }
  if (isPublisher) {
    yield problemAt('publisher-with-return-value', returned);
  }
  if (attributes.includes('eventsubscriber')) {
    yield problemAt('subscriber-with-return-value', returned);
  }
  if (attributes.includes('tryfunction')) {
    yield problemAt('try-function-with-return-value', returned);
  }
}

/** Comments are allowed, and declarations without a name (DCL-005). */
function* publisherProblems(place: Placed): Generator<RoutineProblem> {
  const variables = childrenOfKind(place, SyntaxKind.VarSection).flatMap((section) =>
    childrenOfKind(section, SyntaxKind.VarDecl),
  );
  const variable = variables.find(({ node }) => node.children?.some(({ kind }) => !isEmpty(kind)));
  if (variable) {
    yield problemAt('publisher-with-variables', variable);
  }
  const block = firstOfKind(place, SyntaxKind.Block);
  const statement = block && solidChildrenOf(block).find(({ node }) => !BODY_WITHOUT_CODE.has(node.kind));
  if (statement && !block.node.hasProblem) {
    yield problemAt('publisher-with-code', statement);
  }
}

const BODY_WITHOUT_CODE = new Set<number>([SyntaxKind.Begin, SyntaxKind.End, SyntaxKind.Semicolon]);
const isEmpty = (kind: number) => isTrivia(kind) || kind === SyntaxKind.Semicolon;

export const attributesOf = (doc: CalDocument, place: Placed): string[] =>
  childrenOfKind(place, SyntaxKind.Attribute).map((attribute) => foldCase(attributeParts(doc, attribute).name));

const problemAt = (code: RoutineProblemCode, place: Placed): RoutineProblem => ({
  code,
  start: place.start,
  end: endOf(place),
});
