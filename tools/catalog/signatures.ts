import { overrides } from './inputs.ts';
import { compact } from './lists.ts';
import type { Parameter, Result, WrittenSignature } from './model.ts';
import { type Page, decode, sectionText } from './pages.ts';
import { splitParameters } from './parameter-list.ts';
import { reportProblem } from './problems.ts';
import { normalizeType } from './types.ts';

/** What the text of a page says about parameters, by their names in lower case, and about the result. */
interface Described {
  types: Map<string, string | undefined>;
  byReference: Set<string>;
  returnType?: string;
}

/** `*Name*`, and on the same or the next line `Type: Integer`. */
const PARAMETER_TYPE = /^\s*\*{1,3}([^*\n]+?)\*{1,3}[ \t]*(?:\n+[ \t]*)?(?:(?:Type|Types|Value):?[ \t]*(.*))?$/gm;
/** `*Name*` with all of its text, up to the next one. */
const PARAMETER_TEXT =
  /^\s*\*{1,3}([^*\n]+?)\*{1,3}([\s\S]*?)(?=^\s*\*{1,3}[^*\n]+?\*{1,3}[ \t]*(?:Type|$)|(?![\s\S]))/gm;

/** The syntax blocks of a page, with the types that its text gives. */
export function readSignatures(page: Page): WrittenSignature[] {
  const described: Described = {
    types: parameterTypes(page),
    byReference: parametersByReference(page),
    returnType: returnType(page),
  };
  return statementsOf(syntaxOf(page)).flatMap((statement) => {
    const signature = readStatement(statement, described);
    if (!signature) {
      reportProblem(`${page.slug}: cannot read syntax "${statement}"`);
      return [];
    }
    if (!signature.returns && described.returnType) {
      signature.returns = { type: described.returnType, optional: true };
    }
    return [withOverriddenTypes(page.slug, signature)];
  });
}

function syntaxOf(page: Page): string {
  const text = sectionText(page, 'syntax') || /```[\s\S]*?```/.exec(page.body)?.[0] || '';
  const blocks = [...text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map(([, block]) => block);
  return decode(blocks.join('\n'))
    .replace(/\/\/.*$/gm, '')
    .replace(/\n\s*(?=[,)\]])/g, ' ');
}

/** A statement may go on over several lines, until its brackets are closed. */
function statementsOf(syntax: string): string[] {
  const statements: string[] = [];
  let current = '';
  for (const line of syntax.split('\n').filter((text) => text.trim())) {
    current += (current ? ' ' : '') + line.trim();
    if (openBrackets(current) <= 0 && !/:=\s*$/.test(current)) {
      statements.push(current);
      current = '';
    }
  }
  return current ? [...statements, current] : statements;
}
const openBrackets = (text: string) => text.replace(/[^([]/g, '').length - text.replace(/[^)\]]/g, '').length;

function parameterTypes(page: Page): Map<string, string | undefined> {
  const types = new Map<string, string | undefined>();
  for (const [, names, written] of sectionText(page, 'parameters').matchAll(PARAMETER_TYPE)) {
    const type = normalizeType(written);
    for (const name of names.split(/,\s*/)) {
      types.set(name.trim().toLowerCase(), type);
    }
  }
  return types;
}
function parametersByReference(page: Page): Set<string> {
  const described = [...sectionText(page, 'parameters').matchAll(PARAMETER_TEXT)];
  return new Set(
    described.filter(([, , text]) => /passed by reference/i.test(text)).map(([, name]) => name.trim().toLowerCase()),
  );
}
function returnType(page: Page): string | undefined {
  const text = sectionText(page, 'property value/return value', 'return value', 'return values', 'property value');
  return normalizeType(/^(?:.*\s)?(?:Types?|Value):[ \t]*(.+)/m.exec(text)?.[1]);
}

/** `[Ok :=] ` in front of a call; some pages write only `=`. */
const ASSIGNMENT = /^(\[?)\s*([^[\]():=]+?)\s*(\]?)\s*:?=\s*(\]?)\s*(?=\S)/;
/** `Record.NAME(…)`; the closing brackets are missing on some pages. */
const CALL = /^((?:[A-Za-z_][\w ]*(?:\[[^\]]*\])?\.)*)\s*([A-Za-z_][\w]*)\s*(?:\(([\s\S]*)\)?)?\s*\]?$/;

