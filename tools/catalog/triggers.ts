import { overrides, sources } from './inputs.ts';
import { compact, sortBy } from './lists.ts';
import type { Parameter, TriggerEntry } from './model.ts';
import { type Page, addressOf, bullets, firstLine, readPage, sectionText } from './pages.ts';
import { readSignatures } from './signatures.ts';

export function readTriggers(): TriggerEntry[] {
  const triggers = sources.trigger
    .filter((slug) => !overrides.notTriggers.includes(slug))
    .map((slug) => {
      const page = readPage(slug);
      const signature = sectionText(page, 'syntax') ? readSignatures(page)[0] : undefined;
      return compact({
        name: page.title
          .replace(/\s*\([^)]*\)/, '')
          .replace(/ Trigger$/, '')
          .replace(/ -$/, '')
          .trim(),
        appliesTo: appliesTo(page),
        params: signature?.params,
        returns: signature?.returns,
        ...overrides.triggers[slug],
        docs: addressOf(slug),
      });
    });
  return sortBy(triggers, ({ name, docs }) => `${name}\u0000${docs}`);
}

function appliesTo(page: Page): string[] {
  const text = sectionText(page, 'applies to');
  const listed = bullets(text);
  if (listed.length) {
    return listed;
  }
  const line = firstLine(text).map((applies) => applies.replace(/\.$/, ''));
  const inTitle = /\(([^)]+)\)/.exec(page.title)?.[1];
  return line.length || !inTitle ? line : [inTitle];
}

export interface TriggerEventEntry {
  name: string;
  publisher: 'Page' | 'Table';
  params: Parameter[];
}
/** Events that tables and pages publish by themselves (DCL-043). The page lists those of tables first. */
export function readTriggerEvents(): TriggerEventEntry[] {
  const { body } = readPage('event-types');
  const pageEvents = body.indexOf('### Page Trigger Events');
  return [...body.matchAll(/^\| `(On\w+)\(([^`]*)\)` \|/gm)].map(({ 1: name, 2: parameters, index }) => ({
    name,
    publisher: pageEvents >= 0 && pageEvents <= index ? 'Page' : 'Table',
    params: parameters.split(/[,;]/).map(readEventParameter),
  }));
}
function readEventParameter(written: string): Parameter {
  const parts = /^\s*(VAR\s+)?(\w+)\s*:\s*(\w+)\s*$/i.exec(written);
  if (!parts) {
    throw new Error(`event-types: cannot read parameter "${written}"`);
  }
  const [, byReference, name, type] = parts;
  return compact({ name, type, byRef: byReference ? true : undefined });
}
