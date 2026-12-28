import { exported, overrides, product, propertyTexts, sources } from './inputs.ts';
import { compact, sortBy } from './lists.ts';
import type { PropertyEntry } from './model.ts';
import { type Page, addressOf, bullets, firstLine, readPage, sectionText, tableRows } from './pages.ts';
import { reportProblem } from './problems.ts';

const LONGEST_VALUE = 32;
const YES_NO = ['Yes', 'No'];
/** `Yes if …; otherwise, No.` */
const YES_OR_NO = /(?:\*\*|\b)Yes(?:\*\*)?\s*(?:\(|\/|if|to)[\s\S]*\bNo\b/;

const sortProperties = (properties: PropertyEntry[]) =>
  sortBy(properties, ({ name, docs }) => `${name.toLowerCase()}\u0000${docs}`);

/** The name of a property in the property window. */
export const propertyNameOf = ({ slug, title }: Page): string =>
  overrides.propertyNames[slug] ??
  title
    .replace(/\s*\(.*\)$/, '')
    .replace(/ Property$/i, '')
    .trim();

/** The properties of the help, under the names that it uses. */
export function readProperties(): PropertyEntry[] {
  const unusedTexts = new Set(Object.keys(propertyTexts));
  const properties = sources.property
    .filter((slug) => !overrides.notProperties.includes(slug))
    .map((slug) => {
      const page = readPage(slug);
      const name = propertyNameOf(page);
      const textKey = [slug, name].find((key) => key in propertyTexts);
      if (textKey) {
        unusedTexts.delete(textKey);
      } else {
        reportProblem(`property-descriptions.json: nothing for ${name}`);
      }
      return compact({
        name,
        description: textKey && propertyTexts[textKey],
        appliesTo: overrides.propertyAppliesTo[slug] ?? appliesTo(page),
        values: valuesOf(page, name),
        docs: addressOf(slug),
      });
    });
  for (const key of unusedTexts) {
    reportProblem(`property-descriptions.json: no property ${key}`);
  }
  return sortProperties(properties);
}

/** All properties as exports write them, with those that only exports show. */
export function withExportNames(properties: PropertyEntry[]): PropertyEntry[] {
  const onlyInExports = Object.entries(exported.onlyInExports).map(([name, description]) =>
    compact({
      name,
      description,
      values: product.propertyValues[name] ?? exported.values[name],
      evidence: 'real exports; not in the help',
    }),
  );
  return sortProperties(
    [...properties, ...onlyInExports].map((property) => ({
      ...property,
      name: exported.spelling[property.name] ?? property.name,
    })),
  );
}

function appliesTo(page: Page): string[] {
  const text = sectionText(page, 'applies to');
  const listed = bullets(text);
  return listed.length ? listed : firstLine(text).flatMap((line) => line.replace(/\.$/, '').split(/,\s*(?:and )?/));
}

/** The product knows best, then real exports, then the help. */
function valuesOf(page: Page, name: string): string[] | undefined {
  if (page.slug in overrides.propertyValues) {
    return overrides.propertyValues[page.slug] ?? undefined;
  }
  return (
    product.propertyValues[name] ??
    exported.values[page.slug] ??
    exported.values[name] ??
    listedValues(page) ??
    (exported.yesNo.includes(name) || YES_OR_NO.test(valueText(page)) ? YES_NO : undefined)
  );
}
const valueText = (page: Page) => sectionText(page, 'property value', 'property values', 'values');

function listedValues(page: Page): string[] | undefined {
  const [head, ...rows] = tableRows(valueText(page));
  if (rows.length < 2 || !/^(value|option|property value|setting)s?$/i.test(head[0])) {
    return undefined;
  }
  const values = rows.map(([value]) => value.replace(/\s*\(default\)$/i, '').replace(/^"|"$/g, ''));
  const areNames = values.every((value) => value && value.length <= LONGEST_VALUE && !/[<>.]/.test(value));
  return areNames ? values : undefined;
}