function readStatement(statement: string, described: Described): WrittenSignature | undefined {
  const text = statement
    .replace(/;\s*$/, '')
    .replace(/=:/, ':=')
    .replace(/\[\(([^()]*)\)\]/, '([$1])')
    .trim();
  const { returns, rest } = readResult(text, described.returnType);
  const call = CALL.exec(rest.replace(/^<([^>]*)>\./, '$1.'));
  if (!call) {
    return undefined;
  }
  const [, receiver, name, parameters] = call;
  return compact({
    receiver: receiver.replace(/\.$/, '').trim() || undefined,
    name,
    params: parameters === undefined ? [] : readParameters(parameters.replace(/\)\s*$/, ''), described),
    returns,
  });
}

/** The result in front of the call, and what stands behind it. */
function readResult(text: string, type: string | undefined): { returns?: Result; rest: string } {
  let returns: Result | undefined;
  let rest = text;
  const assignment = ASSIGNMENT.exec(rest);
  if (assignment && (/:=/.test(assignment[0]) || /\] ?=/.test(assignment[0]))) {
    returns = compact({ type, optional: assignment[1] === '[' ? true : undefined });
    rest = rest.slice(assignment[0].length).trim();
  }
  const typed = /^(?:Bool|TempFile)\s+(?=[A-Z]+\()/.exec(rest);
  if (typed) {
    returns = compact({ type });
    rest = rest.slice(typed[0].length);
  }
  return { returns, rest };
}

function readParameters(list: string, described: Described): Parameter[] {
  const parameters: Parameter[] = [];
  for (const { text, isOptional } of splitParameters(list)) {
    const written = text.replace(/\s+/g, ' ');
    const last = parameters.at(-1);
    if (/^(\.{2,3}|…)$/.test(written)) {
      if (last) {
        last.repeats = true;
      }
      continue;
    }
    const parameter = readParameter(written, isOptional, described);
    if (parameter) {
      parameters.push(parameter);
    }
  }
  return collapseNumbered(parameters);
}

function readParameter(written: string, isOptional: boolean, described: Described): Parameter | undefined {
  const name = written
    .replace(/^VAR\s+/i, '')
    .replace(/\s*(\.{2,3}|…)$/, '')
    .replace(/\s*:.*$/, '')
    .replace(/^"|"$/g, '')
    .replace(/\.value$/i, '')
    .trim();
  if (!/^[A-Za-z]/.test(name)) {
    return undefined;
  }
  const isByReference = /^VAR\s+/i.test(written) || described.byReference.has(name.toLowerCase());
  return compact({
    name,
    type: describedType(name.toLowerCase(), described.types),
    optional: isOptional || undefined,
    byRef: isByReference || undefined,
    repeats: /(\.{2,3}|…)$/.test(written) || undefined,
  });
}
/** `Value2` is described as `Value`. */
const describedType = (name: string, types: Described['types']): string | undefined =>
  types.get(name) ?? types.get(name.replace(/\d+$/, '')) ?? (name === 'textencoding' ? 'TextEncoding' : undefined);

/** `Value1, Value2, ...` and `Value1 ...` document one repeating parameter. */
function collapseNumbered(parameters: Parameter[]): Parameter[] {
  const last = parameters.at(-1);
  const stem = last?.name.replace(/\d+$/, '');
  if (!last?.repeats || stem === undefined || stem === last.name) {
    return parameters;
  }
  const first = parameters.findIndex((parameter) => parameter.name.replace(/\d+$/, '') === stem);
  const isAlone = first === parameters.length - 1;
  const repeated: Parameter = { ...parameters[first], name: isAlone ? last.name : stem, repeats: true };
  return [...parameters.slice(0, first), repeated];
}

function withOverriddenTypes(slug: string, signature: WrittenSignature): WrittenSignature {
  const types = overrides.paramTypes[slug] ?? {};
  const params = signature.params.map(({ name, type, optional, byRef, repeats }) =>
    compact({ name, type: types[name] ?? type, optional, byRef, repeats }),
  );
  const returns = types.return ? { ...signature.returns, type: types.return } : signature.returns;
  return { ...signature, params, returns };
}
