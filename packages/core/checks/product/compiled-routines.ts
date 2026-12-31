// The functions of CRONUS, each with its listing and with the C# that NAV's compiler made of it.
import { Binder } from '../../src/meaning/binding/binder.ts';
import type { ObjectDeclaration } from '../../src/declarations/declarations.ts';
import { type LanguageText, type Placed, childrenOf, unquoted } from '../../src/index.ts';
import { foldCase } from '../../src/text/fold-case.ts';
import type { Type } from '../../src/platform/types.ts';
import {
  type CompiledObject,
  type CompiledVariables,
  compiledName,
  constantsIn,
  readCompiledObject,
  variablesIn,
} from './compiled-code.ts';
import { readListing } from './listing.ts';
import type { ListedRoutine, ProductObject } from './product-objects.ts';
import type { Binding, Scope, Workspace } from '../../src/meaning/binding/binding.ts';

/** One function or trigger, in the listing and in C#. */
export interface CompiledRoutine {
  object: ObjectDeclaration;
  listed: ListedRoutine;
  compiled: string;
  locals: CompiledVariables;
  globals: CompiledVariables;
  constants: Map<string, LanguageText[]>;
}

/** Undefined stands for a function that cannot be compared. */
export function* compiledRoutines(objects: ProductObject[]): Generator<CompiledRoutine | undefined> {
  for (const { declaration, routines } of objects) {
    const compiled = routines && readCompiledObject(declaration);
    if (compiled) {
      yield* routinesOf(declaration, routines, compiled);
    }
  }
}

interface BoundRoutine {
  whole: Placed;
  /** The statements of `whole`. */
  code: Placed[];
  names: Binding[];
}

/** The statements of a function, and the meaning of the names in them. */
export function bindRoutine(routine: CompiledRoutine, workspace: Workspace): BoundRoutine {
  const { object, listed, locals, globals } = routine;
  const scope: Scope = { object, locals, globals, implicit: implicitRecord(routine) };
  const binder = new Binder(workspace, listed.body, scope);
  const whole = { node: readListing(listed.body), start: 0 };
  const code = [...childrenOf(whole)].filter(({ node }) => node.children);
  for (const statement of code) {
    binder.code(statement);
  }
  return { whole, code, names: binder.found };
}

function* routinesOf(
  object: ObjectDeclaration,
  routines: ListedRoutine[],
  compiled: CompiledObject,
): Generator<CompiledRoutine | undefined> {
  if (object.type === 'Codeunit') {
    object.table = compiled.table;
  }
  const globals = variablesIn(compiled.globals, 'global');
  addSystemVariables(object, globals);
  const constantsOfObject = constantsIn(compiled.globals);
  const sameName = Map.groupBy(routines, ({ name }) => compiledName(name));
  for (const listed of routines) {
    const name = compiledName(listed.name);
    const scopes = compiled.scopes.get(name) ?? [];
    // Which of two scopes belongs to which of two functions cannot be told.
    if (!listed.body.trim() || scopes.length !== 1 || sameName.get(name)?.length !== 1) {
      yield undefined;
      continue;
    }
    const locals = variablesIn(scopes[0], 'local');
    markReferences(listed.head, locals);
    const record = recordOf(object);
    if (record && object.type === 'Codeunit' && listed.name === 'OnRun') {
      addSystemVariable(locals, 'rec', { name: 'Rec', type: record });
      addSystemVariable(locals, 'qrec', { name: 'Rec', type: record }); // `\u03b5rec` in C#
    }
    const constants = new Map([...constantsOfObject, ...constantsIn(scopes[0])]);
    yield { object, listed, compiled: scopes[0], locals, globals, constants };
  }
}

/** Only the listing says it for records. */
function markReferences(head: string, locals: CompiledVariables) {
  for (const [, name] of head.matchAll(/\bVAR ("[^"]*"|\w+) :/g)) {
    const variable = locals.get(unquoted(name));
    if (variable) {
      variable.byReference = true;
      variable.scope = 'parameter';
    }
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

function implicitRecord({ object, listed, globals }: CompiledRoutine): Type | undefined {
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
