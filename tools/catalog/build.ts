// Derives the machine-readable C/AL catalogs from the cached Microsoft reference pages.
// Only facts are kept (names, syntax, types, applicability, option values); prose stays behind the `docs` link.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/';
const CACHE = '.cache/nav2018-docs';
const OUT = 'catalog';

const sources: Record<string, string[]> = JSON.parse(readFileSync('tools/catalog/sources.json', 'utf8')).nav2018;
const overrides = JSON.parse(readFileSync('tools/catalog/overrides.json', 'utf8'));
const descriptions: Record<string, string> = JSON.parse(readFileSync('tools/catalog/descriptions.json', 'utf8')).items;
const propertyTexts: Record<string, string> = JSON.parse(
  readFileSync('tools/catalog/property-descriptions.json', 'utf8'),
).items;
const exported = JSON.parse(readFileSync('tools/catalog/exported.json', 'utf8'));
const supplement = JSON.parse(readFileSync('tools/catalog/supplement.json', 'utf8'));
const product = JSON.parse(readFileSync('tools/catalog/product.json', 'utf8'));
const problems: string[] = [];

interface Page {
  slug: string;
  title: string;
  body: string;
  sections: Map<string, string>;
}
interface Param {
  name: string;
  type?: string;
  optional?: true;
  byRef?: true;
  repeats?: true;
}
interface Signature {
  receiver?: string;
  name: string;
  params: Param[];
  returns?: { type?: string; optional?: true };
}

function page(slug: string): Page {
  const file = join(CACHE, `${slug}.md`);
  if (!existsSync(file)) {
    throw new Error(`missing ${file}: run catalog-fetch first`);
  }
  const body = readFileSync(file, 'utf8')
    .replace(/\r/g, '')
    .replace(/^---\n[\s\S]*?\n---\n/, '');
  const title = decode(/^# (.*)$/m.exec(body)?.[1] ?? '')
    .replace(/ - Dynamics NAV$/, '')
    .trim();
  const sections = new Map<string, string>();
  let name = '';
  for (const line of body.split('\n')) {
    const heading = /^#{2,4} (.*?)\s*$/.exec(line);
    if (heading) {
      name = heading[1].toLowerCase();
      if (!sections.has(name)) {
        sections.set(name, '');
      }
    } else if (name) {
      sections.set(name, sections.get(name) + line + '\n');
    }
  }
  return { slug, title, body, sections };
}

function decode(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\\([_*\\[\]|])/g, '$1')
    .replace(/\u00a0/g, ' ');
}
function plain(text: string): string {
  return decode(
    text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\*\*|\^/g, '')
      .replace(/(^|\W)\*(\S[^*]*)\*/g, '$1$2'),
  )
    .replace(/\s+/g, ' ')
    .trim();
}
function section(p: Page, ...names: string[]): string {
  for (const n of names) {
    const s = p.sections.get(n);
    if (s !== undefined) {
      return s;
    }
  }
  return '';
}
function table(text: string): string[][] {
  return text
    .split('\n')
    .filter((l) => /^\s*\|.*\|\s*$/.test(l))
    .map((l) =>
      l
        .trim()
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map(plain),
    )
    .filter((r) => !r.every((c) => /^-*$/.test(c)));
}
function bullets(text: string): string[] {
  return text
    .split('\n')
    .filter((l) => /^\s*[-*] /.test(l))
    .map((l) => plain(l.replace(/^\s*[-*] /, '')).replace(/\.$/, ''))
    .filter(Boolean);
}
const sortBy = <T>(items: T[], key: (item: T) => string) =>
  items.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
