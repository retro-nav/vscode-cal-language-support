import elementCatalog from '../../../../catalog/elements.json' with { type: 'json' };
import imageCatalog from '../../../../catalog/images.json' with { type: 'json' };
import propertyCatalog from '../../../../catalog/properties.json' with { type: 'json' };
import { type PlatformTrigger, platformTrigger } from './platform.ts';
import { foldCase } from '../text/fold-case.ts';

export interface PlatformProperty {
  name: string;
  /** In our own words. */
  description?: string;
  appliesTo?: string[];
  values?: string[];
  docs?: string;
}
/** Something that has properties: `page/Field`, `key`, `codeunit`. */
export interface CatalogElement {
  element: string;
  properties: string[];
  triggers?: string[];
  /** The help topic of a property, where several share its name. */
  topics: Record<string, string>;
}

const propertiesByName = Map.groupBy(propertyCatalog.items as PlatformProperty[], (property) =>
  foldCase(property.name),
);
const elementsByName = new Map(
  (elementCatalog.items as unknown as CatalogElement[]).map((item) => [foldCase(item.element), item]),
);

export const catalogElement = (name: string): CatalogElement | undefined => elementsByName.get(foldCase(name));

/** What a property means on this element: some names mean several things. */
export function platformProperty(name: string, element = ''): PlatformProperty | undefined {
  const candidates = propertiesByName.get(foldCase(name));
  const topics = Object.entries(catalogElement(element)?.topics ?? {});
  const topic = topics.find(([property]) => foldCase(property) === foldCase(name))?.[1];
  return candidates?.find((property) => property.docs === topic) ?? candidates?.[0];
}

/** Properties that take `Yes` and `No` in tables, and an expression on the controls of a page (PRP-001). */
const CONDITIONS = new Set(['visible', 'enabled', 'editable', 'hidevalue', 'showmandatory', 'quickentry']);
const ELEMENTS_WITH_IMAGE = new Set(['page/Action', 'page/ActionGroup']);

export function valuesOf(name: string, element: string): string[] {
  if (element.startsWith('page/') && CONDITIONS.has(foldCase(name))) {
    return ['TRUE', 'FALSE'];
  }
  if (foldCase(name) === 'image') {
    return ELEMENTS_WITH_IMAGE.has(element) ? imageCatalog.items : [];
  }
  return platformProperty(name, element)?.values ?? [];
}

/** `XMLport` triggers carry their direction (FMT-033): `Import::OnAfterInsertRecord`. */
export const triggerOf = (name: string, element: string): PlatformTrigger | undefined =>
  platformTrigger(name.slice(name.lastIndexOf(':') + 1), element.startsWith('field/'));
