// The objects of CRONUS as the check on names needs them: declarations from the metadata, and the listings of their code.
import { readFileSync, readdirSync } from 'node:fs';
import type { ObjectDeclaration } from '../../src/declarations/declarations.ts';
import { PRODUCT, attributesOf, unescapeXml } from './product-xml.ts';

/** A function or trigger in a listing: its first line and what follows. */
export interface ListedRoutine {
  name: string;
  head: string;
  body: string;
}
export interface ProductObject {
  declaration: ObjectDeclaration;
  routines?: ListedRoutine[];
}

const OBJECT_TYPES: Record<string, string> = {
  table: 'Table',
  codeunit: 'Codeunit',
  page: 'Page',
  report: 'Report',
  query: 'Query',
  xmlport: 'XMLport',
};
const TRIGGER =
  / - On[A-Z]\w*$|^On(Run|Insert|Modify|Delete|Rename|Init|(Init|Pre|Post)(Report|XMLport)|(Open|Close|QueryClose)Page|Find|Next)Record?$|^On(AfterGet|New|Insert|Modify|Delete|AfterGetCurr)Record$|^OnBeforeOpen$/;

export function readProductObjects(): ProductObject[] {
  const objects = new Map<string, ProductObject>();
  for (const file of readdirSync(`${PRODUCT}/objects`)) {
    const [, typeWord, id, extension] = /^(\w+)-(\d+)\.(code|xml)$/.exec(file) ?? [];
    const type = OBJECT_TYPES[typeWord];
    if (!type) {
      continue;
    }
    const key = `${type} ${id}`;
    const object = objects.get(key) ?? { declaration: emptyDeclaration(type, Number(id)) };
    objects.set(key, object);
    const text = readFileSync(`${PRODUCT}/objects/${file}`, 'utf8').replace(/^\uFEFF/, '');
    if (extension === 'xml') {
      readMetadata(text, object.declaration);
    } else {
      object.routines = routinesIn(text);
      readFunctions(object.routines, object.declaration);
    }
  }
  return [...objects.values()];
}

const emptyDeclaration = (type: string, id: number): ObjectDeclaration => ({
  type,
  id,
  name: '',
  at: 0,
  table: type === 'Table' ? id : 0,
  fields: [],
  functions: [],
  columns: [],
});

function readMetadata(xml: string, declaration: ObjectDeclaration) {
  const tag = /<(?:Meta)?(?:Table|Page|Report|Query|XmlPort)\b[^>]*>/i.exec(xml)?.[0] ?? '';
  declaration.name = attributesOf(tag).Name ?? '';
  switch (declaration.type) {
    case 'Table':
      for (const [field] of xml.matchAll(/<Field [^>]*>/g)) {
        const { ID, Name = '', Datatype = '', OptionString = '' } = attributesOf(field);
        const id = Number(ID ?? '');
        declaration.fields.push({
          id,
          name: Name,
          at: 0,
          type: Datatype,
          class: '',
          options: OptionString,
          caption: '',
        });
      }
      break;
    case 'Query':
      for (const [, name] of xml.matchAll(/<Query(?:Column|Filter)>\s*<ID>\d+<\/ID>\s*<Name>([^<]*)</g)) {
        declaration.columns.push({ name: unescapeXml(name), at: 0 });
      }
      break;
    case 'Page':
    case 'Report':
      declaration.table = Number(/ SourceTable(?:ID)?="(\d+)"/.exec(xml)?.[1] ?? 0);
      break;
  }
}

/** The body is indented, and so each line without an indentation begins a routine. */
function routinesIn(listing: string): ListedRoutine[] {
  const heads = [...listing.matchAll(/^(?=\S)[^\n]*\n?/gm)];
  return heads.map(({ 0: head, index }, position) => ({
    head,
    name: head.slice(0, head.indexOf('(')),
    body: listing.slice(index + head.length, heads[position + 1]?.index ?? listing.length),
  }));
}

function readFunctions(routines: ListedRoutine[], declaration: ObjectDeclaration) {
  for (const { name, head } of routines) {
    if (!TRIGGER.test(name)) {
      const returns = /\) ?\S* ?: (.*?)\s*$/.exec(head)?.[1] ?? '';
      declaration.functions.push({ name, at: 0, local: false, parameters: [], returns });
    }
  }
}