const compact = <T extends object>(o: T): T =>
  Object.fromEntries(
    Object.entries(o).filter(([k, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0 && k !== 'params')),
  ) as T;

// --- functions -------------------------------------------------------------------------------------------------

const TYPE_WORDS: Record<string, string> = overrides.typeWords;
const unknownTypes = new Set<string>();

/** Free-text types ("Text constant or code") become unions of C/AL type names ("Text | Code"). */
function normalizeType(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const text = plain(raw)
    .replace(/^(types?:\s*)+/i, '')
    .replace(/[.:;]+$/, '')
    .trim();
  if (!text) {
    return undefined;
  }
  const whole = TYPE_WORDS[text.toLowerCase()];
  if (whole) {
    return whole;
  }
  const parts = text
    .split(/\s*,\s*(?:or |and )?|\s+or\s+/i)
    .filter(Boolean)
    .map((t) => TYPE_WORDS[t.toLowerCase().replace(/^(an?|the) /, '')]);
  if (parts.some((t) => t === undefined)) {
    unknownTypes.add(text);
    return undefined;
  }
  return [...new Set(parts)].join(' | ');
}

function parameterTypes(p: Page): Map<string, string | undefined> {
  const types = new Map<string, string | undefined>();
  const text = section(p, 'parameters');
  for (const m of text.matchAll(
    /^\s*\*{1,3}([^*\n]+?)\*{1,3}[ \t]*(?:\n+[ \t]*)?(?:(?:Type|Types|Value):?[ \t]*(.*))?$/gm,
  )) {
    const type = normalizeType(m[2]);
    for (const name of m[1].split(/,\s*/)) {
      types.set(name.trim().toLowerCase(), type);
    }
  }
  return types;
}

function signatures(p: Page): Signature[] {
  const block = [
    ...(section(p, 'syntax') || /```[\s\S]*?```/.exec(p.body)?.[0] || '').matchAll(/```[a-z]*\n([\s\S]*?)```/g),
  ]
    .map((m) => m[1])
    .join('\n');
  const text = decode(block)
    .replace(/\/\/.*$/gm, '')
    .replace(/\n\s*(?=[,)\]])/g, ' ');
  const types = parameterTypes(p);
  const byRef = new Set<string>();
  for (const m of section(p, 'parameters').matchAll(
    /^\s*\*{1,3}([^*\n]+?)\*{1,3}([\s\S]*?)(?=^\s*\*{1,3}[^*\n]+?\*{1,3}[ \t]*(?:Type|$)|(?![\s\S]))/gm,
  )) {
    if (/passed by reference/i.test(m[2])) {
      byRef.add(m[1].trim().toLowerCase());
    }
  }
  const found: Signature[] = [];
  for (const statement of joinStatements(text)) {
    const returned = returnType(p);
    const s = signature(statement, types, byRef, returned);
    if (s && !s.returns && returned) {
      s.returns = { type: returned, optional: true };
    }
    if (s) {
      found.push(applyTypes(p.slug, s));
    } else {
      problems.push(`${p.slug}: cannot read syntax "${statement}"`);
    }
  }
  return found;
}

function applyTypes(slug: string, s: Signature): Signature {
  const patch: Record<string, string> = overrides.paramTypes[slug] ?? {};
  for (const q of s.params) {
    q.type = patch[q.name] ?? q.type;
  }
  if (patch.return) {
    s.returns = { ...s.returns, type: patch.return };
  }
  s.params = s.params.map((q) =>
    compact({ name: q.name, type: q.type, optional: q.optional, byRef: q.byRef, repeats: q.repeats }),
  );
  return s;
}

function joinStatements(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    current += (current ? ' ' : '') + line.trim();
    for (const c of line) {
      depth += '(['.includes(c) ? 1 : ')]'.includes(c) ? -1 : 0;
    }
    if (depth <= 0 && !/:=\s*$/.test(current)) {
      out.push(current);
      current = '';
      depth = 0;
    }
  }
  if (current) {
    out.push(current);
  }
  return out;
}

function returnType(p: Page): string | undefined {
  const text = section(p, 'property value/return value', 'return value', 'return values', 'property value');
  return normalizeType(/^(?:.*\s)?(?:Types?|Value):[ \t]*(.+)/m.exec(text)?.[1]);
}

