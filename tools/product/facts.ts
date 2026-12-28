// Derives facts from the NAV 2018 package: built-in signatures, option members, system tables, image names.
// Writes tools/catalog/product.json, which catalog-build merges. Names and numbers only; no Microsoft text or code.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { splitParameters } from '../catalog/parameter-list.ts';

const DIR = '.cache/nav2018-product';
const OBJECTS = `${DIR}/database/objects`;

/** The texts of the product by number: `00101-02001`. */
function readSymbols(): Map<string, string> {
  const symbols = new Map<string, string>();
  for (const line of readFileSync(`${DIR}/platform/fin.stx`, 'latin1').split(/\r?\n/)) {
    const symbol = /^(\d{5}-\d{5})-\d{3}-\d: (.*?)\s*$/.exec(line);
    if (symbol) {
      symbols.set(symbol[1], symbol[2].replace(/\s*\/\/.*$/, ''));
    }
  }
  return symbols;
}
const symbols = readSymbols();

const numberIn = (id: string) => Number(id.slice(6));

function listOf(id: string): string[] {
  const text = symbols.get(id);
  if (!text) {
    throw new Error(`fin.stx has no ${id}`);
  }
  return text.split(',').map((value) => value.trim());
}

// ---- functions

interface Parameter {
  name: string;
  optional?: true;
  repeats?: true;
}

const FUNCTION_PREFIX = '00101-';
/** `[Ok :=] NAME(Parameter, …)`, also with the result in braces. */
const FUNCTION = /^(\[?)(?:\{?(\w+)\}?\s*:=\s*\]?\s*)?(\w+)(?:\((.*)\))?$/;

function readFunction(id: string, text: string) {
  const parts = FUNCTION.exec(text);
  if (!parts) {
    throw new Error(`${id}: cannot read "${text}"`);
  }
  const [, bracket, returns, name, parameters = ''] = parts;
  const isResultOptional = !!bracket || text[1] === '{';
  return {
    id: numberIn(id),
    name: name.toUpperCase(),
    params: readParameters(parameters),
    ...(returns && { returns }),
    ...(returns && isResultOptional && { returnsOptional: true }),
  };
}

function readParameters(list: string): Parameter[] {
  const parameters: Parameter[] = [];
  for (const { text, isOptional } of splitParameters(list)) {
    if (/^\.+$/.test(text)) {
      repeatLast(parameters);
    } else {
      parameters.push({ name: text, ...(isOptional && { optional: true }) });
    }
  }
  return parameters;
}
/** `Value1, Value2, ...` is one parameter that repeats. */
function repeatLast(parameters: Parameter[]) {
  const last = parameters.at(-1);
  if (!last) {
    throw new Error('nothing stands before the dots of a repeated parameter');
  }
  const previous = parameters.at(-2);
  if (previous && stemOf(previous) === stemOf(last)) {
    parameters.pop();
    previous.repeats = true;
  } else {
    last.repeats = true;
  }
}
const stemOf = ({ name }: Parameter) => name.replace(/\d+$/, '');

// ---- lists

const readOptionTypes = () => ({
  ClientType: listOf('00102-01048'),
  DataClassification: listOf('00102-01116'),
  DefaultLayout: listOf('00102-01078'),
  ExecutionMode: listOf('00102-01044'),
  NotificationScope: listOf('00102-01099'),
  ObjectType: listOf('00102-01049'),
  ReportFormat: listOf('00102-01077'),
  SecurityFilter: listOf('00102-01046'),
  TableConnectionType: listOf('00102-01080'),
  TestPermissions: listOf('00102-01106'),
  TextEncoding: listOf('00102-01047'),
  TransactionType: listOf('00019-01047'),
  Verbosity: listOf('00102-01113'),
  Action: listOf('00102-00311'),
});
const readPropertyValues = () => ({
  ActionContainerType: listOf('00215-00904'),
  ContainerType: listOf('00215-00901'),
  DefaultLayout: listOf('00102-01078'),
  EventSubscriberInstance: listOf('00103-01008'),
  ExtendedDatatype: listOf('00019-01159'),
  ExternalAccess: listOf('00019-01184'),
  FieldClass: listOf('00019-01006'),
  FunctionType: [...new Set([...listOf('00102-01067'), ...listOf('00102-01076')])],
  Gesture: listOf('00215-00922'),
  GroupType: listOf('00215-00910'),
  Importance: listOf('00215-00906'),
  Layout: listOf('00215-00920'),
  ObsoleteState: listOf('00019-01188'),
  PageType: listOf('00215-00902'),
  PartType: listOf('00215-00908'),
  PromotedCategory: listOf('00215-00912'),
  RunPageMode: listOf('00215-00917'),
  Scope: listOf('00215-00921'),
  Style: listOf('00215-00919'),
  SubType: listOf('00103-01004'),
  SystemPartID: listOf('00215-00909'),
  TableType: listOf('00019-01171'),
  TestIsolation: listOf('00103-01007'),
  TestPermissions: listOf('00102-01106'),
  TransactionModel: listOf('00102-01071'),
});

