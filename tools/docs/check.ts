// Checks the documentation: relative links and anchors, ID definitions and uses, and catalog counts.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const SKIP = new Set(['node_modules', '.git', '.cache', 'corpus', 'dist']);
const CATALOG = 'catalog/README.md';
const ID =
  /(?:FMT|LEX|TYP|EXP|STM|DCL|OBJ|PRP|RES|SEM|OQ)-\d{2,3}|F-[A-Z]{3}(?:-\d+)?|F-(?:HL|NAV)-\d+|Q-[A-Z]{3}(?:-\d+)?/g;
/** An ID in bold, at the start of a line, a table row, a list item or a sentence. */
const DEFINITION = new RegExp(`(?:^\\| |^- |^|\\. |\\s)\\*\\*(${ID.source})\\*\\*`, 'gm');

function markdownFiles(folder: string): string[] {
  return readdirSync(folder)
    .filter((name) => !SKIP.has(name))
    .flatMap((name) => {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) {
        return markdownFiles(path);
      }
      return path.endsWith('.md') ? [path] : [];
    });
}

/** The anchor that GitHub gives a heading. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
const anchorsIn = (body: string) =>
  new Set([...body.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => anchorOf(heading)));

type Documents = Map<string, string>;

function linkProblems(documents: Documents, file: string, body: string): string[] {
  const links = [...body.replace(/`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)].map(([, link]) => link);
  return links
    .filter((link) => !/^(https?|mailto):/.test(link))
    .flatMap((link) => {
      const [path, anchor] = link.split('#');
      const target = path ? normalize(join(dirname(file), path)) : file;
      if (!existsSync(target)) {
        return [`${file}: broken link ${link}`];
      }
      const targetBody = documents.get(target);
      return anchor && targetBody !== undefined && !anchorsIn(targetBody).has(anchor)
        ? [`${file}: no heading #${anchor} in ${target}`]
        : [];
    });
}

/** The IDs that one document defines. Lists of requirements and rules only name them. */
function definitionsIn(body: string): string[] {
  return [...body.matchAll(DEFINITION)]
    .filter(({ index }) => !/^\*\*(Requirements|Rules)/.test(body.slice(body.lastIndexOf('\n', index) + 1)))
    .map(([, id]) => id);
}
function readDefinitions(documents: Documents): { defined: Map<string, string>; problems: string[] } {
  const defined = new Map<string, string>();
  const problems: string[] = [];
  for (const [file, body] of documents) {
    if (!/^(docs\/language|specs)\//.test(file)) {
      continue;
    }
    for (const id of definitionsIn(body)) {
      const other = defined.get(id);
      if (other) {
        problems.push(`${file}: ${id} already defined in ${other}`);
      } else {
        defined.set(id, file);
      }
    }
  }
  return { defined, problems };
}

/** `F-HOV` stands for all of its requirements. */
function undefinedIds(documents: Documents, defined: Map<string, string>): string[] {
  const ids = [...defined.keys()];
  const isKnown = (id: string) => defined.has(id) || ids.some((other) => other.startsWith(`${id}-`));
  return [...documents].flatMap(([file, body]) =>
    [...body.matchAll(ID)].filter(([id]) => !isKnown(id)).map(([id]) => `${file}: ${id} is not defined`),
  );
}

function catalogProblems(documents: Documents): string[] {
  const body = documents.get(CATALOG);
  if (body === undefined) {
    return [`${CATALOG} is missing`];
  }
  return [...body.matchAll(/^\| `([\w-]+\.json)` \| (\d+) \|/gm)].flatMap(([, name, count]) => {
    const { items }: { items: unknown[] } = JSON.parse(readFileSync(join('catalog', name), 'utf8'));
    return items.length === Number(count) ? [] : [`${CATALOG}: ${name} has ${items.length} items, not ${count}`];
  });
}

const documents: Documents = new Map(markdownFiles('.').map((file) => [normalize(file), readFileSync(file, 'utf8')]));
const { defined, problems } = readDefinitions(documents);
problems.unshift(...[...documents].flatMap(([file, body]) => linkProblems(documents, file, body)));
problems.push(...undefinedIds(documents, defined), ...catalogProblems(documents));

console.log(`${documents.size} documents, ${defined.size} IDs`);
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
