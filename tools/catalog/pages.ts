import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/';
const CACHE = '.cache/nav2018-docs';

/** One topic of the help. */
export interface Page {
  slug: string;
  title: string;
  body: string;
  /** Text by heading, in lower case. */
  sections: Map<string, string>;
}

export const addressOf = (slug: string): string => BASE + slug;

export function readPage(slug: string): Page {
  const file = join(CACHE, `${slug}.md`);
  if (!existsSync(file)) {
    throw new Error(`missing ${file}: run catalog-fetch first`);
  }
  const body = readFileSync(file, 'utf8')
    .replace(/\r/g, '')
    .replace(/^---\n[\s\S]*?\n---\n/, '');
  const title = decode(/^# (.*)$/m.exec(body)?.[1] ?? '')
    .replace(/ - Dynamics NAV$/, '')
    .trim();
  return { slug, title, body, sections: sectionsOf(body) };
}

function sectionsOf(body: string): Map<string, string> {
  const sections = new Map<string, string>();
  let name = '';
  for (const line of body.split('\n')) {
    const heading = /^#{2,4} (.*?)\s*$/.exec(line);
    if (heading) {
      name = heading[1].toLowerCase();
      sections.set(name, sections.get(name) ?? '');
    } else if (name) {
      sections.set(name, `${sections.get(name)}${line}\n`);
    }
  }
  return sections;
}

export function decode(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\\([_*\\[\]|])/g, '$1')
    .replace(/\u00a0/g, ' ');
}

/** Without links, emphasis and line breaks. */
export function plain(text: string): string {
  return decode(
    text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\*\*|\^/g, '')
      .replace(/(^|\W)\*(\S[^*]*)\*/g, '$1$2'),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first of these sections that the page has. */
export function sectionText({ sections }: Page, ...names: string[]): string {
  const name = names.find((candidate) => sections.has(candidate));
  return (name && sections.get(name)) ?? '';
}

/** The cells of a table, row by row. */
export function tableRows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => /^\s*\|.*\|\s*$/.test(line))
    .map((line) =>
      line
        .trim()
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map(plain),
    )
    .filter((row) => !row.every((cell) => /^-*$/.test(cell)));
}

export function bullets(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => /^\s*[-*] /.test(line))
    .map((line) => plain(line.replace(/^\s*[-*] /, '')).replace(/\.$/, ''))
    .filter(Boolean);
}

/** The first line that says something, as plain text: at most one. */
export const firstLine = (text: string): string[] => text.split('\n').map(plain).filter(Boolean).slice(0, 1);
