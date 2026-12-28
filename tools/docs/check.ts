// Checks the documentation: relative links and anchors, ID definitions and uses, and catalog counts.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const SKIP = new Set(['node_modules', '.git', '.cache', 'corpus', 'dist']);
const RULE =
  /(?:FMT|LEX|TYP|EXP|STM|DCL|OBJ|PRP|RES|SEM|OQ)-\d{2,3}|F-[A-Z]{3}(?:-\d+)?|F-(?:HL|NAV)-\d+|Q-[A-Z]{3}(?:-\d+)?/g;
const problems: string[] = [];

const files = (dir: string): string[] =>
  readdirSync(dir)
    .filter((n) => !SKIP.has(n))
    .flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.md') ? [p] : [];
    });
const slug = (h: string) =>
  h
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
const text = new Map(files('.').map((f) => [normalize(f), readFileSync(f, 'utf8')]));
const anchors = (f: string) => new Set([...text.get(f)!.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])));

const defined = new Map<string, string>();
for (const [file, body] of text) {
  for (const m of body.replace(/`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?|mailto):/.test(m[1])) {
      continue;
    }
    const [path, anchor] = m[1].split('#');
    const target = path ? normalize(join(dirname(file), path)) : file;
    if (!existsSync(target)) {
      problems.push(`${file}: broken link ${m[1]}`);
    } else if (anchor && text.has(target) && !anchors(target).has(anchor)) {
      problems.push(`${file}: no heading #${anchor} in ${target}`);
    }
  }
  if (!/^(docs\/language|specs)\//.test(file)) {
    continue;
  }
  for (const m of body.matchAll(new RegExp(`(?:^\\| |^- |^|\\. |\\s)\\*\\*(${RULE.source})\\*\\*`, 'gm'))) {
    if (/^\*\*(Requirements|Rules)/.test(body.slice(body.lastIndexOf('\n', m.index) + 1))) {
      continue;
    }
    if (defined.has(m[1])) {
      problems.push(`${file}: ${m[1]} already defined in ${defined.get(m[1])}`);
    } else {
      defined.set(m[1], file);
    }
  }
}
const ids = [...defined.keys()];
for (const [file, body] of text) {
  for (const [id] of body.matchAll(RULE)) {
    if (!defined.has(id) && !ids.some((d) => d.startsWith(`${id}-`))) {
      problems.push(`${file}: ${id} is not defined`);
    }
  }
}

for (const m of text.get('catalog/README.md')!.matchAll(/^\| `([\w-]+\.json)` \| (\d+) \|/gm)) {
  const { items } = JSON.parse(readFileSync(join('catalog', m[1]), 'utf8'));
  if (items.length !== Number(m[2])) {
    problems.push(`catalog/README.md: ${m[1]} has ${items.length} items, not ${m[2]}`);
  }
}

console.log(`${text.size} documents, ${defined.size} IDs`);
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
