import {
  type Binding,
  CalDocument,
  type Edit,
  Lines,
  type NewName,
  type RenameTarget,
  applyEdits,
  encode,
  foldCase,
  identifier,
  identity,
  isShared,
  problemOfNewName,
  renameEdits,
  renameTarget,
  unquoted,
} from '@cal/core';
import type { CancellationToken } from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
import { longWork } from '../session/progress.ts';
import { MAX_WAIT_MS, type Session } from '../session/session.ts';
import { LARGE_FILE_BYTES } from '../workspace/disk.ts';
import { fileOf } from '../workspace/index.ts';
import { readSource } from '../workspace/source.ts';
import { locationOf } from './location.ts';
import { firstRenamedColumn } from './query-columns.ts';
import { RenamedIndex } from './renamed-index.ts';
import { type SpelledName, firstDifference, movedMeaning, rangeOf, spelledNamesIn } from './spelled-names.ts';
import { sourceAround } from './source-of.ts';
import { type SearchControl, type SearchedIndex, findUsesInFiles } from './uses.ts';
import { filesInOrder } from './workspace-search.ts';

/** Why a rename is refused, in words for the user. */
export class RenameRefused extends Error {}

export interface FileEdits {
  file: string;
  /** Undefined for a file that is not open. */
  document?: OpenDocument;
  lines: Lines;
  edits: Edit[];
}
export interface Renamed extends NewName {
  files: FileEdits[];
  /** So many places spell the old name, and nobody knows what they mean. They stay. */
  unknown: number;
  /** So many places that change might have meant something else before (OQ-14). */
  doubtful: number;
  /** Files with syntax errors that hold the old name, but no place that is known to mean this. */
  damaged: string[];
}
interface Question {
  document: OpenDocument;
  name: Binding;
  to: string;
  token: CancellationToken;
}

/** What stands under the cursor, if it can be renamed at all. */
export function targetOf(session: Session, document: OpenDocument, name: Binding): RenameTarget {
  const target = renameTarget(name, session.objectAt(document, name.start));
  if ('refusal' in target) {
    throw new RenameRefused(target.refusal);
  }
  return target;
}

/**
 * Renames one thing wherever it is used (F-REF-1). The places are found with the same binding as references (Q-COR-5). Then the names in
 * the changed texts are bound again: if any place that spells the old or the new name would mean something else, nothing is changed.
 */
export async function rename(session: Session, question: Question): Promise<Renamed> {
  const { document, name, to } = question;
  const { name: from, longest } = targetOf(session, document, name);
  const problem = problemOfNewName(to, longest);
  if (problem) {
    throw new RenameRefused(problem);
  }
  await requireWholeWorkspace(session, name);
  refuseDoubled(session, name);
  refuseTaken(name, to);
  refuseTakenByGlobal(session, question);
  await refuseSharedWithFunction(session, question);
  return new Rename(session, question, { from, to }).run();
}

async function requireWholeWorkspace(session: Session, name: Binding) {
  const { index } = session;
  const hasFolder = session.localFolders().length > 0;
  if (!(await index.ready(MAX_WAIT_MS)) && hasFolder) {
    throw new RenameRefused('The workspace has not been read completely. Try again when that is done.');
  }
  if (!isShared(name)) {
    return;
  }
  if (!hasFolder) {
    throw new RenameRefused('Other objects may use this name. Open the folder with all objects first.');
  }
  const { failed } = index.status;
  if (failed) {
    throw new RenameRefused(`${countFiles(failed)} could not be read, and may use this name.`);
  }
}
const countFiles = (count: number) => (count === 1 ? 'One file' : `${count} files`);

function ownerOf({ meaning }: Binding) {
  switch (meaning.is) {
    case 'field':
      return { owner: meaning.table, siblings: meaning.table.fields, own: meaning.field.name };
    case 'function':
      return { owner: meaning.object, siblings: meaning.object.functions, own: meaning.function.name };
    default:
      return undefined;
  }
}

function refuseDoubled({ index }: Session, name: Binding) {
  const owner = ownerOf(name)?.owner;
  if (owner && index.isDoubled(owner)) {
    throw new RenameRefused(
      `More than one file has ${owner.type} ${owner.id}, so it is not certain which one is meant.`,
    );
  }
}

