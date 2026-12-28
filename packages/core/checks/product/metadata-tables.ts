// The metadata of all objects of CRONUS, and the tables in it with the names and numbers of their fields.
import { readFileSync, readdirSync } from 'node:fs';
import type { ObjectDeclaration } from '../../src/index.ts';
import { PRODUCT, type XmlElement, descendants, parseXml } from './product-xml.ts';

const OBJECTS = `${PRODUCT}/objects`;

export interface MetadataFile {
  file: string;
  tree: XmlElement;
}
/** The names of the fields by their numbers. */
export interface MetadataTable {
  name: string;
  fields: Map<string, string>;
}
export type MetadataTables = ReadonlyMap<string, MetadataTable>;

export const metadataFileNames = () => readdirSync(OBJECTS).filter((file) => file.endsWith('.xml'));
export const readMetadataText = (file: string) => readFileSync(`${OBJECTS}/${file}`, 'utf8');
export const readMetadataFiles = (): MetadataFile[] =>
  metadataFileNames().map((file) => ({ file, tree: parseXml(readMetadataText(file)) }));

/** The number of the table that the file describes. */
export const tableNumber = (file: string) => /^table-(\d+)/.exec(file)?.[1];

export function tablesIn(files: MetadataFile[]): MetadataTables {
  const tables = new Map<string, MetadataTable>();
  for (const { file, tree } of files) {
    const id = tableNumber(file);
    if (id) {
      tables.set(id, readTable(descendants(tree)));
    }
  }
  return tables;
}

function readTable(elements: XmlElement[]): MetadataTable {
  const named = elements.find(({ tag, attributes }) => tag === 'MetaTable' || attributes.Name);
  const fields = elements
    .filter(({ tag, attributes }) => tag === 'Field' && attributes.ID && attributes.Datatype)
    .map(({ attributes }): [string, string] => [attributes.ID, attributes.Name]);
  return { name: named?.attributes.Name ?? '', fields: new Map(fields) };
}

export const declarationOf = (id: string, { name, fields }: MetadataTable): ObjectDeclaration => ({
  type: 'Table',
  id: Number(id),
  name,
  at: 0,
  table: Number(id),
  functions: [],
  columns: [],
  fields: [...fields].map(([number, fieldName]) => ({
    id: Number(number),
    name: fieldName,
    at: 0,
    type: '',
    class: '',
    options: '',
    caption: '',
  })),
});
