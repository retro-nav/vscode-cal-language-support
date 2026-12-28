import { type ExportedElement, exported, sources } from './inputs.ts';
import { compact, sortBy } from './lists.ts';
import type { MatrixEntry, PropertyEntry, TriggerEntry } from './model.ts';
import { type Page, addressOf, decode, readPage } from './pages.ts';
import { reportProblem } from './problems.ts';
import { propertyNameOf } from './properties.ts';

/** Which properties an element has, as the help lists them. */
export interface PropertyMatrix {
  entries: MatrixEntry[];
  /** The topic that an element means, by `index/element property`: some names have several. */
  topics: Map<string, string>;
}

export interface ElementEntry {
  element: string;
  properties: string[];
  triggers?: string[];
  topics: Record<string, string>;
}

/** A heading of the second level, and what stands below it. */
const PART = /^## (.+?)\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/gm;

export function readMatrix(): PropertyMatrix {
  const pages = new Map(sources.property.map((slug) => [slug, readPage(slug)]));
  const topics = new Map<string, string>();
  const entries = sources['property-index'].flatMap((indexSlug) => {
    const index = indexSlug.replace(/-properties$/, '');
    return [...readPage(indexSlug).body.matchAll(PART)].flatMap(([, heading, text]) => {
      const element = decode(heading)
        .replace(/ Properties$/, '')
        .trim();
      const linked = [...text.matchAll(/\]\(([^)#]+)\)/g)].flatMap(([, link]) => pages.get(link.toLowerCase()) ?? []);
      for (const page of linked) {
        topics.set(`${index}/${element} ${propertyNameOf(page)}`, page.slug);
      }
      const properties = [...new Set(linked.map(propertyNameOf))].sort();
      return properties.length ? [{ index, element, properties }] : [];
    });
  });
  return { entries: [...entries, keyProperties(pages)], topics };
}

function keyProperties(pages: Map<string, Page>): MatrixEntry {
  const rows = [...readPage('key-properties').body.matchAll(/^\| \[[^\]]*\]\(([^)#]+)\)/gm)];
  const properties = rows.map(([, slug]) => {
    const page = pages.get(slug);
    if (!page) {
      throw new Error(`key-properties: ${slug} is no property in sources.json`);
    }
    return propertyNameOf(page);
  });
  return { index: 'key', element: 'Key', properties: properties.sort() };
}

/** What stands in exports, element by element: the matrix in other words (F-HOV-6, F-CMP-5). */
export function readElements(
  matrix: PropertyMatrix,
  properties: PropertyEntry[],
  triggers: TriggerEntry[],
): ElementEntry[] {
  const topicCount = Map.groupBy(properties, ({ name }) => name);
  const triggerNames = new Set(triggers.map(({ name }) => name.toLowerCase()));
  return Object.entries(exported.elements).map(([element, source]) => {
    const { from, triggers: own, topics: meant } = source;
    if (!matrix.entries.some((entry) => nameOf(entry) === from)) {
      reportProblem(`exported.json: ${element}: the help has no ${from}`);
    }
    checkElement(element, source, topicCount, triggerNames);
    const written = exportedProperties(element, source, matrix).map((name) => {
      const isAmbiguous = (topicCount.get(name)?.length ?? 0) > 1;
      return {
        name: exported.spellingHere[element]?.[name] ?? exported.spelling[name] ?? name,
        topic: isAmbiguous ? (meant?.[name] ?? matrix.topics.get(`${from} ${name}`)) : undefined,
      };
    });
    sortBy(written, ({ name }) => name.toLowerCase());
    const topics = written.flatMap(({ name, topic }) => (topic ? [[name, addressOf(topic)]] : []));
    return compact({
      element,
      properties: written.map(({ name }) => name),
      triggers: own,
      topics: Object.fromEntries(topics),
    });
  });
}

function exportedProperties(
  element: string,
  { from, add = [], drop = [] }: ExportedElement,
  { entries }: PropertyMatrix,
): string[] {
  const listed = entries.filter((entry) => nameOf(entry) === from).flatMap((entry) => entry.properties);
  const isColumn = (name: string) => (exported.columns[name] ?? []).some((owner) => owner === '*' || owner === element);
  const isLeftOut = (name: string) =>
    exported.notProperties.includes(name) ||
    drop.includes(name) ||
    isColumn(name) ||
    (name === 'Name' && !exported.named.includes(element));
  return [...new Set([...listed, ...add])].filter((name) => !isLeftOut(name));
}
const nameOf = ({ index, element }: MatrixEntry) => `${index}/${element}`;

function checkElement(
  element: string,
  { add = [], triggers = [] }: ExportedElement,
  properties: Map<string, unknown>,
  triggerNames: Set<string>,
) {
  for (const name of add.filter((added) => !properties.has(added) && !(added in exported.onlyInExports))) {
    reportProblem(`exported.json: ${element}: no property ${name}`);
  }
  const isKnownTrigger = (name: string) =>
    name === 'OnRun' || triggerNames.has(name.replace(/^\w+::/, '').toLowerCase());
  for (const name of triggers.filter((trigger) => !isKnownTrigger(trigger))) {
    reportProblem(`exported.json: ${element}: the help has no trigger ${name}`);
  }
}
