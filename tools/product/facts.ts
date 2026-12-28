// Derives facts from the NAV 2018 package: built-in signatures, option members, system tables, image names.
// Writes tools/catalog/product.json, which catalog-build merges. Names and numbers only; no Microsoft text or code.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const DIR = '.cache/nav2018-product';
const symbols = new Map<string, string>();
for (const line of readFileSync(`${DIR}/platform/fin.stx`, 'latin1').split(/\r?\n/)) {
  const m = /^(\d{5}-\d{5})-\d{3}-\d: (.*?)\s*$/.exec(line);
  if (m) {
    symbols.set(m[1], m[2].replace(/\s*\/\/.*$/, ''));
  }
}
const list = (id: string) => {
  const s = symbols.get(id);
  if (!s) {
    throw new Error(`fin.stx has no ${id}`);
  }
  return s.split(',').map((v) => v.trim());
};

const functions = [...symbols]
  .filter(([id]) => id.startsWith('00101-'))
  .map(([id, text]) => {
    const m = /^(\[?)(?:\{?(\w+)\}?\s*:=\s*\]?\s*)?(\w+)(?:\((.*)\))?$/.exec(text);
    if (!m) {
      throw new Error(`${id}: cannot read "${text}"`);
    }
    let depth = 0;
    let token = '';
    let tokenDepth = 0;
    const params: { name: string; optional?: true; repeats?: true }[] = [];
    const flush = () => {
      const raw = token.trim();
      token = '';
      if (!raw) {
        return;
      }
      if (/^\.+$/.test(raw)) {
        const last = params.at(-1)!;
        last.repeats = true;
        if (params.length > 1 && last.name.replace(/\d+$/, '') === params.at(-2)!.name.replace(/\d+$/, '')) {
          params.pop();
          params.at(-1)!.repeats = true;
        }
        return;
      }
      params.push({ name: raw, ...(tokenDepth > 0 ? { optional: true as const } : {}) });
    };
    for (const c of m[4] ?? '') {
      if (c === '[') {
        flush();
        depth++;
      } else if (c === ']') {
        flush();
        depth--;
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
    return {
      id: Number(id.slice(6)),
      name: m[3].toUpperCase(),
      params,
      ...(m[2] ? { returns: m[2], ...(m[1] || /^\{/.test(text.slice(1)) ? { returnsOptional: true } : {}) } : {}),
    };
  })
  .sort((a, b) => a.id - b.id);

const optionTypes = {
  ClientType: list('00102-01048'),
  DataClassification: list('00102-01116'),
  DefaultLayout: list('00102-01078'),
  ExecutionMode: list('00102-01044'),
  NotificationScope: list('00102-01099'),
  ObjectType: list('00102-01049'),
  ReportFormat: list('00102-01077'),
  SecurityFilter: list('00102-01046'),
  TableConnectionType: list('00102-01080'),
  TestPermissions: list('00102-01106'),
  TextEncoding: list('00102-01047'),
  TransactionType: list('00019-01047'),
  Verbosity: list('00102-01113'),
  Action: list('00102-00311'),
};
const propertyValues = {
  ActionContainerType: list('00215-00904'),
  ContainerType: list('00215-00901'),
  DefaultLayout: list('00102-01078'),
  EventSubscriberInstance: list('00103-01008'),
  ExtendedDatatype: list('00019-01159'),
  ExternalAccess: list('00019-01184'),
  FieldClass: list('00019-01006'),
  FunctionType: [...new Set([...list('00102-01067'), ...list('00102-01076')])],
  Gesture: list('00215-00922'),
  GroupType: list('00215-00910'),
  Importance: list('00215-00906'),
  Layout: list('00215-00920'),
  ObsoleteState: list('00019-01188'),
  PageType: list('00215-00902'),
  PartType: list('00215-00908'),
  PromotedCategory: list('00215-00912'),
  RunPageMode: list('00215-00917'),
  Scope: list('00215-00921'),
  Style: list('00215-00919'),
  SubType: list('00103-01004'),
  SystemPartID: list('00215-00909'),
  TableType: list('00019-01171'),
  TestIsolation: list('00103-01007'),
  TestPermissions: list('00102-01106'),
  TransactionModel: list('00102-01071'),
};
const images = [...symbols].filter(([id]) => id >= '00215-02000' && id < '00215-03000').map(([, name]) => name);
const menuSuiteLevels = [...symbols]
  .filter(([id, name]) => id >= '00222-01010' && id < '00222-02000' && name)
  .map(([id, name]) => ({ id: Number(id.slice(6)), name }));

const xml = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e as string]!);
const systemTables = readdirSync(`${DIR}/database/objects`)
  .map((f) => /^table-(2\d{9})\.xml$/.exec(f)?.[1])
  .filter((id) => id !== undefined)
  .sort()
  .map((id) => {
    const text = readFileSync(`${DIR}/database/objects/table-${id}.xml`, 'utf8');
    const attribute = (tag: string, name: string) => {
      const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
      return m ? xml(m[1]) : undefined;
    };
    const head = /<MetaTable[^>]*>/.exec(text)![0];
    const fields = [...text.matchAll(/<Field\s[^>]*>/g)].map(([tag]) => {
      const length = Number(attribute(tag, 'DataLength') ?? 0);
      const options = attribute(tag, 'OptionString');
      const fieldClass = attribute(tag, 'FieldClass');
      return {
        id: Number(attribute(tag, 'ID')),
        name: attribute(tag, 'Name'),
        type: attribute(tag, 'Datatype'),
        ...(length ? { length } : {}),
        ...(options !== undefined ? { options: options.split(',') } : {}),
        ...(fieldClass !== 'Normal' ? { fieldClass } : {}),
      };
    });
    const key = attribute(/<Key\s[^>]*>/.exec(text)?.[0] ?? '', 'Key')
      ?.split(',')
      .map((f) => Number(f.replace('Field', '')));
    return {
      id: Number(id),
      name: attribute(head, 'Name'),
      ...(attribute(head, 'IsVirtual') === '1' ? { virtual: true } : {}),
      primaryKey: key,
      fields,
    };
  });

const lines = (items: object[]) => `[\n${items.map((i) => `  ${JSON.stringify(i)}`).join(',\n')}\n ]`;
writeFileSync(
  'tools/catalog/product.json',
  `{
 "source": "NAV 2018 11.0.49618.0 (W1): fin.stx and CRONUS table metadata. Generated by tools/product/facts.ts; do not edit.",
 "functions": ${lines(functions)},
 "optionTypes": ${JSON.stringify(optionTypes)},
 "propertyValues": ${JSON.stringify(propertyValues)},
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
  fields: systemTables.reduce((n, t) => n + t.fields.length, 0),
});
