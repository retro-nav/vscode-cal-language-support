// B12: every field that a function of CRONUS uses must be the one NAV's compiler used. The compiled C# names the table of each record
// variable and the number of each field; the names come from the listing. Prints numbers and names of objects only.
import {
  type CompiledObject,
  type CompiledVariables,
  compiledName,
  fieldUses,
  fieldsWithoutTable,
  readCompiledObject,
  variablesIn,
} from './product/compiled-code.ts';
import { count, workspaceOf } from './corpus.ts';
import { readListing } from './product/listing.ts';
import { type ListedRoutine, readProductObjects } from './product/product-objects.ts';
import { Binder, type Binding, type Scope, isFunction, unproven } from '../src/meaning/binding/binder.ts';
import type { ObjectDeclaration } from '../src/declarations/declarations.ts';
import { childrenOf, problemInCode } from '../src/index.ts';
import { foldCase } from '../src/platform/platform.ts';
import type { Type } from '../src/platform/types.ts';

/** One function or trigger, in the listing and in C#. */
interface CheckedRoutine {
  object: ObjectDeclaration;
  listed: ListedRoutine;
  compiled: string;
  locals: CompiledVariables;
  globals: CompiledVariables;
}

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

for (const { declaration, routines } of objects) {
  const compiled = routines && readCompiledObject(declaration);
  if (compiled) {
    checkObject(declaration, routines, compiled);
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

function checkObject(object: ObjectDeclaration, routines: ListedRoutine[], compiled: CompiledObject) {
  if (object.type === 'Codeunit') {
    object.table = compiled.table;
  }
  const globals = variablesIn(compiled.globals, 'global');
  addSystemVariables(object, globals);
  const sameName = Map.groupBy(routines, ({ name }) => compiledName(name));
  for (const listed of routines) {
    const name = compiledName(listed.name);
    const scopes = compiled.scopes.get(name) ?? [];
    // Which of two scopes belongs to which of two functions cannot be told.
    if (!listed.body.trim() || scopes.length !== 1 || sameName.get(name)?.length !== 1) {
      totals.skipped++;
      continue;
    }
    const locals = variablesIn(scopes[0], 'local');
    const record = recordOf(object);
    if (record && object.type === 'Codeunit' && listed.name === 'OnRun') {
      addSystemVariable(locals, 'rec', { name: 'Rec', type: record });
      addSystemVariable(locals, 'qrec', { name: 'Rec', type: record }); // `\u03b5rec` in C#
    }
    checkRoutine({ object, listed, compiled: scopes[0], locals, globals });
  }
}

function recordOf({ table }: ObjectDeclaration): Type | undefined {
  return table ? { kind: 'Record', id: table } : undefined;
}

function addSystemVariable(variables: CompiledVariables, key: string, { name, type }: { name: string; type: Type }) {
  variables.set(key, { name, type, at: 0, scope: 'system' });
}

function addSystemVariables(object: ObjectDeclaration, globals: CompiledVariables) {
  const add = (name: string, type: Type) => addSystemVariable(globals, foldCase(name), { name, type });
  const record = recordOf(object);
  if (record && object.type !== 'Codeunit') {
    add('Rec', record);
    add('xRec', record);
  }
  switch (object.type) {
    case 'Table':
      add('CurrFieldNo', { kind: 'Integer' });
      break;
    case 'Page':
      add('CurrPage', { kind: 'CurrPage' });
      break;
    case 'Report':
      add('CurrReport', { kind: 'Report' });
      add('RequestOptionsPage', { kind: 'CurrPage' });
      break;
    case 'XMLport':
      add('currXMLport', { kind: 'XMLport' });
      break;
  }
}

function checkRoutine(routine: CheckedRoutine) {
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
function compiledFields({ compiled, locals, globals }: CheckedRoutine): Set<string> {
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

function boundFields(routine: CheckedRoutine): BoundFields {
  const { object, listed, locals, globals } = routine;
  const { body } = listed;
  const scope: Scope = { object, locals, globals, implicit: implicitRecord(routine) };
  const binder = new Binder(workspace, body, scope);
  for (const statement of childrenOf({ node: readListing(body), start: 0 })) {
    if (statement.node.children) {
      binder.code(statement);
    }
  }
  const fields: BoundFields = { used: new Set(), beforeColons: new Set() };
  for (const binding of binder.found) {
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

function implicitRecord({ object, listed, globals }: CheckedRoutine): Type | undefined {
  const { type, id } = object;
  if (type === 'Query') {
    return { kind: 'Query', id };
  }
  if (type === 'Codeunit' && listed.name !== 'OnRun') {
    return undefined;
  }
  // `Customer - OnAfterGetRecord`: the trigger of a data item.
  const dataItem = type === 'Report' ? /^(.*) - /s.exec(listed.name)?.[1] : undefined;
  return (dataItem === undefined ? undefined : globals.get(dataItem)?.type) ?? recordOf(object);
}

/** SEM-008: NAV's compiler accepted every one of these calls. */
function countArgumentProblem({ object, listed }: CheckedRoutine, binding: Binding) {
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
function checkClash({ object, listed, compiled }: CheckedRoutine, binding: Binding) {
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

function countNotFound({ object, listed }: CheckedRoutine, { meaning, start, end }: Binding) {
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
