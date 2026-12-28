// The CRONUS database holds no property text, but its metadata says what every property means. This writes the properties of all
// objects in C/SIDE's notation, reads them with the parser, and compares: chapter 08 against 4,580 real objects.
import { workspaceOf } from './checks/corpus.ts';
import {
  type MetadataFile,
  type MetadataTable,
  declarationOf,
  readMetadataFiles,
  tableNumber,
  tablesIn,
} from './checks/metadata-tables.ts';
import { type XmlElement, descendants } from './checks/product-xml.ts';
import { PropertyCheck } from './checks/property-check.ts';
import { FIELD_NOTATIONS, PropertyWriter } from './checks/property-writer.ts';
import { checkReportLayouts } from './checks/report-layouts.ts';

/** Attributes that hold an expression, and the property each stands for. */
const EXPRESSIONS: Record<string, string> = {
  SourceExpression: 'SourceExpr',
  Visible: 'Visible',
  Enabled: 'Enabled',
  Editable: 'Editable',
  StyleExpr: 'StyleExpr',
  HideValue: 'HideValue',
  ShowMandatory: 'ShowMandatory',
  CaptionClass: 'CaptionClass',
  DataCaptionExpr: 'DataCaptionExpr',
};

const files = readMetadataFiles();
const tables = tablesIn(files);
const declared = new Map([...tables].map(([id, table]) => [id, declarationOf(id, table)]));
const workspace = workspaceOf(declared.values());
const properties = new PropertyCheck(workspace);

for (const file of files) {
  checkFile(file);
}
for (const [id, table] of tables) {
  checkFieldList(id, table);
}
const layouts = checkReportLayouts(workspace, (message) => properties.fail(message));

const { counts, failed, failures, boundNames } = properties;
console.log(JSON.stringify({ ...counts, bound: boundNames, layouts }));
if (failed) {
  const checked = Object.values(counts).reduce((sum, count) => sum + count, 0);
  console.log(`${failed} of ${checked} differ\n${failures.join('\n')}`);
}
process.exit(failed || !counts.TableRelation ? 1 : 0);

function checkFile({ file, tree }: MetadataFile) {
  const table = tableNumber(file);
  for (const element of descendants(tree)) {
    const { attributes, tag } = element;
    const where = `${file.replace('.xml', '')} ${attributes.Name ?? attributes.ID ?? ''}`;
    checkExpressions(where, attributes, table !== undefined);
    checkCaption(where, attributes.CaptionML);
    if (table !== undefined) {
      checkOptions(where, attributes.OptionString);
      if (tag === 'Field') {
        checkCalcFormula(where, element, table);
        checkTableRelation(where, element, table);
      }
    }
  }
}

function checkExpressions(where: string, attributes: XmlElement['attributes'], inTable: boolean) {
  for (const [attribute, property] of Object.entries(EXPRESSIONS)) {
    const value = attributes[attribute];
    const isYesOrNo = /^[01]$/.test(value);
    if (value && !isYesOrNo && (!inTable || attribute === 'CaptionClass')) {
      properties.check({ where, property, value });
    }
  }
}

function checkCaption(where: string, value: string | undefined) {
  if (value) {
    const isOneLanguage = /^[A-Z]{3}=/.test(value) && !/;[A-Z@]{3}=/.test(value);
    const names = isOneLanguage ? { texts: [value.slice('ENU='.length)] } : {};
    properties.check({ where, property: 'CaptionML', value, names });
  }
}

function checkOptions(where: string, written: string | undefined) {
  if (written !== undefined) {
    const value = written || ' ';
    properties.check({ where, property: 'OptionString', value, names: { options: value.split(',') } });
  }
}

function checkCalcFormula(where: string, { children }: XmlElement, table: string) {
  const formula = children.find(({ tag }) => tag === 'CalculationFormula');
  if (formula) {
    checkWritten(where, { property: 'CalcFormula', table }, (writer) => writer.calcFormula(formula));
  }
}

function checkTableRelation(where: string, { children }: XmlElement, table: string) {
  const relations = children.filter(({ tag }) => tag === 'TableRelations');
  if (relations.length) {
    checkWritten(where, { property: 'TableRelation', table }, (writer) => writer.tableRelation(relations));
  }
}

function checkWritten(
  where: string,
  { property, table }: { property: string; table: string },
  write: (writer: PropertyWriter) => string,
) {
  const owner = declared.get(table);
  if (!owner) {
    throw new Error(`table ${table} has a file but no declaration`);
  }
  for (const writeField of FIELD_NOTATIONS) {
    const writer = new PropertyWriter(tables, table, writeField);
    const value = write(writer);
    const names = { tables: writer.tableNames, fields: writer.fieldNames };
    properties.check({ where, property, value, names, meanings: { owner, expected: writer.meanings } });
  }
}

function checkFieldList(id: string, { fields }: MetadataTable) {
  const names = [...fields.values()].filter((name) => !name.includes(','));
  if (names.length) {
    const value = names.join(',');
    properties.check({ where: `table-${id}`, property: 'DataCaptionFields', value, names: { fields: names } });
  }
}
