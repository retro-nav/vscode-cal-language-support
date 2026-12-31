// By which name a link calls the data item or element that it leads to (PRP-031), and code a data item (RES-015).
import { elementOf, hasListing, listingOf, metadataOf, numbersOf } from './cronus.ts';

export interface NameCounts {
  /** `DataItemLinkReference` is the variable name of an earlier data item, or not. */
  reportByName: number;
  reportOtherwise: number;
  /** `LinkTable` is the variable name of an element, or not. */
  xmlportByVariable: number;
  xmlportOtherwise: number;
  /** Of those by variable: no element has this name in the XML. */
  xmlportNotElement: number;
  /** The data item in a query's link is an earlier one, or not. */
  queryByName: number;
  queryOtherwise: number;
  /** Of those by name: it is not the data item just before. */
  queryFurtherAway: number;
  /** Reports whose code names a data item, and columns whose expression does. */
  reportsNamingItems: number;
  columnsNamingItems: number;
  /** XMLports whose code names a table element. */
  xmlportsNamingElements: number;
}

export function countNames(): NameCounts {
  const counts: NameCounts = {
    reportByName: 0,
    reportOtherwise: 0,
    xmlportByVariable: 0,
    xmlportOtherwise: 0,
    xmlportNotElement: 0,
    queryByName: 0,
    queryOtherwise: 0,
    queryFurtherAway: 0,
    reportsNamingItems: 0,
    columnsNamingItems: 0,
    xmlportsNamingElements: 0,
  };
  for (const report of numbersOf('report')) {
    countReport(`report-${report}`, counts);
  }
  for (const xmlport of numbersOf('xmlport')) {
    countXmlport(`xmlport-${xmlport}`, counts);
  }
  for (const query of numbersOf('query')) {
    countQuery(metadataOf(`query-${query}`), counts);
  }
  return counts;
}

const nameIn = (xml: string, element: string) => elementOf(xml, element).toLowerCase();

const codeOf = (object: string) => (hasListing(object) ? listingOf(object).toLowerCase() : '');
const namesOne = (names: string[], code: string) => names.some((name) => name && code.includes(`"${name}".`));

function countReport(report: string, counts: NameCounts) {
  const before: string[] = [];
  for (const item of metadataOf(report).split('<DataItem>').slice(1)) {
    const reference = nameIn(item, 'DataItemLinkReference');
    if (reference) {
      counts[before.includes(reference) ? 'reportByName' : 'reportOtherwise']++;
    }
    before.push(nameIn(item, 'DataItemVarName'));
  }
  counts.reportsNamingItems += Number(namesOne(before, codeOf(report)));
  const expressions = metadataOf(report).matchAll(/<SourceExpr>([^<]*)</g);
  counts.columnsNamingItems += [...expressions].filter(([, text]) => namesOne(before, text.toLowerCase())).length;
}

function countXmlport(xmlport: string, counts: NameCounts) {
  const nodes = metadataOf(xmlport).split('<Node>').slice(1);
  const tables = nodes.filter((node) => nameIn(node, 'SourceType') === 'table');
  const names = tables.map((node) => nameIn(node, 'VariableName'));
  counts.xmlportsNamingElements += Number(namesOne(names, codeOf(xmlport)));
  const variables = new Set(nodes.map((node) => nameIn(node, 'VariableName')));
  const elements = new Set(nodes.map((node) => nameIn(node, 'NodeName')));
  for (const table of nodes.map((node) => nameIn(node, 'LinkTable')).filter(Boolean)) {
    counts[variables.has(table) ? 'xmlportByVariable' : 'xmlportOtherwise']++;
    counts.xmlportNotElement += variables.has(table) && !elements.has(table) ? 1 : 0;
  }
}

function countQuery(xml: string, counts: NameCounts) {
  const before: string[] = [];
  for (const item of xml.split('<DataItem>').slice(1)) {
    for (const [, source] of item.matchAll(/<SourceDataItem>([^<]+)</g)) {
      const name = source.toLowerCase();
      counts[before.includes(name) ? 'queryByName' : 'queryOtherwise']++;
      counts.queryFurtherAway += before.includes(name) && before.at(-1) !== name ? 1 : 0;
    }
    before.push(nameIn(item, 'Name'));
  }
}
