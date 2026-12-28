// Both sides of a link must have the same type of value, if each is read from the right table (PRP-030, PRP-034).
import { attributeOf, elementOf, metadataOf, numbersOf } from './cronus.ts';

interface LinkCount {
  fitting: number;
  different: number;
}
/** The links of CRONUS, counted by where their right side is read from. */
export interface LinkCounts {
  /** The table of the page that holds the link. */
  page: LinkCount;
  /** The part that `ProviderID` names, and for the same links the table of the page. */
  provider: LinkCount;
  pageInsteadOfProvider: LinkCount;
  /** The data item that `DataItemLinkReference` names, and where that is not the parent, the parent. */
  report: LinkCount;
  parentInsteadOfReference: LinkCount;
}
interface Side {
  table: string | undefined;
  field: string;
}

const newCount = (): LinkCount => ({ fitting: 0, different: 0 });

export function countLinks(): LinkCounts {
  const counter = new LinkCounter();
  counter.countPages();
  for (const report of numbersOf('report')) {
    counter.countReport(report);
  }
  return counter.counts;
}

class LinkCounter {
  readonly counts: LinkCounts = {
    page: newCount(),
    provider: newCount(),
    pageInsteadOfProvider: newCount(),
    report: newCount(),
    parentInsteadOfReference: newCount(),
  };
  /** Types of fields by table and number. */
  private readonly fieldTypes = new Map(numbersOf('table').map((table) => [table, fieldTypesOf(table)]));
  private readonly tableOfPage = new Map(
    numbersOf('page').map((page) => [page, / SourceTable="(\d+)"/.exec(metadataOf(`page-${page}`))?.[1] ?? '']),
  );

  countPages() {
    for (const page of this.tableOfPage.keys()) {
      this.countPage(page);
    }
  }

  private count(kind: keyof LinkCounts, left: Side, right: Side) {
    const leftTypes = this.fieldTypes.get(left.table ?? '');
    const rightTypes = this.fieldTypes.get(right.table ?? '');
    if (!leftTypes || !rightTypes) {
      return;
    }
    const type = leftTypes.get(left.field);
    if (type && type === rightTypes.get(right.field)) {
      this.counts[kind].fitting++;
    } else {
      this.counts[kind].different++;
    }
  }

  private countPage(page: string) {
    const parts = metadataOf(`page-${page}`)
      .split(/(?=<(?:Controls|Actions) )/)
      .map((text) => ({ text, tag: /^<[^>]*>/.exec(text)?.[0] ?? '' }));
    const tagById = new Map(parts.map(({ tag }) => [attributeOf(tag, 'ID'), tag]));
    const tableOfPart = (tag: string, attribute: string) => this.tableOfPage.get(attributeOf(tag, attribute));
    const own = this.tableOfPage.get(page);
    for (const { text, tag } of parts) {
      const provider = attributeOf(tag, 'ProviderID');
      for (const [link, element] of text.matchAll(/<(SubFormLink|TableFilters|Filters) [^>]*>/g)) {
        if (attributeOf(link, 'FilterType') !== 'FIELD') {
          continue;
        }
        const target = tableOfPart(tag, element === 'SubFormLink' ? 'PagePartID' : 'TargetID');
        const left = { table: target, field: attributeOf(link, 'FieldID') };
        const field = attributeOf(link, 'FilterValue');
        if (!provider || provider === '0') {
          this.count('page', left, { table: own, field });
        } else {
          this.count('provider', left, { table: tableOfPart(tagById.get(provider) ?? '', 'PagePartID'), field });
          this.count('pageInsteadOfProvider', left, { table: own, field });
        }
      }
    }
  }

  countReport(report: string) {
    const before: DataItem[] = [];
    for (const text of metadataOf(`report-${report}`).split('<DataItem>').slice(1)) {
      const item = readDataItem(text);
      const reference = elementOf(text, 'DataItemLinkReference').toLowerCase();
      const named = before.findLast((other) => other.name === reference);
      const parent = before.findLast((other) => other.indent < item.indent);
      for (const [, left, right] of elementOf(text, 'DataItemLink').matchAll(DATA_ITEM_LINK)) {
        this.count('report', { table: item.table, field: left }, { table: named?.table, field: right });
        if (named && parent && named !== parent) {
          const parentSide = { table: parent.table, field: right };
          this.count('parentInsteadOfReference', { table: item.table, field: left }, parentSide);
        }
      }
      before.push(item);
    }
  }
}

const DATA_ITEM_LINK = /Field(\d+)=FIELD\((?:(?:UPPERLIMIT|FILTER)\()?Field(\d+)/g;
interface DataItem {
  table: string;
  indent: number;
  name: string;
}
const readDataItem = (text: string): DataItem => ({
  table: elementOf(text, 'DataItemTable'),
  indent: Number(elementOf(text, 'DataItemIndent')),
  name: elementOf(text, 'DataItemVarName').toLowerCase(),
});

/** Texts and codes may be joined, of whatever kind. */
function fieldTypesOf(table: string): Map<string, string> {
  const fields = [...metadataOf(`table-${table}`).matchAll(/<Field [^>]*>/g)];
  return new Map(
    fields.map(([tag]) => [
      attributeOf(tag, 'ID'),
      attributeOf(tag, 'Datatype').replace(/^(?:Oem)?(?:Text|Code)$/, 'Text'),
    ]),
  );
}
