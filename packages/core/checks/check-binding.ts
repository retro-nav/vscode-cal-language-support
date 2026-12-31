// B12: every field that a function of CRONUS uses must be the one NAV's compiler used. The compiled C# names the table of each record
// variable and the number of each field; the names come from the listing. Prints numbers and names of objects only.
import { isFunction, unproven } from '../src/meaning/binding/call-forms.ts';
import type { ObjectDeclaration } from '../src/declarations/declarations.ts';
import { problemInCode } from '../src/index.ts';
import { foldCase } from '../src/text/fold-case.ts';
import { count, workspaceOf } from './corpus.ts';
import { fieldUses, fieldsWithoutTable } from './product/compiled-code.ts';
import { type CompiledRoutine, bindRoutine, compiledRoutines } from './product/compiled-routines.ts';
import { readProductObjects } from './product/product-objects.ts';
import type { Binding } from '../src/meaning/binding/binding.ts';

/** Fields as `table.field`. One before `::` is often only a name for the compiler, and then nothing here proves it. */
interface BoundFields {
  used: Set<string>;
  beforeColons: Set<string>;
}

const objects = readProductObjects();
const workspace = workspaceOf(objects.map(({ declaration }) => declaration));
const totals = {
  functions: 0,
  fields: 0,
  wrong: 0,
  absent: 0,
  skipped: 0,
  unattributed: 0,
  prefixed: 0,
  unproven: 0,
  unsure: 0,
  calls: 0,
  wrongCalls: 0,
  clashes: 0,
  wrongFunctions: 0,
};
const notFound = new Map<string, number>();
const differences: string[] = [];

for (const routine of compiledRoutines(objects)) {
  if (routine) {
    checkRoutine(routine);
  } else {
    totals.skipped++;
  }
}
totals.wrong = differences.length;
for (const difference of differences.slice(0, Number(process.env.SHOW ?? 0))) {
  console.log(difference);
}
console.log(JSON.stringify({ ...totals, ...Object.fromEntries(notFound) }));
process.exit(
  totals.functions && !totals.wrong && !totals.absent && !totals.wrongCalls && !totals.wrongFunctions ? 0 : 1,
);

function checkRoutine(routine: CompiledRoutine) {
  const { object, listed, compiled } = routine;
  const expected = compiledFields(routine);
  const { used, beforeColons } = boundFields(routine);
  totals.functions++;
  totals.fields += expected.size;
  totals.prefixed += beforeColons.size;
  totals.unproven += [...beforeColons].filter((field) => !expected.has(field)).length;
  const withoutTable = fieldsWithoutTable(compiled);
  const missing = [...expected].filter((field) => !used.has(field) && !beforeColons.has(field));
  const extra = [...used].filter((field) => !expected.has(field) && !withoutTable.has(field.split('.')[1]));
  if (missing.length || extra.length) {
    differences.push(
      `${object.type} ${object.id} ${listed.name}: not found ${missing.join(' ') || '-'}; not used ${extra.join(' ') || '-'}`,
    );
  }
}

/** What the compiler used: the table of the variable, and the number of the field. */
function compiledFields({ compiled, locals, globals }: CompiledRoutine): Set<string> {
  const found = new Set<string>();
  for (const { record, fields } of fieldUses(compiled)) {
    const variable = locals.get(record) ?? globals.get(record);
    if (!variable) {
      totals.unattributed++;
    } else if (variable.type.kind === 'Record' && variable.type.id) {
      for (const field of fields) {
        found.add(`${variable.type.id}.${field}`);
      }
    }
  }
  return found;
}

function boundFields(routine: CompiledRoutine): BoundFields {
  const { body } = routine.listed;
  const fields: BoundFields = { used: new Set(), beforeColons: new Set() };
  for (const binding of bindRoutine(routine, workspace).names) {
    countArgumentProblem(routine, binding);
    checkClash(routine, binding);
    if (binding.meaning.is === 'field') {
      const { table, field } = binding.meaning;
      const standsBeforeColons = /^\s*::/.test(body.slice(binding.end, binding.end + 40));
      (standsBeforeColons ? fields.beforeColons : fields.used).add(`${table.id}.${field.id}`);
    } else {
      countNotFound(routine, binding);
    }
  }
  return fields;
}

/** SEM-008: NAV's compiler accepted every one of these calls. */
function countArgumentProblem({ object, listed }: CompiledRoutine, binding: Binding) {
  const { meaning, start, end } = binding;
  const isCall = meaning.is === 'function' || meaning.is === 'platform function';
  totals.calls += isCall ? 1 : 0;
  const problem = isCall ? problemInCode(binding) : undefined;
  if (problem) {
    totals.wrongCalls++;
    count(notFound, problem);
    if (process.env.NAMES) {
      const given = binding.arguments ?? 'no';
      console.log(`${object.type} ${object.id} ${listed.name}: ${problem} ${listed.body.slice(start, end)} (${given})`);
    }
  }
}

/** RES-002: where the user and the platform have a function of one name, it must be the one that the compiler took. */
function checkClash({ object, listed, compiled }: CompiledRoutine, binding: Binding) {
  const { meaning, start, end } = binding;
  if (!isFunction(meaning) || unproven(binding) || !isClash(object, binding)) {
    return;
  }
  const name = listed.body.slice(start, end);
  const ofPlatform = new RegExp(String.raw`\bAL${name}\b|\bCurrPage\.(?:Page)?${name}\b`, 'i');
  totals.clashes++;
  if (ofPlatform.test(compiled) !== (meaning.is === 'platform function')) {
    totals.wrongFunctions++;
    if (process.env.NAMES) {
      console.log(`${object.type} ${object.id} ${listed.name}: ${name} is not that of the ${meaning.is}`);
    }
  }
}

function isClash(object: ObjectDeclaration, { meaning, hides, reason }: Binding): boolean {
  if (meaning.is === 'function') {
    return hides?.meaning.is === 'platform function';
  }
  if (meaning.is !== 'platform function') {
    return false;
  }
  const isOnThisObject = reason !== 'member' || (object.type === 'Page' && meaning.owner === 'Page');
  const table = meaning.table === undefined ? undefined : workspace.object('Table', meaning.table);
  const rivals = [...(isOnThisObject ? object.functions : []), ...(table?.functions ?? [])];
  return rivals.some(({ name }) => foldCase(name) === foldCase(meaning.function.name));
}

function countNotFound({ object, listed }: CompiledRoutine, { meaning, start, end }: Binding) {
  if (meaning.is === 'unknown') {
    totals.unsure++;
    count(notFound, `unknown: ${meaning.why}`);
  } else if (meaning.is === 'no member') {
    totals.absent++;
    count(notFound, `no member: ${meaning.of}`);
    if (process.env.NAMES) {
      console.log(`${object.type} ${object.id} ${listed.name}: no ${listed.body.slice(start, end)}`);
    }
  }
}
