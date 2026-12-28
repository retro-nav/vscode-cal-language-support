// Report layouts: every `Fields!` and `Parameters!` leads to the column or label of its name (OBJ-034).
import { CalDocument, SyntaxKind, type Workspace, bindings, childrenOf, declarations } from '../../src/index.ts';
import { metadataFileNames, readMetadataText } from './metadata-tables.ts';
import { unescapeXml } from './product-xml.ts';

export interface LayoutTotals {
  reports: number;
  fields: number;
  parameters: number;
}

export function checkReportLayouts(workspace: Workspace, fail: (message: string) => void): LayoutTotals {
  const totals: LayoutTotals = { reports: 0, fields: 0, parameters: 0 };
  for (const file of metadataFileNames()) {
    const layout = file.startsWith('report-') ? readMetadataText(file) : '';
    const names = [...layout.matchAll(/(Fields|Parameters)!(\w+)/g)];
    if (!names.length) {
      continue;
    }
    totals.reports++;
    const columns = columnsNamedIn(layout, workspace);
    for (const { 0: written, 1: collection, 2: name, index } of names) {
      totals[collection === 'Fields' ? 'fields' : 'parameters']++;
      const column = columns.get(index + collection.length + 1) ?? '';
      if (!leadsTo(collection, name, column)) {
        fail(`${file}: ${written} means ${column || 'nothing'}`);
      }
    }
  }
  return totals;
}

const leadsTo = (collection: string, name: string, column: string) =>
  name === column || (collection === 'Parameters' && name === `${column}Caption`);

/** The names of the columns and labels that the binder finds, by their places in the layout. */
function columnsNamedIn(layout: string, workspace: Workspace): Map<number, string> {
  const source = reportWith(layout);
  const start = source.indexOf(layout);
  const doc = new CalDocument(source);
  const found = new Map<number, string>();
  for (const object of childrenOf({ node: doc.root, start: 0 })) {
    if (object.node.kind !== SyntaxKind.ObjectDecl) {
      continue;
    }
    for (const { declares, meaning, start: at } of bindings(doc, object, declarations(doc)[0], workspace)) {
      if (!declares && meaning.is === 'column') {
        found.set(at - start, meaning.name);
      }
    }
  }
  return found;
}

/** A report in C/SIDE's notation with the columns and labels that the metadata lists. */
function reportWith(layout: string): string {
  const columns = [...layout.matchAll(/<FriendlyFieldName>([^<]*)</g)].map(([, name]) => unescapeXml(name));
  const labels = [...layout.matchAll(/<Label>\s*(?:<ID>\d+<\/ID>\s*)?<Name>([^<]*)<\/Name>\s*(<FieldNo>)?/g)].map(
    ([, name, field]) => ({ name: unescapeXml(name), isCaption: field !== undefined }),
  );
  const captions = new Set(labels.filter(({ isCaption }) => isCaption).map(({ name }) => name));
  const includeCaption = (column: string) =>
    captions.has(`${column}Caption`) ? ['               IncludeCaption=Yes;'] : [];
  return [
    'OBJECT Report 1 A',
    '{',
    '  DATASET',
    '  {',
    ...columns.flatMap((column, index) => [
      `    { ${index + 1} ;1 ;Column ;${column} ;`,
      ...includeCaption(column),
      '               SourceExpr=1 }',
    ]),
    '  }',
    '  LABELS',
    '  {',
    ...labels
      .filter(({ isCaption }) => !isCaption)
      .map(({ name }, index) => `    { ${index + 1} ;${name} ;CaptionML=ENU=x }`),
    '  }',
    '  CODE',
    '  {',
    '    BEGIN',
    '    END.',
    '  }',
    '  RDLDATA',
    '  {',
    layout,
    '    END_OF_RDLDATA',
    '  }',
    '}',
    '',
  ].join('\r\n');
}
