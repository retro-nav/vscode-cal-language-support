import { readFileSync, readdirSync } from 'node:fs';

const DATABASE = '.cache/nav2018-product/database';
const OBJECTS = `${DATABASE}/objects`;
const CSHARP = `${DATABASE}/csharp`;

/** Names of objects are written like `table-15`. */
export const listingOf = (object: string): string => readFileSync(`${OBJECTS}/${object}.code`, 'utf8');
export const metadataOf = (object: string): string => readFileSync(`${OBJECTS}/${object}.xml`, 'utf8');
export const compiledOf = (object: string): string => readFileSync(`${CSHARP}/${object}.cs`, 'utf8');

const objectFiles = new Set(readdirSync(OBJECTS));
export const hasListing = (object: string): boolean => objectFiles.has(`${object}.code`);
export const hasMetadata = (object: string): boolean => objectFiles.has(`${object}.xml`);

const namesIn = (files: Iterable<string>, extension: string) =>
  [...files].filter((file) => file.endsWith(extension)).map((file) => file.slice(0, -extension.length));
export const objectsWithCode = (): string[] => namesIn(objectFiles, '.code');
export const compiledObjects = (): string[] => namesIn(readdirSync(CSHARP), '.cs');
/** The numbers of all objects of one type that have metadata. */
export function numbersOf(type: 'table' | 'page' | 'report' | 'query' | 'xmlport'): string[] {
  const prefix = `${type}-`;
  return namesIn(objectFiles, '.xml')
    .filter((object) => object.startsWith(prefix))
    .map((object) => object.slice(prefix.length));
}

/** The value of an attribute of an XML tag, or nothing. */
export const attributeOf = (tag: string, name: string): string => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
/** The text of the first element with this name, or nothing. */
export const elementOf = (xml: string, name: string): string =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '';

/** The compiled body of one function or trigger. */
export function compiledBody(object: string, name: string): string {
  const code = compiledOf(object);
  const start = code.search(new RegExp(`class ${name}_Scope\\w* :`));
  if (start < 0) {
    throw new Error(`${object}: no ${name}`);
  }
  const end = code.indexOf('\n    }', start);
  const run = code.indexOf('override void OnRun()', start);
  return code.slice(run < 0 || run > end ? start : run, end);
}

/** The C/AL lines of one function. */
export const sourceOf = (object: string, name: string): string =>
  listingOf(object)
    .split(/\n(?=\S)/)
    .find((part) => part.startsWith(`${name}(`)) ?? '';