const symbolsBetween = (first: string, end: string) => [...symbols].filter(([id]) => id >= first && id < end);

// ---- system tables

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const withoutEntities = (text: string) => text.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ENTITIES[name]);

function attribute(tag: string, name: string): string | undefined {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return value === undefined ? undefined : withoutEntities(value);
}

function readSystemTables() {
  return readdirSync(OBJECTS)
    .flatMap((file) => /^table-(2\d{9})\.xml$/.exec(file)?.[1] ?? [])
    .sort()
    .map(readSystemTable);
}
function readSystemTable(id: string) {
  const text = readFileSync(`${OBJECTS}/table-${id}.xml`, 'utf8');
  const head = /<MetaTable[^>]*>/.exec(text)?.[0];
  if (!head) {
    throw new Error(`table ${id}: no MetaTable`);
  }
  const key = attribute(/<Key\s[^>]*>/.exec(text)?.[0] ?? '', 'Key');
  return {
    id: Number(id),
    name: attribute(head, 'Name'),
    ...(attribute(head, 'IsVirtual') === '1' && { virtual: true }),
    primaryKey: key?.split(',').map((field) => Number(field.replace('Field', ''))),
    fields: [...text.matchAll(/<Field\s[^>]*>/g)].map(([tag]) => readField(tag)),
  };
}
function readField(tag: string) {
  const length = Number(attribute(tag, 'DataLength') ?? 0);
  const options = attribute(tag, 'OptionString');
  const fieldClass = attribute(tag, 'FieldClass');
  return {
    id: Number(attribute(tag, 'ID')),
    name: attribute(tag, 'Name'),
    type: attribute(tag, 'Datatype'),
    ...(length > 0 && { length }),
    ...(options !== undefined && { options: options.split(',') }),
    ...(fieldClass !== 'Normal' && { fieldClass }),
  };
}

// ---- output

const functions = [...symbols]
  .filter(([id]) => id.startsWith(FUNCTION_PREFIX))
  .map(([id, text]) => readFunction(id, text))
  .sort((a, b) => a.id - b.id);
const images = symbolsBetween('00215-02000', '00215-03000').map(([, name]) => name);
const menuSuiteLevels = symbolsBetween('00222-01010', '00222-02000')
  .filter(([, name]) => name)
  .map(([id, name]) => ({ id: numberIn(id), name }));
const systemTables = readSystemTables();

const lines = (items: object[]) => `[\n${items.map((item) => `  ${JSON.stringify(item)}`).join(',\n')}\n ]`;
writeFileSync(
  'tools/catalog/product.json',
  `{
 "source": "NAV 2018 11.0.49618.0 (W1): fin.stx and CRONUS table metadata. Generated by tools/product/facts.ts; do not edit.",
 "functions": ${lines(functions)},
 "optionTypes": ${JSON.stringify(readOptionTypes())},
 "propertyValues": ${JSON.stringify(readPropertyValues())},
 "images": ${JSON.stringify(images)},
 "menuSuiteLevels": ${lines(menuSuiteLevels)},
 "systemTables": ${lines(systemTables)}
}\n`,
);
console.log({
  functions: functions.length,
  images: images.length,
  menuSuiteLevels: menuSuiteLevels.length,
  systemTables: systemTables.length,
  fields: systemTables.reduce((sum, { fields }) => sum + fields.length, 0),
});
