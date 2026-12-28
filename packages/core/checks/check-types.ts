// SEM-005 to SEM-007 on CRONUS: NAV compiled all of it, so every pair of types that we call impossible is our mistake, or no error in C/AL.
// Prints numbers; with NAMES=1 also the places.
import { ExpressionTypes, type Placed, SyntaxKind, groupOf, partsOf, typeProblems } from '../src/index.ts';
import { count, workspaceOf } from './corpus.ts';
import { bindRoutine, compiledRoutines } from './product/compiled-routines.ts';
import { readProductObjects } from './product/product-objects.ts';

const objects = readProductObjects();
const workspace = workspaceOf(objects.map(({ declaration }) => declaration));
const problems = new Map<string, number>();
let functions = 0;
const values = { known: 0, unknown: 0 };

/** Silence proves something only where the types are known. */
function countKnown(place: Placed, types: ExpressionTypes) {
  if (place.node.kind === SyntaxKind.Assignment || place.node.kind === SyntaxKind.Comparison) {
    for (const side of [partsOf(place)[0], partsOf(place)[2]]) {
      values[side && groupOf(types.of(side)) ? 'known' : 'unknown']++;
    }
  }
  for (const part of place.node.children ? partsOf(place) : []) {
    countKnown(part, types);
  }
}

for (const routine of compiledRoutines(objects)) {
  if (!routine) {
    continue;
  }
  functions++;
  const { object, listed } = routine;
  const { code, names } = bindRoutine(routine, workspace);
  const types = new ExpressionTypes(names);
  for (const place of code) {
    countKnown(place, types);
  }
  for (const { code: problem, start, end, types: pair } of code.flatMap((place) => [...typeProblems(place, types)])) {
    const kind = `${problem}: ${pair.map((type) => type.kind).join(' and ')}`;
    count(problems, kind);
    if (process.env.NAMES) {
      const written = listed.body.slice(start, end).replace(/\s+/g, ' ').slice(0, 100);
      console.log(`${object.type} ${object.id} ${listed.name}: ${kind}: ${written}`);
    }
  }
}
console.log(JSON.stringify({ functions, values, ...Object.fromEntries(problems) }));
process.exit(functions && !problems.size ? 0 : 1);
