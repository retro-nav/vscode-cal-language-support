// SEM-005 to SEM-007 on CRONUS: NAV compiled all of it, so every pair of types that we call impossible is our mistake, or no error in C/AL.
// Prints numbers; with NAMES=1 also the places.
import { ExpressionTypes, typePairs, unreachableCode } from '../src/index.ts';
import { count, workspaceOf } from './corpus.ts';
import { bindRoutine, compiledRoutines } from './product/compiled-routines.ts';
import { readProductObjects } from './product/product-objects.ts';

const objects = readProductObjects();
const workspace = workspaceOf(objects.map(({ declaration }) => declaration));
const problems = new Map<string, number>();
let functions = 0;
/** Code that NAV compiled all the same, although it never runs (SEM-092). */
let unreachable = 0;
/** Silence proves something only where both types are known. */
const pairs = { known: 0, unknown: 0 };

for (const routine of compiledRoutines(objects)) {
  if (!routine) {
    continue;
  }
  functions++;
  const { object, listed } = routine;
  const { code, names } = bindRoutine(routine, workspace);
  const types = new ExpressionTypes(listed.body, names);
  for (const { start, end } of code.flatMap((place) => unreachableCode(place, types))) {
    unreachable++;
    if (process.env.NAMES) {
      const written = listed.body
        .slice(Math.max(0, start - 60), end)
        .replace(/\s+/g, ' ')
        .slice(0, 160);
      console.log(`${object.type} ${object.id} ${listed.name}: never runs: ${written}`);
    }
  }
  for (const { code: problem, start, end, types: pair, fits } of code.flatMap((place) => [
    ...typePairs(place, types),
  ])) {
    pairs[fits === undefined ? 'unknown' : 'known']++;
    if (fits !== false) {
      continue;
    }
    const kind = `${problem}: ${pair.map((type) => type.kind).join(' and ')}`;
    count(problems, kind);
    if (process.env.NAMES) {
      const written = listed.body.slice(start, end).replace(/\s+/g, ' ').slice(0, 100);
      console.log(`${object.type} ${object.id} ${listed.name}: ${kind}: ${written}`);
    }
  }
}
console.log(JSON.stringify({ functions, pairs, unreachable, ...Object.fromEntries(problems) }));
process.exit(functions && !problems.size ? 0 : 1);
