// Checks the conformance cases: naming, files, open questions, coverage; and that no C/AL was copied from NAV or CRONUS.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const CASES = 'conformance', RULES = 'docs/language', PRODUCT = '.cache/nav2018-product', PUBLIC = 'corpus/cal-open-library';
const RUN = 3; // this many equal lines in a row count as copied
const problems: string[] = [];

const folders = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
const files = (dir: string, skip = new Set<string>()): string[] => readdirSync(dir, { withFileTypes: true })
  .filter(e => !skip.has(e.name)).flatMap(e => e.isDirectory() ? files(join(dir, e.name), skip) : [join(dir, e.name)]);

// Each rule's text runs from its ID to the next one.
const rules = new Map<string, string>();
for (const f of readdirSync(RULES).filter(n => /^\d\d-/.test(n))) {
  const parts = readFileSync(join(RULES, f), 'utf8').split(/\*\*((?:FMT|LEX|TYP|EXP|STM|DCL|OBJ|PRP|RES|SEM)-\d+)\*\*/);
  for (let i = 1; i < parts.length; i += 2) rules.set(parts[i], parts[i + 1]);
}
const questions = readFileSync(join(RULES, 'open-questions.md'), 'utf8').split('## Settled');
const open = new Set([...questions[0].matchAll(/^\| \*\*(OQ-\d+)\*\*/gm)].map(m => m[1]));

const covered = new Set<string>();
let count = 0;
for (const prefix of folders(CASES)) for (const name of folders(join(CASES, prefix))) {
  const dir = join(CASES, prefix, name);
  const rule = /^([A-Z]{3}-\d+)-[a-z0-9]+(?:-[a-z0-9]+)*$/.exec(name)?.[1];
  count++;
  if (!rule) { problems.push(`${dir}: name is not <rule>-<short-name>`); continue; }
  if (!rule.startsWith(`${prefix}-`)) problems.push(`${dir}: belongs in ${rule.slice(0, 3)}`);
  if (!rules.has(rule)) { problems.push(`${dir}: ${rule} is not defined`); continue; }
  covered.add(rule);
  if (!existsSync(join(dir, 'input.txt'))) problems.push(`${dir}: no input.txt`);
  let expected: { assumes?: string };
  try { expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')); }
  catch (e) { problems.push(`${dir}: expected.json: ${(e as Error).message}`); continue; }
  const { assumes } = expected;
  if (assumes && !open.has(assumes)) problems.push(`${dir}: assumes ${assumes}, which is not an open question; check the case against the answer`);
  // A rule can be proven in part. Only the author knows which part a case shows, so then it is a reminder.
  const text = rules.get(rule)!, needs = [...text.matchAll(/OQ-\d+/g)].map(m => m[0]).filter(q => open.has(q));
  if (!assumes && needs.length && text.includes('[OPEN]')) {
    if (/\[(?:MS|PRODUCT|CORPUS|OBS)\]/.test(text)) console.log(`note: ${dir}: if this shows the open part of ${rule}, add "assumes": "${needs[0]}"`);
    else problems.push(`${dir}: ${rule} is open; add "assumes": "${needs[0]}"`);
  }
}

// A milestone proves every rule it names, or says which of them wait and why.
const SPEC = 'specs/001-syntax.md', inScope = (r: string) => /^(?:FMT|LEX|STM|DCL|PRP)-/.test(r) || (r.startsWith('EXP-') && Number(r.slice(4)) <= 12);
const waiting = new Set([...(readFileSync(SPEC, 'utf8').split('## Rules that wait')[1]?.split('\n## ')[0] ?? '').matchAll(/^\| ([A-Z]{3}-\d+) \|/gm)].map(m => m[1]));
const scope = [...rules.keys()].filter(inScope);
for (const r of scope) if (!covered.has(r) && !waiting.has(r)) problems.push(`${r}: in the scope of ${SPEC}, but it has no case and does not wait for a later milestone`);
for (const r of waiting) if (covered.has(r) || !rules.has(r)) problems.push(`${SPEC}: ${r} waits, but ${rules.has(r) ? 'it has a case' : 'it is not defined'}`);
console.log(`${SPEC}: ${scope.length} rules in scope, ${scope.length - waiting.size} with a case, ${waiting.size} wait`);

const planned = new Set([...readFileSync(join(CASES, 'README.md'), 'utf8').matchAll(/^\| ([A-Z]{3}-\d+) \|/gm)].map(m => m[1]).filter(r => rules.has(r)));
const missing = [...planned].filter(r => !covered.has(r));
console.log(`${count} cases for ${covered.size} of ${rules.size} rules; ${planned.size - missing.length} of ${planned.size} planned rules covered`);
if (missing.length) console.log(`planned, no case yet: ${missing.join(' ')}`);

// Copied code: the same run of lines, ignoring spaces, blank lines and lines that say nothing.
const runs = (path: string) => {
  const lines = readFileSync(path, 'latin1').split(/\r\n|\n|\r/)
    .map((l, i) => ({ text: l.replace(/\s+/g, ' ').trim(), line: i + 1 }))
    .filter(l => l.text.length >= 8 && !/^(\/\/|OBJECT-PROPERTIES|PROPERTIES|CONTROLS|FIELDGROUPS|OnRun=BEGIN)/.test(l.text));
  return lines.slice(0, Math.max(0, lines.length - RUN + 1)).map((l, i) => ({ line: l.line, key: lines.slice(i, i + RUN).map(x => x.text).join('\n') }));
};
if (!existsSync(join(PRODUCT, 'database/objects'))) console.log('SKIPPED: copied code, because the NAV data is not here (tools/product/README.md)');
else {
  const ours = new Map<string, string>();
  for (const f of files('.', new Set(['.git', '.cache', 'corpus', 'samples', 'node_modules', 'dist', 'out', 'catalog', 'LICENSE'])))
    if (/^\.(txt|cal|md|json|ts)$/i.test(extname(f))) for (const r of runs(f)) ours.set(r.key, `${f}:${r.line}`);
  // Microsoft published this part itself, under the MIT licence.
  if (existsSync(PUBLIC)) for (const f of files(PUBLIC)) for (const r of runs(f)) ours.delete(r.key);
  const product = [...files(join(PRODUCT, 'database/objects')).filter(f => f.endsWith('.code')), ...files(join(PRODUCT, 'exports'))];
  for (const f of product) for (const r of runs(f)) {
    const where = ours.get(r.key);
    if (where) problems.push(`${where}: ${RUN} lines equal to ${basename(f)}:${r.line}; must not be published`);
  }
  console.log(`compared with ${product.length} NAV and CRONUS files`);
}

if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