function signature(
  statement: string,
  types: Map<string, string | undefined>,
  byRef: Set<string>,
  returned?: string,
): Signature | undefined {
  let rest = statement
    .replace(/;\s*$/, '')
    .replace(/=:/, ':=')
    .replace(/\[\(([^()]*)\)\]/, '([$1])')
    .trim();
  let returns: Signature['returns'];
  const assign = /^(\[?)\s*([^[\]():=]+?)\s*(\]?)\s*:?=\s*(\]?)\s*(?=\S)/.exec(rest);
  if (assign && rest.includes('=') && (/:=/.test(assign[0]) || /\] ?=/.test(assign[0]))) {
    returns = compact({ type: returned, optional: assign[1] === '[' ? (true as const) : undefined });
    rest = rest.slice(assign[0].length).trim();
  }
  const typed = /^(?:Bool|TempFile)\s+(?=[A-Z]+\()/.exec(rest);
  if (typed) {
    returns = compact({ type: returned });
    rest = rest.slice(typed[0].length);
  }
  const head = /^((?:[A-Za-z_][\w ]*(?:\[[^\]]*\])?\.)*)\s*([A-Za-z_][\w]*)\s*(?:\(([\s\S]*)\)?)?\s*\]?$/.exec(
    rest.replace(/^<([^>]*)>\./, '$1.'),
  );
  if (!head) {
    return undefined;
  }
  const receiver = head[1].replace(/\.$/, '').trim() || undefined;
  return compact({
    receiver,
    name: head[2],
    params: head[3] === undefined ? [] : parameters(head[3].replace(/\)\s*$/, ''), types, byRef),
    returns,
  });
}

function parameters(text: string, types: Map<string, string | undefined>, byRef: Set<string>): Param[] {
  const params: Param[] = [];
  let depth = 0;
  let token = '';
  let tokenDepth = 0;
  const flush = () => {
    const raw = token.replace(/\s+/g, ' ').trim();
    token = '';
    if (!raw) {
      return;
    }
    if (/^(\.{2,3}|…)$/.test(raw)) {
      if (params.length) {
        params[params.length - 1].repeats = true;
      }
      return;
    }
    const repeats = /(\.{2,3}|…)$/.test(raw);
    const isVar = /^VAR\s+/i.test(raw);
    const name = raw
      .replace(/^VAR\s+/i, '')
      .replace(/\s*(\.{2,3}|…)$/, '')
      .replace(/\s*:.*$/, '')
      .replace(/^"|"$/g, '')
      .replace(/\.value$/i, '')
      .trim();
    if (!/^[A-Za-z]/.test(name)) {
      return;
    }
    const key = name.toLowerCase();
    params.push(
      compact({
        name,
        type:
          types.get(key) ?? types.get(key.replace(/\d+$/, '')) ?? (key === 'textencoding' ? 'TextEncoding' : undefined),
        optional: tokenDepth > 0 ? (true as const) : undefined,
        byRef: isVar || byRef.has(key) ? (true as const) : undefined,
        repeats: repeats ? (true as const) : undefined,
      }),
    );
  };
  for (const c of text) {
    if (c === '[') {
      flush();
      depth++;
    } else if (c === ']') {
      flush();
      depth = Math.max(0, depth - 1);
    } else if (c === ',') {
      flush();
    } else {
      if (!token.trim()) {
        tokenDepth = depth;
      }
      token += c;
    }
  }
  flush();
  return collapseNumbered(params);
}

/** `Value1, Value2, ...` and `Value1 ...` document one repeating parameter. */
function collapseNumbered(params: Param[]): Param[] {
  const last = params.at(-1);
  if (!last?.repeats) {
    return params;
  }
  const stem = last.name.replace(/\d+$/, '');
  if (stem === last.name) {
    return params;
  }
  const first = params.findIndex((q) => q.name.replace(/\d+$/, '') === stem);
  const kept = params.slice(0, first + 1);
  const only = first === params.length - 1;
  kept[first] = { ...params[first], name: only ? params[first].name : stem, repeats: true };
  return kept;
}

