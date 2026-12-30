// Chapter 10, "How often Microsoft does it": what the warnings and hints find in CRONUS. All of it has worked for years, so a check that
// fires often is a matter of style (SEM-101). Prints numbers; with NAMES=1 also the places.
import { complexity } from '../src/features/rules/checks/complexity.ts';
import { ExpressionTypes, callProblems, fitsOptions, isOnlyNote, recordHints } from '../src/index.ts';
import { count, workspaceOf } from './corpus.ts';
import { compiledName } from './product/compiled-code.ts';
import { type CompiledRoutine, bindRoutine, compiledRoutines } from './product/compiled-routines.ts';
import { tableCaptions } from './product/option-captions.ts';
import { readProductObjects } from './product/product-objects.ts';

/** Of SEM-110: how many functions have more points than this. */
const LIMITS = [10, 15, 20, 25, 30, 50];

const objects = readProductObjects();
const workspace = workspaceOf(objects.map(({ declaration }) => declaration));
const found = new Map<string, number>();
let functions = 0;
/** Calls of the functions that the checks look at, where it is certain what they are. */
const judged = new Map<string, number>();
const CHECKED = new Set([
  'CALCFIELDS',
  'SETAUTOCALCFIELDS',
  'GET',
  'SETRANGE',
  'CALCDATE',
  'LOCKTABLE',
  'COMMIT',
  'COUNT',
  'FINDSET',
  'FINDFIRST',
  'MESSAGE',
  'ERROR',
  'CONFIRM',
  'STRSUBSTNO',
]);

for (const routine of compiledRoutines(objects)) {
  if (routine) {
    functions++;
    checkRoutine(routine);
  }
}
for (const { place, options, caption } of tableCaptions()) {
  if (!isOnlyNote(caption)) {
    count(judged, 'OptionCaptionML');
    if (!fitsOptions(options, caption)) {
      count(found, 'option-captions-differ');
      show(place, 'option-captions-differ', caption);
    }
  }
}
console.log(JSON.stringify({ functions, judged: Object.fromEntries(judged), ...Object.fromEntries(found) }));
process.exit(functions ? 0 : 1);

function checkRoutine(routine: CompiledRoutine) {
  const { object, listed } = routine;
  const { whole, names } = bindRoutine(routine, workspace);
  const types = new ExpressionTypes(listed.body, names);
  for (const { meaning, unsure, mayDiffer } of names) {
    if (meaning.is === 'platform function' && !unsure && !mayDiffer && CHECKED.has(meaning.function.name)) {
      count(judged, meaning.function.name);
    }
  }
  const points = complexity(whole, types);
  for (const limit of LIMITS.filter((most) => points > most)) {
    count(found, `complex-function over ${limit}`);
  }
  const known = {
    table: (id: number) => workspace.object('Table', id),
    textsOf: ({ name }: { name: string }) => routine.constants.get(compiledName(name)) ?? [],
  };
  for (const { code: problem, start, end } of [
    ...callProblems(whole, types, known),
    ...recordHints({ place: whole, names, locals: routine.locals }, types),
  ]) {
    count(found, problem);
    show(`${object.type} ${object.id} ${listed.name}`, problem, listed.body.slice(start, end));
  }
}

function show(place: string, problem: string, written: string) {
  if (process.env.NAMES) {
    console.log(`${place}: ${problem}: ${written.replace(/\s+/g, ' ').slice(0, 100)}`);
  }
}
