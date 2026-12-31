import {
  type Binding,
  type FunctionDeclaration,
  type ObjectDeclaration,
  foldCase,
  functionRange,
  UNKNOWN,
  identity,
  isShared,
  objectTypeOf,
} from '@cal/core';
import {
  type CallHierarchyIncomingCall,
  type CallHierarchyItem,
  type CallHierarchyOutgoingCall,
  type CancellationToken,
  type Range,
  SymbolKind,
} from 'vscode-languageserver/node';
import type { Workbench } from '../session/workbench.ts';
import { fileOf, type FoundFunction } from '@cal/workspace';
import { functionLocation, titleOf } from './find.ts';
import { locationOf } from './location.ts';
import { sourceAround } from './source-of.ts';
import { type WorkspaceUse, findInWorkspace } from './workspace-search.ts';

/** What finds a function again when the editor asks about an item. */
interface FunctionKey {
  type: string;
  id: number;
  name: string;
}
interface CalledFunction {
  object: ObjectDeclaration;
  function: FunctionDeclaration;
}

/** Who calls whom, through events too: raising an event calls its subscribers (F-NAV-8, DCL-046). */
export class CallHierarchy {
  private readonly workbench: Workbench;

  constructor(workbench: Workbench) {
    this.workbench = workbench;
  }

  /** The function that a name in this document means; two files may have the same one (OBJ-080). */
  itemsFor({ meaning }: Binding, uri: string): CallHierarchyItem[] {
    return meaning.is === 'function' ? this.meantIn(fileOf(uri), meaning).map(functionItem) : [];
  }

  async callersOf(item: CallHierarchyItem, token: CancellationToken): Promise<CallHierarchyIncomingCall[]> {
    const called = this.functionOf(item);
    if (!called) {
      return [];
    }
    const publishers = this.publishersFor(called).map((publisher) => ({
      from: functionItem(publisher),
      fromRanges: [functionLocation(publisher).range],
    }));
    const { object, function: routine, file } = called;
    const meaning = { is: 'function', object, function: routine } as const;
    const uses = await findInWorkspace(this.workbench, this.workbench.documents.get(item.uri), {
      search: {
        identity: `${identity({ meaning, type: { kind: '' } })}`,
        words: [foldCase(routine.name)],
        rows: true,
        only: isPrivate(called) ? new Set([file]) : undefined,
      },
      title: 'Looking for callers',
      token,
    });
    const calls = uses.filter(({ declares, isInAttribute }) => !declares && !isInAttribute);
    return [...publishers, ...this.groupByCaller(calls)];
  }

  async calledBy(item: CallHierarchyItem): Promise<CallHierarchyOutgoingCall[]> {
    const caller = this.functionOf(item);
    if (!caller) {
      return [];
    }
    const { object, function: routine } = caller;
    if (routine.publishes) {
      const fromRanges = [functionLocation(caller).range];
      return this.workbench.index
        .subscribers(object.type, object.id, object.name, routine.name)
        .map((subscriber) => ({ to: functionItem(subscriber), fromRanges }));
    }
    const calls = await this.callsIn(caller);
    return [...calls.values()].flatMap(({ called, ranges }) =>
      this.meantIn(caller.file, called).map((found) => ({ to: functionItem(found), fromRanges: ranges })),
    );
  }

  private async callsIn(caller: FoundFunction): Promise<Map<string, { called: CalledFunction; ranges: Range[] }>> {
    const { start } = functionLocation(caller).range;
    const source = await sourceAround(this.workbench, caller.file, start.line);
    const range = source && functionRange(source.doc, source.offset(start));
    const calls = new Map<string, { called: CalledFunction; ranges: Range[] }>();
    if (!range) {
      return calls;
    }
    for (const binding of source.meanings.between(range.start, range.end)) {
      const { meaning, declares } = binding;
      if (declares || meaning.is !== 'function') {
        continue;
      }
      const key = `${identity(binding)}`;
      const call = calls.get(key) ?? { called: meaning, ranges: [] };
      call.ranges.push(source.range(binding.start, binding.end));
      calls.set(key, call);
    }
    return calls;
  }

  /** Code outside of functions stands in triggers, properties and event handlers: then the object is the caller. */
  private groupByCaller(calls: WorkspaceUse[]): CallHierarchyIncomingCall[] {
    const { index } = this.workbench;
    const callers = new Map<string, CallHierarchyIncomingCall>();
    for (const { file, location, isInEventHandler } of calls) {
      const { object, function: above } = index.around(file, location.range.start.line);
      const routine = isInEventHandler ? undefined : above;
      if (!object) {
        continue;
      }
      const from = routine ? functionItem({ file, object, function: routine }) : objectItem(file, object);
      const key = `${from.uri} ${object.type} ${object.id} ${routine?.at}`;
      const known = callers.get(key);
      if (known) {
        known.fromRanges.push(location.range);
      } else {
        callers.set(key, { from, fromRanges: [location.range] });
      }
    }
    return [...callers.values()];
  }

  private publishersFor({ function: { subscribes } }: FoundFunction): FoundFunction[] {
    const type = subscribes && objectTypeOf(subscribes.type);
    if (!type) {
      return [];
    }
    const { index } = this.workbench;
    const { object, event } = subscribes;
    const id = /^\d+$/.test(object) ? Number(object) : index.named(type, object)?.id;
    return id === undefined ? [] : this.functions({ type, id, name: event });
  }

  /** A local function can only be that of the same file, whoever else has the object. */
  private meantIn(file: string, called: CalledFunction): FoundFunction[] {
    const { type, id } = called.object;
    const found = this.functions({ type, id, name: called.function.name });
    return isPrivate(called) ? found.filter((candidate) => candidate.file === file) : found;
  }

  private functions({ type, id, name }: FunctionKey): FoundFunction[] {
    return this.workbench.index.objects(type, id).flatMap(({ file, object }) => {
      const routine = object.functions.find((candidate) => foldCase(candidate.name) === foldCase(name));
      return routine ? [{ file, object, function: routine }] : [];
    });
  }

  /** Looked up again, because the text may have changed since. */
  private functionOf({ data, uri }: CallHierarchyItem): FoundFunction | undefined {
    const found = data ? this.functions(data as FunctionKey) : [];
    return found.find(({ file }) => file === fileOf(uri)) ?? found[0];
  }
}

/** Subscribers of other objects may name a local publisher. */
const isPrivate = ({ object, function: routine }: CalledFunction) =>
  !isShared({ meaning: { is: 'function', object, function: routine }, type: UNKNOWN });

function functionItem(found: FoundFunction): CallHierarchyItem {
  const { object, function: routine } = found;
  const { uri, range } = functionLocation(found);
  const data: FunctionKey = { type: object.type, id: object.id, name: routine.name };
  return {
    name: routine.name,
    kind: kindOf(routine),
    detail: titleOf(object),
    uri,
    range,
    selectionRange: range,
    data,
  };
}

const kindOf = ({ publishes }: FunctionDeclaration) => (publishes ? SymbolKind.Event : SymbolKind.Function);

function objectItem(file: string, object: ObjectDeclaration): CallHierarchyItem {
  const { uri, range } = locationOf({ file }, object);
  return { name: titleOf(object), kind: SymbolKind.Class, detail: 'triggers', uri, range, selectionRange: range };
}
