// Chapter 10, "How often Microsoft does it": what the warnings and hints find in CRONUS. All of it has worked for years, so a check that
// fires often is a matter of style (SEM-101). Prints numbers; with NAMES=1 also the places.
import { complexity } from '../src/features/rules/checks/complexity.ts';
import { textsTooLong } from '../src/features/rules/checks/text-lengths.ts';
import { styleHints } from '../src/features/rules/checks/style-hints.ts';
import { VariableUses, hintsOfName } from '../src/features/rules/checks/variable-hints.ts';
import { transactionProblems, writesWhenTrying } from '../src/features/rules/checks/write-transactions.ts';
import { ExpressionTypes, callProblems, fitsOptions, isOnlyNote, recordHints } from '../src/index.ts';
import { count, workspaceOf } from './corpus.ts';
import { compiledName, triedFunctionsOf } from './product/compiled-code.ts';
import { type CompiledRoutine, bindRoutine, compiledRoutines } from './product/compiled-routines.ts';
import { tableCaptions } from './product/option-captions.ts';
import { readProductObjects } from './product/product-objects.ts';

/** Of SEM-110: how many functions have more points than this. */
const LIMITS = [10, 15, 20, 25, 30, 50];

const objects = readProductObjects();
const workspace = workspaceOf(objects.map(({ declaration }) => declaration));
const found = new Map<string, number>();
const triedFunctions = new Map<CompiledRoutine['object'], Set<string>>();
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
  'SETRECORD',
  'TRANSFERFIELDS',
  'RUNMODAL',
  'STRMENU',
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
  const code = { place: whole, names, locals: routine.locals };
  const place = `${object.type} ${object.id} ${listed.name}`;
  const uses = new VariableUses(code, types);
  for (const variable of routine.locals.values()) {
    count(judged, 'local variables');
    for (const { code: hint, details = [] } of [...hintsOfName(variable), ...uses.hintsOf(variable)]) {
      count(found, hint);
      show(place, hint, details.join(': '));
    }
  }
  for (const { code: problem, start, end } of [
    ...callProblems(whole, types, known),
    ...textsTooLong(whole, types, known),
    ...transactionProblems(whole, types, known),
    ...(isTried(routine) ? writesWhenTrying(whole, types, known) : []),
    ...recordHints(code, types),
    ...styleHints(whole, types),
  ]) {
    count(found, problem);
    show(place, problem, listed.body.slice(start, end));
  }
}

function isTried({ object, listed }: CompiledRoutine): boolean {
  const tried = triedFunctions.get(object) ?? triedFunctionsOf(object);
  triedFunctions.set(object, tried);
  const isOne = tried.has(compiledName(listed.name));
  if (isOne) {
    count(judged, 'try functions');
  }
  return isOne;
}

function show(place: string, problem: string, written: string) {
  if (process.env.NAMES) {
    console.log(`${place}: ${problem}: ${written.replace(/\s+/g, ' ').slice(0, 100)}`);
  }
}
