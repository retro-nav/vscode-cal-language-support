import { type ProductFunction, functionTexts, overrides, product, sources, supplement } from './inputs.ts';
import { compact, sortBy } from './lists.ts';
import type { FunctionEntry, Parameter, Signature, WrittenSignature } from './model.ts';
import { type Page, addressOf, plain, readPage } from './pages.ts';
import { reportProblem } from './problems.ts';
import { readSignatures } from './signatures.ts';

/** Objects whose functions are called on the type itself: `PAGE.RUN(21)`. */
const STATIC_OWNERS = new Set([
  'PAGE',
  'REPORT',
  'CODEUNIT',
  'XMLPORT',
  'QUERY',
  'DEBUGGER',
  'COMPANYPROPERTY',
  'TASKSCHEDULER',
  'NAVAPP',
]);

export function readFunctions(): FunctionEntry[] {
  const documented = sources.function
    .filter((slug) => !overrides.notFunctions.includes(slug))
    .flatMap(documentedFunctions);
  const known = [...documented, ...supplement.functions];
  const functions = [...known, ...undocumentedFunctions(new Set(known.map(({ name }) => name)))];
  checkParameterCounts(functions);
  describeFunctions(functions);
  return sortBy(functions, ({ form, owners, name, docs }) => [form, owners.join(), name, docs].join('\u0000'));
}

// ---- from the help

/** One topic may show a function in several forms: called alone, on a value, on a type. */
function documentedFunctions(slug: string): FunctionEntry[] {
  const page = readPage(slug);
  const title = readTitle(page);
  const name = overrides.names[slug] ?? title.name;
  const signatures = overrides.signatures[slug] ?? readSignatures(page);
  checkSyntax(slug, name, signatures);
  const isStatic = !!title.qualifier && STATIC_OWNERS.has(title.qualifier);
  const byForm = Map.groupBy(
    signatures,
    ({ receiver }) => overrides.forms[slug] ?? (isStatic ? 'static' : formOf(receiver)),
  );
  return [...byForm].map(([form, group]) => {
    const label = ownerLabel(form, title, group[0].receiver);
    const owners = overrides.ownersBySlug[slug] ?? overrides.owners[label.toLowerCase()] ?? [label];
    return compact({
      name,
      form,
      owners: form === 'static' ? owners.map((owner) => owner.toUpperCase()) : owners,
      signatures: uniqueSignatures(group),
      docs: addressOf(slug),
    });
  });
}

interface Title {
  name: string;
  owner?: string;
  qualifier?: string;
}
/** The title names the function reliably; syntax blocks contain typos. `X Function (Owner)` / `PAGE.RUN Function`. */
function readTitle({ slug, title }: Page): Title {
  const parts = /^(?:([A-Za-z]+)\.)?\s*([A-Za-z_0-9]+)(?:\s+(?:Function|Method))?\s*(?:\(([^)]+)\))?$/i.exec(title);
  if (!parts) {
    reportProblem(`${slug}: unexpected title "${title}"`);
    return { name: title };
  }
  const [, qualifier, name, owner] = parts;
  return { name: name.toUpperCase(), owner: owner?.trim(), qualifier: qualifier?.toUpperCase() };
}

function checkSyntax(slug: string, name: string, signatures: WrittenSignature[]) {
  if (signatures.length === 0) {
    reportProblem(`${slug}: no syntax`);
  }
  if (overrides.syntaxTypos.includes(slug)) {
    return;
  }
  for (const written of signatures.filter((signature) => signature.name.toUpperCase() !== name)) {
    reportProblem(`${slug}: title says ${name}, syntax says ${written.name}`);
  }
}

function formOf(receiver: string | undefined): string {
  if (receiver === undefined) {
    return 'global';
  }
  return STATIC_OWNERS.has(receiver) ? 'static' : 'method';
}

function ownerLabel(form: string, { qualifier, owner }: Title, receiver: string | undefined): string {
  if (form !== 'static') {
    return owner ?? receiver ?? 'System';
  }
  const staticReceiver = receiver && STATIC_OWNERS.has(receiver) ? receiver : undefined;
  return qualifier ?? staticReceiver ?? owner ?? 'System';
}