function refuseTaken(name: Binding, to: string) {
  const { owner, siblings = [], own = '' } = ownerOf(name) ?? {};
  const isTaken = siblings.some((other) => foldCase(other.name) === foldCase(to));
  if (owner && isTaken && foldCase(own) !== foldCase(to)) {
    throw new RenameRefused(`${owner.type} ${owner.id} already has '${to}'.`);
  }
}

/** Data items and elements are names of the whole object too, although no `VAR` declares them (RES-015). */
function refuseTakenByGlobal({ index }: Session, { document, name, to }: Question) {
  const { meaning } = name;
  if (meaning.is !== 'variable' || meaning.variable.scope !== 'global') {
    return;
  }
  const other = document.meanings(index).globalNamed(to, name.start);
  if (other && other.at !== meaning.variable.at) {
    throw new RenameRefused(`'${to}' is already declared in this object.`);
  }
}

/** Nobody has shown that a function and a variable of the whole object can have the same name (OQ-24). */
async function refuseSharedWithFunction(session: Session, { document, name, to }: Question) {
  const { meaning } = name;
  let isTaken = false;
  if (meaning.is === 'variable' && meaning.variable.scope === 'global') {
    const functions = session.objectAt(document, name.start)?.functions ?? [];
    isTaken = functions.some((routine) => foldCase(routine.name) === foldCase(to));
  } else if (meaning.is === 'function') {
    const { type, id } = meaning.object;
    for (const { file, object } of session.index.objects(type, id)) {
      const place = locationOf({ file }, object).range.start;
      const source = await sourceAround(session, file, place.line);
      isTaken ||= source?.meanings.globalNamed(to, source.offset(place)) !== undefined;
    }
  }
  if (isTaken) {
    throw new RenameRefused(`'${to}' is already the name of a function or variable in this object.`);
  }
}

const nameOfFile = (file: string) => file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);

interface Spelled {
  names: SpelledName[];
  isDamaged: boolean;
}

class Rename {
  private readonly session: Session;
  private readonly question: Question;
  private readonly newName: NewName;
  private readonly wanted: unknown;
  private readonly documents: Map<string, OpenDocument>;
  /** The open texts as they were at the beginning. */
  private readonly open: Map<string, string>;

  constructor(session: Session, question: Question, newName: NewName) {
    this.session = session;
    this.question = question;
    this.newName = newName;
    this.wanted = identity(question.name);
    this.documents = filesInOrder(session, question.document);
    this.open = new Map([...this.documents].map(([file, { doc }]) => [file, doc.text]));
  }

  async run(): Promise<Renamed> {
    const { index } = this.session;
    const { document, name } = this.question;
    const only = isShared(name) ? undefined : new Set([fileOf(document.uri)]);
    const before = await this.search(index, this.open, only);
    const files: FileEdits[] = [];
    const texts = new Map(this.open);
    const changedTexts = new Map<string, string>();
    for (const [file, { names, isDamaged }] of before) {
      const uses = names.filter(({ means }) => means === this.wanted);
      if (uses.length) {
        if (isDamaged && !this.isInSoundFunction()) {
          throw new RenameRefused(`${nameOfFile(file)} uses this name and has syntax errors. Correct them first.`);
        }
        const { edits, text, lines } = this.edit(file, uses);
        files.push({ file, document: this.documents.get(file), lines, edits });
        texts.set(file, text);
        changedTexts.set(file, text);
      }
    }
    const after = await this.search(new RenamedIndex(index, changedTexts), texts, new Set(before.keys()));
    this.requireSameMeanings(before, after, files);
    const names = [...before.values()].flatMap((spelled) => spelled.names);
    return {
      ...this.newName,
      files,
      unknown: this.countUnknown(names),
      doubtful: this.countDoubtful(names),
      damaged: [...before]
        .filter(([file, { isDamaged }]) => isDamaged && !changedTexts.has(file))
        .map(([file]) => nameOfFile(file)),
    };
  }

  /** What only one function knows is not touched by errors in others. */
  private isInSoundFunction(): boolean {
    const { document, name } = this.question;
    const { meaning } = name;
    if (meaning.is !== 'variable' || meaning.variable.scope === 'global') {
      return false;
    }
    const [part] = document.meanings(this.session.index).parts(name.start, name.end);
    const routine = part?.units.routines.find(
      ({ place }) => place.start <= name.start && name.end <= place.start + place.node.width,
    );
    return routine !== undefined && !routine.place.node.hasProblem;
  }