const OWNERS: Record<string, string[]> = overrides.owners;
const STATIC = new Set([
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

/** The title names the function reliably; syntax blocks contain typos. `X Function (Owner)` / `PAGE.RUN Function`. */
function titleName(p: Page): { name: string; owner?: string; qualifier?: string } {
  const m = /^(?:([A-Za-z]+)\.)?\s*([A-Za-z_0-9]+)(?:\s+(?:Function|Method))?\s*(?:\(([^)]+)\))?$/i.exec(p.title);
  if (!m) {
    problems.push(`${p.slug}: unexpected title "${p.title}"`);
    return { name: p.title };
  }
  return { name: m[2].toUpperCase(), owner: m[3]?.trim(), qualifier: m[1]?.toUpperCase() };
}

const formOf = (receiver: string | undefined) =>
  receiver === undefined ? 'global' : STATIC.has(receiver) ? 'static' : 'method';

const functions = sources.function
  .filter((slug) => !overrides.notFunctions.includes(slug))
  .flatMap((slug) => {
    const p = page(slug);
    const titled = titleName(p);
    const name: string = overrides.names[slug] ?? titled.name;
    const sigs: Signature[] = overrides.signatures[slug] ?? signatures(p);
    if (sigs.length === 0) {
      problems.push(`${slug}: no syntax`);
    }
    for (const s of sigs) {
      if (s.name.toUpperCase() !== name && !overrides.syntaxTypos.includes(slug)) {
        problems.push(`${slug}: title says ${name}, syntax says ${s.name}`);
      }
    }
    const groups = Map.groupBy(
      sigs,
      (s) =>
        (overrides.forms[slug] ??
          (titled.qualifier && STATIC.has(titled.qualifier) ? 'static' : formOf(s.receiver))) as string,
    );
    return [...groups].map(([form, group]) => {
      const receiver = group[0].receiver;
      const label =
        form === 'static'
          ? (titled.qualifier ?? (receiver && STATIC.has(receiver) ? receiver : undefined) ?? titled.owner ?? 'System')
          : (titled.owner ?? receiver ?? 'System');
      const owners: string[] = overrides.ownersBySlug[slug] ?? OWNERS[label.toLowerCase()] ?? [label];
      const unique = [
        ...new Map(
          group.map((s) => compact({ params: s.params, returns: s.returns })).map((s) => [JSON.stringify(s), s]),
        ).values(),
      ];
      return compact({
        name,
        form,
        owners: form === 'static' ? owners.map((o) => o.toUpperCase()) : owners,
        signatures: unique,
        docs: BASE + slug,
      });
    });
  });
functions.push(...supplement.functions);

// C/SIDE's own symbol list completes the help and checks its signatures by parameter count.
const bodyOf = (slug: string) => plain(page(slug).body);
const RETURN_TYPES: Record<string, string> = overrides.productReturnTypes;
const shape = (params: Param[]) =>
  `${params.filter((p) => !p.optional && !p.repeats).length}..${params.some((p) => p.repeats) ? '*' : params.length}`;
const documented = Map.groupBy(functions, (f) => f.name as string);
const undocumented = new Map<
  string,
  { name: string; form: string; owners: string[]; signatures: Signature[]; evidence: string; undocumented: true }
>();
for (const f of product.functions) {
  const known = documented.get(f.name);
  if (known) {
    continue;
  }
  const target = overrides.productFunctions.find((g: { ids: number[] }) => g.ids.includes(f.id));
  if (!target) {
    if (!overrides.classicOnly.some(([from, to]: number[]) => f.id >= from && f.id <= to)) {
      problems.push(`C/SIDE symbol ${f.id} ${f.name} has no owner`);
    }
    continue;
  }
  const key = `${f.name} ${target.form} ${target.owners}`;
  const entry = undocumented.get(key) ?? {
    name: f.name,
    form: target.form,
    owners: target.owners,
    signatures: [],
    evidence: 'C/SIDE symbol list (fin.stx); not in the help',
    undocumented: true as const,
  };
  entry.signatures.push(
    compact({
      params: f.params,
      returns: f.returns
        ? compact({
            type: f.returns.startsWith('Is') ? 'Boolean' : RETURN_TYPES[f.returns],
            optional: f.returnsOptional,
          })
        : undefined,
    }) as Signature,
  );
  undocumented.set(key, entry);
}
functions.push(...undocumented.values());
const shapes = Map.groupBy(product.functions as { name: string; params: Param[] }[], (f) => f.name);
for (const f of functions) {
  for (const g of f.signatures) {
    const allowed = (shapes.get(f.name) ?? []).map((p) => shape(p.params));
    if (!allowed.includes(shape(g.params)) && !(overrides.shapeExceptions[f.name] ?? []).includes(shape(g.params))) {
      problems.push(
        `${f.name} (${f.owners}): takes ${shape(g.params)} arguments, C/SIDE says ${[...new Set(allowed)].join(' or ')}`,
      );
    }
  }
}

// Our own words, and whether the code stops when the result is not used (EXP-023). The help says that in a sentence of its own.
const unused = new Set(Object.keys(descriptions));
for (const f of functions as {
  name: string;
  owners: string[];
  docs?: string;
  signatures: Signature[];
  description?: string;
  stops?: true;
}[]) {
  const key = [...f.owners.map((o) => `${o}.${f.name}`), f.name].find((k) => k in descriptions);
  if (key) {
    f.description = descriptions[key];
    unused.delete(key);
  } else if (f.owners[0] === 'Variant' && f.name.startsWith('IS')) {
    f.description = 'Does the variant hold a value of this type?';
  }
  const says =
    f.docs &&
    bodyOf(f.docs.slice(BASE.length))
      .split(/(?<=\.)\s+/)
      .some(
        (s) =>
          /\b(?:omit|do not (?:use|include)|omitted)\b[^.]*\breturn value\b/i.test(s) &&
          /run-?time error|terminate|will end|error occurs/i.test(s),
      );
  if (
    !overrides.neverStops.includes(`${f.owners[0]}.${f.name}`) &&
    (says || overrides.stops.includes(`${f.owners[0]}.${f.name}`))
  ) {
    f.stops = true;
  }
}
for (const key of unused) {
  problems.push(`descriptions.json: no function ${key}`);
}

sortBy(functions, (f) => `${f.form}\u0000${f.owners.join()}\u0000${f.name}\u0000${f.docs}`);

// --- properties ------------------------------------------------------------------------------------------------

const exportName = (title: string, slug: string) =>
  overrides.propertyNames[slug] ??
  title
    .replace(/\s*\(.*\)$/, '')
    .replace(/ Property$/i, '')
    .trim();
const unusedTexts = new Set(Object.keys(propertyTexts));
const properties = sources.property
  .filter((s) => !overrides.notProperties.includes(s))
  .map((slug) => {
    const p = page(slug);
    const applies = section(p, 'applies to');
    const appliesTo =
      overrides.propertyAppliesTo[slug] ??
      (bullets(applies).length > 0
        ? bullets(applies)
        : applies
            .split('\n')
            .map(plain)
            .filter(Boolean)
            .slice(0, 1)
            .flatMap((t) => t.replace(/\.$/, '').split(/,\s*(?:and )?/)));
    const name = exportName(p.title, slug);
    const text = [slug, name].find((k) => k in propertyTexts);
    if (text) {
      unusedTexts.delete(text);
    } else {
      problems.push(`property-descriptions.json: nothing for ${name}`);
    }
    return compact({
      name,
      description: text && propertyTexts[text],
      appliesTo,
      values:
        slug in overrides.propertyValues
          ? (overrides.propertyValues[slug] ?? undefined)
          : (product.propertyValues[exportName(p.title, slug)] ??
            exported.values[slug] ??
            exported.values[name] ??
            values(p) ??
            (exported.yesNo.includes(name) ? ['Yes', 'No'] : yesNo(p))),
      docs: BASE + slug,
    });
  });
for (const key of unusedTexts) {
  problems.push(`property-descriptions.json: no property ${key}`);
}
sortBy(properties, (x) => `${x.name.toLowerCase()}\u0000${x.docs}`);

function values(p: Page): string[] | undefined {
  const rows = table(section(p, 'property value', 'property values', 'values'));
  if (rows.length < 3 || !/^(value|option|property value|setting)s?$/i.test(rows[0][0])) {
    return undefined;
  }
  const list = rows.slice(1).map((r) => r[0].replace(/\s*\(default\)$/i, '').replace(/^"|"$/g, ''));
  return list.every((v) => v.length > 0 && v.length <= 32 && !/[<>.]/.test(v)) ? list : undefined;
}

/** `Yes if …; otherwise, No.` */
function yesNo(p: Page): string[] | undefined {
  return /(?:\*\*|\b)Yes(?:\*\*)?\s*(?:\(|\/|if|to)[\s\S]*\bNo\b/.test(
    section(p, 'property value', 'property values', 'values'),
  )
    ? ['Yes', 'No']
    : undefined;
}

// --- element/property matrix -----------------------------------------------------------------------------------

const bySlug = new Map(sources.property.map((s) => [s, page(s)]));
/** The topic that each element means: some names have several. */
const topics = new Map<string, string>();
const matrix = sources['property-index'].flatMap((slug) => {
  const p = page(slug);
  const objectType = slug.replace(/-properties$/, '');
  return [...p.body.matchAll(/^## (.+?)\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].flatMap((m) => {
    const names = [...m[2].matchAll(/\]\(([^)#]+)\)/g)]
      .map((l) => l[1].toLowerCase())
      .filter((l) => bySlug.has(l))
      .map((l) => exportName(bySlug.get(l)!.title, l));
    const element = decode(m[1])
      .replace(/ Properties$/, '')
      .trim();
    for (const l of m[2].matchAll(/\]\(([^)#]+)\)/g)) {
      const slug = l[1].toLowerCase();
      if (bySlug.has(slug)) {
        topics.set(`${objectType}/${element} ${exportName(bySlug.get(slug)!.title, slug)}`, slug);
      }
    }
    return names.length ? [{ index: objectType, element, properties: [...new Set(names)].sort() }] : [];
  });
});

const keyPage = page('key-properties');
matrix.push({
  index: 'key',
  element: 'Key',
  properties: [...keyPage.body.matchAll(/^\| \[[^\]]*\]\(([^)#]+)\)/gm)]
    .map((m) => exportName(bySlug.get(m[1])!.title, m[1]))
    .sort(),
});

// --- triggers, events, types, reserved words --------------------------------------------------------------------

const triggers = sources.trigger
  .filter((s) => !overrides.notTriggers.includes(s))
  .map((slug) => {
    const p = page(slug);
    const applies = section(p, 'applies to');
    const forced = overrides.triggers[slug] ?? {};
    const s = section(p, 'syntax') ? signatures(p)[0] : undefined;
    const inTitle = /\(([^)]+)\)/.exec(p.title)?.[1];
    const appliesTo = bullets(applies).length
      ? bullets(applies)
      : applies
          .split('\n')
          .map(plain)
          .filter(Boolean)
          .slice(0, 1)
          .map((t) => t.replace(/\.$/, ''));
    return compact({
      name: p.title
        .replace(/\s*\([^)]*\)/, '')
        .replace(/ Trigger$/, '')
        .replace(/ -$/, '')
        .trim(),
      appliesTo: appliesTo.length ? appliesTo : inTitle ? [inTitle] : [],
      params: s?.params,
      returns: s?.returns,
      ...forced,
      docs: BASE + slug,
    });
  });
sortBy(triggers, (t) => `${t.name}\u0000${t.docs}`);

// What stands in exports, element by element: the matrix in other words (F-HOV-6, F-CMP-5).
const topicsOf = Map.groupBy(properties, (x) => x.name as string);
const known = new Set(matrix.map((m) => `${m.index}/${m.element}`));
const triggerNames = new Set(triggers.map((t) => (t.name as string).toLowerCase()));
const elements = Object.entries(
  exported.elements as Record<
    string,
    { from: string; add?: string[]; drop?: string[]; triggers?: string[]; topics?: Record<string, string> }
  >,
).map(([element, { from, add = [], drop = [], triggers: own, topics: meant }]) => {
  if (!known.has(from)) {
    problems.push(`exported.json: ${element}: the help has no ${from}`);
  }
  const listed = matrix.filter((m) => `${m.index}/${m.element}` === from).flatMap((m) => m.properties);
  const isColumn = (n: string) => (exported.columns[n] ?? []).some((e: string) => e === '*' || e === element);
  for (const n of add) {
    if (!topicsOf.has(n) && !(n in exported.onlyInExports)) {
      problems.push(`exported.json: ${element}: no property ${n}`);
    }
  }
  for (const t of own ?? []) {
    if (t !== 'OnRun' && !triggerNames.has(t.replace(/^\w+::/, '').toLowerCase())) {
      problems.push(`exported.json: ${element}: the help has no trigger ${t}`);
    }
  }
  const names = [...new Set([...listed, ...add])].filter(
    (n) =>
      !exported.notProperties.includes(n) &&
      !drop.includes(n) &&
      !isColumn(n) &&
      (n !== 'Name' || exported.named.includes(element)),
  );
  const written = names.map((n) => ({
    name: exported.spellingHere[element]?.[n] ?? exported.spelling[n] ?? n,
    of: n,
    topic: (topicsOf.get(n)?.length ?? 0) > 1 ? (meant?.[n] ?? topics.get(`${from} ${n}`)) : undefined,
  }));
  return compact({
    element,
    properties: sortBy(written, (w) => w.name.toLowerCase()).map((w) => w.name),
    triggers: own,
    topics: Object.fromEntries(written.filter((w) => w.topic).map((w) => [w.name, BASE + w.topic])),
  });
});
for (const [name, description] of Object.entries(exported.onlyInExports as Record<string, string>)) {
  properties.push(
    compact({
      name,
      description,
      values: product.propertyValues[name] ?? exported.values[name],
      evidence: 'real exports; not in the help',
    }) as never,
  );
}
for (const x of properties as { name: string }[]) {
  x.name = exported.spelling[x.name] ?? x.name;
}
sortBy(properties, (x) => `${x.name.toLowerCase()}\u0000${x.docs}`);

const eventPage = page('event-types');
const events = [...eventPage.body.matchAll(/^\| `(On\w+)\(([^`]*)\)` \|/gm)].map((m) => ({
  name: m[1],
  publisher: eventPage.body.lastIndexOf('### Page Trigger Events', m.index) >= 0 ? 'Page' : 'Table',
  params: m[2].split(/[,;]/).map((raw) => {
    const [, byRef, name, type] = /^\s*(VAR\s+)?(\w+)\s*:\s*(\w+)\s*$/i.exec(raw)!;
    return compact({ name, type, byRef: byRef ? (true as const) : undefined });
  }),
}));

const typePage = page('c-al-data-types');
const types = table(section(typePage, 'c/al data types'))
  .slice(1)
  .map(([name, kind, category]) =>
    compact({
      name: name.replace(/ Data Types?$/i, ''),
      kind: kind.toLowerCase(),
      category: category?.toLowerCase() || undefined,
    }),
  );

const reserved = table(page('c-al-reserved-words').body)
  .slice(1)
  .map(([word, kind]) => ({ word, kinds: kind.toLowerCase().split(/,\s*/) }));

// --- output ----------------------------------------------------------------------------------------------------

mkdirSync(OUT, { recursive: true });
const source =
  'Facts derived from the Microsoft Dynamics NAV 2018 Developer and IT-Pro Help, names and signatures from the product itself (tools/catalog/product.json), and tools/catalog/supplement.json. Generated by tools/catalog/build.ts; do not edit.';
const emit = (name: string, items: unknown[]) => {
  writeFileSync(
    join(OUT, `${name}.json`),
    `{\n"source": ${JSON.stringify(source)},\n"items": [\n${items.map((i) => JSON.stringify(i)).join(',\n')}\n]\n}\n`,
  );
  console.log(`${name}: ${items.length}`);
};
emit('functions', functions);
emit('properties', properties);
emit('property-matrix', matrix);
emit('elements', elements);
emit('triggers', triggers);
emit('trigger-events', events);
emit('types', types);
emit('reserved-words', reserved);
emit(
  'option-types',
  sortBy(
    Object.entries(product.optionTypes as Record<string, string[]>).map(([name, values]) => ({ name, values })),
    (o) => o.name,
  ),
);
emit('system-tables', product.systemTables);
emit('images', product.images);
emit('menusuite-levels', product.menuSuiteLevels);
if (unknownTypes.size) {
  problems.push(`unmapped types: ${[...unknownTypes].join(' ; ')}`);
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exit(1);
}