function uniqueSignatures(written: Signature[]): Signature[] {
  const signatures = written.map(({ params, returns }) => compact({ params, returns }));
  return [...new Map(signatures.map((signature) => [JSON.stringify(signature), signature])).values()];
}

// ---- from C/SIDE's own symbol list, which completes the help and checks its signatures by parameter count

function undocumentedFunctions(documented: Set<string>): FunctionEntry[] {
  const found = new Map<string, FunctionEntry>();
  for (const symbol of product.functions.filter(({ name }) => !documented.has(name))) {
    const target = overrides.productFunctions.find(({ ids }) => ids.includes(symbol.id));
    if (!target) {
      checkClassicOnly(symbol);
      continue;
    }
    const { form, owners } = target;
    const key = `${symbol.name} ${form} ${owners}`;
    const entry = found.get(key) ?? {
      name: symbol.name,
      form,
      owners,
      signatures: [],
      evidence: 'C/SIDE symbol list (fin.stx); not in the help',
      undocumented: true,
    };
    entry.signatures.push(symbolSignature(symbol));
    found.set(key, entry);
  }
  return [...found.values()];
}

function checkClassicOnly({ id, name }: ProductFunction) {
  if (!overrides.classicOnly.some(([from, to]) => id >= from && id <= to)) {
    reportProblem(`C/SIDE symbol ${id} ${name} has no owner`);
  }
}

function symbolSignature({ params, returns, returnsOptional }: ProductFunction): Signature {
  if (!returns) {
    return compact({ params });
  }
  const type = returns.startsWith('Is') ? 'Boolean' : overrides.productReturnTypes[returns];
  return compact({ params, returns: compact({ type, optional: returnsOptional }) });
}

function checkParameterCounts(functions: FunctionEntry[]) {
  const symbols = Map.groupBy(product.functions, ({ name }) => name);
  for (const { name, owners, signatures } of functions) {
    const allowed = new Set((symbols.get(name) ?? []).map(({ params }) => parameterCounts(params)));
    const exceptions = overrides.shapeExceptions[name] ?? [];
    for (const counts of signatures.map(({ params }) => parameterCounts(params))) {
      if (!allowed.has(counts) && !exceptions.includes(counts)) {
        reportProblem(`${name} (${owners}): takes ${counts} arguments, C/SIDE says ${[...allowed].join(' or ')}`);
      }
    }
  }
}
/** `1..3`, or `1..*` when the last one repeats. */
function parameterCounts(params: Parameter[]): string {
  const required = params.filter(({ optional, repeats }) => !optional && !repeats).length;
  return `${required}..${params.some(({ repeats }) => repeats) ? '*' : params.length}`;
}

// ---- in our own words

function describeFunctions(functions: FunctionEntry[]) {
  const unused = new Set(Object.keys(functionTexts));
  for (const entry of functions) {
    const { name, owners } = entry;
    const key = [...owners.map((owner) => `${owner}.${name}`), name].find((candidate) => candidate in functionTexts);
    if (key) {
      entry.description = functionTexts[key];
      unused.delete(key);
    } else if (owners[0] === 'Variant' && name.startsWith('IS')) {
      entry.description = 'Does the variant hold a value of this type?';
    }
    if (stopsWhenUnused(entry)) {
      entry.stops = true;
    }
  }
  for (const key of unused) {
    reportProblem(`descriptions.json: no function ${key}`);
  }
}

/** Does the code stop when the result is not used (EXP-023)? */
function stopsWhenUnused({ name, owners, docs }: FunctionEntry): boolean {
  const key = `${owners[0]}.${name}`;
  if (overrides.neverStops.includes(key)) {
    return false;
  }
  return overrides.stops.includes(key) || (!!docs && helpSaysItStops(docs));
}
/** The help says it in a sentence of its own. */
function helpSaysItStops(docs: string): boolean {
  const sentences = plain(readPage(docs.slice(addressOf('').length)).body).split(/(?<=\.)\s+/);
  return sentences.some(
    (sentence) =>
      /\b(?:omit|do not (?:use|include)|omitted)\b[^.]*\breturn value\b/i.test(sentence) &&
      /run-?time error|terminate|will end|error occurs/i.test(sentence),
  );
}