  /** Every place that spells the old name or the new one, by file. */
  private async search(
    index: SearchedIndex,
    open: Map<string, string>,
    only: ReadonlySet<string> | undefined,
  ): Promise<Map<string, Spelled>> {
    const { from, to } = this.newName;
    // A column of a query takes its name from the field (OBJ-053).
    const words = new Set([from, to, identifier(from), identifier(to)].filter(Boolean).map(foldCase));
    const { control, done } = this.startProgress();
    const { uses, failed } = await findUsesInFiles(
      index,
      this.session.programs.seeker,
      { words: [...words], open, only },
      control,
    ).finally(done);
    if (control.stopped()) {
      throw new RenameRefused('The search was stopped, so nothing is renamed.');
    }
    if (failed) {
      throw new RenameRefused(`${countFiles(failed)} could not be read, and may use this name.`);
    }
    return new Map(
      uses.map((found) => [found.file, { names: spelledNamesIn(found), isDamaged: found.isDamaged === true }]),
    );
  }

  private startProgress(): { control: SearchControl; done: () => void } {
    const { connection, support, patience } = this.session;
    const { token } = this.question;
    const progress = longWork(connection, 'Looking for uses', support.progress, patience);
    return {
      control: { stopped: () => token.isCancellationRequested || progress.stopped(), progress: progress.report },
      done: progress.done,
    };
  }

  private edit(file: string, uses: SpelledName[]) {
    const text = this.open.get(file) ?? this.readClosed(file);
    const lines = new Lines(text);
    const places = uses.map((use) => rangeOf(use, lines));
    const doc = new CalDocument(text);
    const edits = renameEdits(doc, places, this.newName);
    const changed = applyEdits(text, edits.toReversed());
    const column = firstRenamedColumn(doc, new CalDocument(changed));
    if (column) {
      throw new RenameRefused(
        `Query ${column.query} calls its column '${column.from}' after this field, and would call it '${column.to}'. Give the column a name of its own first.`,
      );
    }
    return { edits, lines, text: changed };
  }

  private readClosed(file: string): string {
    const { index } = this.session;
    if (index.size(file) >= LARGE_FILE_BYTES) {
      throw new RenameRefused(`${file} is too large to be changed by the editor. Export its objects to smaller files.`);
    }
    const { text, encoding } = readSource(file, index.codePage);
    const { to } = this.newName;
    const encoded = encode(to, encoding);
    if ('missing' in encoded) {
      throw new RenameRefused(`${file} is written in ${encoding}, which has no ${encoded.missing.join(' ')}.`);
    }
    return text;
  }

  private requireSameMeanings(before: Map<string, Spelled>, after: Map<string, Spelled>, files: FileEdits[]) {
    const editsOf = new Map(files.map(({ file, edits }) => [file, edits]));
    for (const [file, { names }] of before) {
      const renamed = (means: string) => movedMeaning(this.inNewWords(means), editsOf.get(file) ?? []);
      const different = firstDifference(names, after.get(file)?.names ?? [], renamed);
      if (different) {
        throw new RenameRefused(this.describeDifference(file, different));
      }
    }
  }

  /** A function is known by its name, everything else by its number or its place. */
  private inNewWords(means: string): string {
    const { meaning } = this.question.name;
    return meaning.is === 'function' && means === this.wanted
      ? `${identity({ ...this.question.name, meaning: { ...meaning, function: { ...meaning.function, name: this.newName.to } } })}`
      : means;
  }

  private describeDifference(file: string, { line, written, isRepeated }: SpelledName): string {
    const { to } = this.newName;
    const place = `${nameOfFile(file)}, line ${line + 1}`;
    return isRepeated
      ? `'${to}' is already declared in the same place (${place}).`
      : `With the name '${to}', ${written} in ${place} could mean something else.`;
  }

  private countUnknown(names: SpelledName[]): number {
    const old = foldCase(this.newName.from);
    const isUnknown = (means: string) => means === 'unknown' || means === 'no member';
    return names.filter(({ means, written }) => isUnknown(means) && foldCase(unquoted(written)) === old).length;
  }
  private countDoubtful(names: SpelledName[]): number {
    return names.filter(({ means, isUnproven }) => means === this.wanted && isUnproven).length;
  }
}
