// D7: in real files, renames variables, functions and fields and binds the result again. Every use must still be found, and the way back must
// give the same bytes (FMT-060). Prints numbers, and with NAMES=1 what went wrong. Folders are arguments.
import { corpusTexts, count, workspaceOf } from './corpus.ts';
import {
  type Binding,
  CalDocument,
  type Edit,
  Meanings,
  type NewName,
  type ObjectDeclaration,
  type TextRange,
  type Workspace,
  applyEdits,
  declarations,
  identity,
  isShared,
  looksLikeCal,
  renameEdits,
  renameTarget,
} from '../src/index.ts';

/** One name that needs quotes in code and one that needs none; no real file has either. */
const NEW_NAMES = ['Zz (New).', 'Zzyx'];
/** Of the things to rename, one of so many is taken; for a quick look. */
const ONE_OF = Number(process.env.ONE_OF ?? 1);

interface Source {
  file: string;
  doc: CalDocument;
  declared: ObjectDeclaration[];
}
interface Target {
  binding: Binding;
  name: string;
  usesIn: Map<Source, TextRange[]>;
}

const sources: Source[] = [...corpusTexts(process.argv.slice(2))]
  .filter(({ text }) => looksLikeCal(text))
  .map(({ file, text }) => {
    const doc = new CalDocument(text);
    return { file, doc, declared: declarations(doc) };
  });
const workspace = workspaceOf(sources.flatMap(({ declared }) => declared));

interface NamedPlace {
  binding: Binding;
  source: Source;
  around: ObjectDeclaration;
}

function* namesInFiles(): Generator<NamedPlace> {
  for (const source of sources) {
    const meanings = new Meanings(source.doc, workspace);
    for (const { place, declared } of meanings.parts(0, source.doc.text.length)) {
      for (const binding of meanings.between(place.start, place.start + place.node.width)) {
        yield { binding, source, around: declared };
      }
    }
  }
}

/** What can be renamed, with its places in all files. */
function findTargets(): Target[] {
  const targets = new Map<string, Target>();
  const uses = new Map<string, Map<Source, TextRange[]>>();
  for (const { binding, source, around } of namesInFiles()) {
    const key = keyOf(binding, source);
    if (key === undefined) {
      continue;
    }
    const usesIn = uses.get(key) ?? new Map<Source, TextRange[]>();
    uses.set(key, usesIn.set(source, [...(usesIn.get(source) ?? []), binding]));
    const name = newTargetName(binding, around);
    if (name) {
      targets.set(key, { binding, name, usesIn });
    }
  }
  return [...targets.values()];
}

/** The name of what is declared here, if it can be renamed. */
function newTargetName(binding: Binding, around: ObjectDeclaration): string | undefined {
  if (!binding.declares || isOwnerDoubled(binding)) {
    return undefined;
  }
  const target = renameTarget(binding, around);
  return 'name' in target ? target.name : undefined;
}

function keyOf(binding: Binding, { file }: Source): string | undefined {
  const known = identity(binding);
  if (typeof known !== 'string') {
    return undefined;
  }
  return isShared(binding) ? known : `${file} ${known}`;
}

function isOwnerDoubled({ meaning }: Binding): boolean {
  switch (meaning.is) {
    case 'field':
      return workspace.isDoubled?.(meaning.table) === true;
    case 'function':
      return workspace.isDoubled?.(meaning.object) === true;
    default:
      return false;
  }
}

const edited = (doc: CalDocument, edits: Edit[]) => new CalDocument(applyEdits(doc.text, edits.toReversed()));

/** The workspace with the objects of the changed texts. */
function changedWorkspace(changed: Map<Source, CalDocument>): Workspace {
  const objects = new Map(
    [...changed.values()].flatMap((doc) => declarations(doc)).map((object) => [`${object.type} ${object.id}`, object]),
  );
  const now = (object: ObjectDeclaration | undefined) =>
    object && (objects.get(`${object.type} ${object.id}`) ?? object);
  return {
    object: (type, id) => now(workspace.object(type, id)),
    named: (type, name) => now(workspace.named(type, name)),
    isDoubled: workspace.isDoubled,
  };
}

/** The places of the thing after its rename: they are those that spell the new name, because nothing else has it. */
function placesAfter(doc: CalDocument, { binding }: Target, { to }: NewName, now: Workspace): Binding[] {
  const found = [...new Meanings(doc, now).spelled([to.toLowerCase()])].flat();
  return found.filter(({ meaning }) => meaning.is === binding.meaning.is);
}

function problemOf(target: Target, to: string): string | undefined {
  const there: NewName = { from: target.name, to };
  const changed = new Map<Source, CalDocument>();
  const expected = new Map<Source, number>();
  for (const [source, uses] of target.usesIn) {
    const edits = renameEdits(source.doc, uses, there);
    const names = edits.filter(({ text }) => text.includes(to));
    expected.set(source, names.length);
    changed.set(source, edited(source.doc, edits));
  }
  const now = changedWorkspace(changed);
  for (const [source, doc] of changed) {
    const places = placesAfter(doc, target, there, now);
    if (places.length !== expected.get(source)) {
      return `${source.file}: ${expected.get(source)} uses of ${target.name} became ${places.length}`;
    }
    const back = edited(doc, renameEdits(doc, places, { from: to, to: target.name }));
    // A rename gives every use the spelling of the declaration, so the original is written that way too.
    const uses = target.usesIn.get(source) ?? [];
    const original = edited(source.doc, renameEdits(source.doc, uses, { from: target.name, to: target.name }));
    if (back.text !== original.text) {
      return `${source.file}: ${target.name} does not come back`;
    }
  }
  return undefined;
}

const targets = findTargets().filter((_, i) => i % ONE_OF === 0);
const kinds = new Map<string, number>();
let places = 0;
const wrong: string[] = [];
for (const [i, target] of targets.entries()) {
  const problem = problemOf(target, NEW_NAMES[i % NEW_NAMES.length]);
  if (problem) {
    wrong.push(problem);
  }
  count(kinds, target.binding.meaning.is);
  places += [...target.usesIn.values()].flat().length;
}
if (process.env.NAMES) {
  console.log(wrong.join('\n'));
}
console.log(
  JSON.stringify({
    files: sources.length,
    renamed: targets.length,
    ...Object.fromEntries(kinds),
    places,
    wrong: wrong.length,
  }),
);
process.exit(targets.length && !wrong.length ? 0 : 1);
