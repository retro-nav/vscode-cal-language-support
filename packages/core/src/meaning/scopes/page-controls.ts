import type { Placed } from '../../document/document.ts';
import type { NameDeclarer } from './name-declarer.ts';
import type { ObjectContext, SidesOfProperty } from './object-context.ts';
import { entriesOf, readEntry, referencedPage } from './object-sections.ts';
import { foldCase } from '../../platform/platform.ts';
import { type Type, UNKNOWN } from '../../platform/types.ts';

/** Notes the names of the controls of a page or request page, and what the links of its parts belong to. */
export function readControls(context: ObjectContext, declarer: NameDeclarer) {
  const { doc, sections, entries } = context;
  /** By the number of their control (PRP-034). */
  const parts = new Map<string, Type>();
  for (const section of [sections.get('CONTROLS'), context.requestPageSection('CONTROLS')]) {
    for (const place of entriesOf(section)) {
      const { columns, properties } = readEntry(doc, place);
      const name = properties.get('Name');
      const part = referencedPage(doc, properties.get('PagePartID'));
      if (name) {
        declareControl(context, declarer, { name, part });
      }
      if (part) {
        parts.set(columns[0], part);
        entries.set(place.start, { sides: sidesOfPart(context, part, providerOf(properties)) });
      }
    }
  }

  /** The other part that this one follows; it may stand further down. */
  function providerOf(properties: Map<string, Placed>): (() => Type | undefined) | undefined {
    const provider = properties.get('ProviderID');
    return provider && (() => parts.get(doc.slice(provider)));
  }
}

function sidesOfPart(
  context: ObjectContext,
  part: Type,
  provider: (() => Type | undefined) | undefined,
): SidesOfProperty {
  return (property) => {
    const { pageRecord } = context;
    if (!/^sub/i.test(property)) {
      return { left: pageRecord, right: pageRecord };
    }
    return { left: context.tableOf(part), right: provider ? context.tableOf(provider()) : pageRecord };
  };
}

function declareControl(
  context: ObjectContext,
  declarer: NameDeclarer,
  { name: place, part }: { name: Placed; part: Type | undefined },
) {
  const name = context.name(place);
  const partId = part && (part.id ?? context.object(part)?.id);
  context.controls.set(foldCase(name), { name, at: place.start, part: partId });
  declarer.declare(
    place,
    { is: 'control', name, at: place.start, type: UNKNOWN },
    partId === undefined ? UNKNOWN : { kind: 'Part', id: partId },
  );
}
