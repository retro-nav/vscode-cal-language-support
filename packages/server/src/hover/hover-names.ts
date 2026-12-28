import {
  type Binding,
  type CalDocument,
  type FieldDeclaration,
  type FunctionDeclaration,
  type Meaning,
  OBJECT_KINDS,
  type ObjectDeclaration,
  type Placed,
  type Type,
  type Variable,
  foldCase,
  formulaInWords,
  asWrittenInCode,
  differenceInWords,
  optionMembers,
  placeholderDifferences,
  textConstant,
  unquoted,
} from '@cal/core';
import { platformFunctionText } from './hover-platform.ts';
import { calBlock, escapeMarkdown, listOptions } from './markdown.ts';

/** What a hover needs to know besides the name. */
export interface HoverContext {
  doc: CalDocument;
  /** False while the workspace is being read, or after the user stopped it (Q-PER-5). */
  complete: boolean;
  /** The user says that every object is here (F-WSP-8). */
  whole: boolean;
  /** The object that a type names, if it is known. */
  find(type: Type): ObjectDeclaration | undefined;
}

type MeaningOf<Kind extends Meaning['is']> = Extract<Meaning, { is: Kind }>;

const SCOPES: Record<Variable['scope'], string> = {
  local: 'local variable',
  parameter: 'parameter',
  'return value': 'return value',
  global: 'global variable',
  'data item': 'data item',
  element: 'element',
  system: 'system variable',
};
/** A longer declaration of a function gets a line for each parameter. */
const MAX_LINE = 90;

const objectTitle = ({ type, id, name }: { type: string; id: number; name: string }) =>
  `${type.toLowerCase()} ${id} **${escapeMarkdown(name)}**`;

/** Tables of the platform have no source text, so they have no place either. */
const isOfPlatform = ({ at, packed }: ObjectDeclaration) => at < 0 && !packed;

/** The thing in a few words, for a sentence about another one. */
export function shortName(meaning: Meaning): string {
  switch (meaning.is) {
    case 'variable':
      return `the ${SCOPES[meaning.variable.scope]} \`${meaning.variable.name}\``;
    case 'field':
      return `the field \`${meaning.field.name}\` of ${objectTitle(meaning.table)}`;
    case 'function':
      return `the function \`${meaning.function.name}\` of ${objectTitle(meaning.object)}`;
    case 'platform function':
      return `the platform function \`${meaning.function.name}\``;
    case 'column':
    case 'control':
      return `the ${meaning.is} \`${meaning.name}\``;
    default:
      return 'something else of this name';
  }
}

/** The paragraphs about what a name means; undefined when there is nothing to say. */
export function describe(binding: Binding, about: HoverContext): string[] | undefined {
  const { meaning } = binding;
  switch (meaning.is) {
    case 'word':
      return undefined;
    case 'variable':
      return describeVariable(meaning.variable, about);
    case 'field':
      return describeField(meaning.field, meaning.table);
    case 'function':
      return [calBlock(...functionLines(meaning.function)), `Function of ${objectTitle(meaning.object)}`];
    case 'platform function':
      return platformFunctionText(meaning.function, meaning.owner);
    case 'option':
      return describeOption(meaning, binding.type.options);
    case 'object':
      return meaning.object
        ? describeObject(meaning.object)
        : [missingObject({ kind: meaning.type, id: meaning.id, object: meaning.name }, about)];
    case 'trigger event':
      return describeTriggerEvent(meaning);
    case 'column':
      return [calBlock(asWrittenInCode(meaning.name)), columnOwner(meaning)];
    case 'control':
      return [calBlock(asWrittenInCode(meaning.name)), 'Control of this page'];
    case 'unknown':
      return describeUnknown(meaning, about);
    case 'no member':
      return [`\`${nameAsWritten(binding, about)}\` is not known here: ${missingMemberText(meaning.of)}`];
  }
}

function describeVariable(variable: Variable, about: HoverContext): string[] {
  if (variable.constant) {
    return [calBlock(`${asWrittenInCode(variable.name)} : TextConst`), ...constantTexts(about.doc, variable.constant)];
  }
  const type = variable.written ?? typeAsWritten(variable.type);
  const parts = [
    calBlock(`${variable.byReference ? 'VAR ' : ''}${asWrittenInCode(variable.name)}${type ? ` : ${type}` : ''}`),
    scopeText(variable),
  ];
  const target = typeText(variable.type, about);
  if (target) {
    parts.push(target);
  }
  if (variable.type.temporary) {
    parts.push('Temporary: its records are only in memory.');
  }
  return parts;
}

function scopeText({ scope, byReference }: Variable): string {
  if (scope === 'parameter') {
    // A copy or the original: the usual surprise with records (DCL-003).
    return byReference
      ? 'Parameter by reference: changes reach the caller.'
      : 'Parameter by value: a copy, so changes are lost for the caller.';
  }
  if (scope === 'system') {
    return 'Provided by the platform.';
  }
  return `${SCOPES[scope][0].toUpperCase()}${SCOPES[scope].slice(1)}.`;
}

function typeAsWritten({ kind, id, object, temporary }: Type): string {
  if (kind === 'CurrPage') {
    return 'Page';
  }
  const prefix = temporary ? 'TEMPORARY ' : '';
  if (id !== undefined) {
    return `${prefix}${kind} ${id}`;
  }
  return `${prefix}${kind}${object ? ` "${object}"` : ''}`;
}

function typeText(type: Type, about: HoverContext): string | undefined {
  if (!type.id && !type.object) {
    return type.options?.some((option) => option.trim()) ? listOptions(type.options) : undefined;
  }
  const found = about.find(type);
  if (found) {
    return `${found.type} ${found.id} **${escapeMarkdown(found.name)}**`;
  }
  return OBJECT_KINDS[foldCase(type.kind)] ? missingObject(type, about) : undefined;
}

function constantTexts(doc: CalDocument, constant: Placed): string[] {
  const all = textConstant(doc, constant);
  const note = all.find((text) => text.language === '@@@');
  const lines = all
    .filter((text) => text !== note)
    .map(({ language, text }) => `${language ? `\`${language}\` ` : ''}${escapeMarkdown(text)}`);
  const parts = [lines.length ? lines.join('  \n') : 'Has no text.'];
  const differences = placeholderDifferences(doc, constant);
  parts.push(...differences.map((each) => `Unlike the original, \`${each.language}\` ${differenceInWords(each)}.`));
  if (note) {
    parts.push(`Note for translators: ${escapeMarkdown(note.text)}`);
  }
  return parts;
}

function describeField(field: FieldDeclaration, table: ObjectDeclaration): string[] {
  const parts = [
    calBlock(`${asWrittenInCode(field.name)} : ${field.type.trim()}`),
    `Field ${field.id} of ${objectTitle(table)}${isOfPlatform(table) ? ', a table of the platform' : ''}`,
  ];
  if (field.class && field.class !== 'Normal') {
    parts.push(fieldClassText(field.class));
  }
  if (field.formula) {
    const words = formulaInWords('CalcFormula', field.formula).map(escapeMarkdown);
    parts.push(...words, calBlock(`CalcFormula=${field.formula}`));
  }
  if (field.relation) {
    parts.push(...relationText(field.relation));
  }
  if (field.obsolete || table.obsolete) {
    parts.push(`${field.obsolete ? 'This field' : 'Its table'} is obsolete: ${field.obsolete ?? table.obsolete}.`);
  }
  parts.push(...captionText(field));
  if (field.options) {
    parts.push(listOptions(optionMembers(field.options)));
  }
  return parts;
}

function captionText({ caption, captionClass, name }: FieldDeclaration): string[] {
  if (captionClass) {
    return ['Its caption is made while the program runs (`CaptionClass`).'];
  }
  return caption && caption !== name ? [`Caption: ${escapeMarkdown(caption)}`] : [];
}

function fieldClassText(fieldClass: string): string {
  switch (fieldClass) {
    case 'FlowField':
      return 'FlowField: empty in code until `CALCFIELDS` or `SETAUTOCALCFIELDS` calculates it.';
    case 'FlowFilter':
      return 'FlowFilter: holds a filter for FlowFields, never a value.';
    default:
      return escapeMarkdown(fieldClass);
  }
}

function relationText(relation: string): string[] {
  const targets = formulaInWords('TableRelation', relation).map(escapeMarkdown);
  if (targets.length <= 1) {
    return targets.map((target) => `Relates to ${target}`);
  }
  return [`Relates to\n${targets.map((target) => `- ${target}`).join('\n')}`];
}

function functionLines({ local, name, parameters, returns }: FunctionDeclaration): string[] {
  const begin = `${local ? 'LOCAL ' : ''}PROCEDURE ${asWrittenInCode(name)}(`;
  const end = `)${returns ? ` : ${returns}` : ''}`;
  const written = parameters.map(
    (parameter) => `${parameter.byReference ? 'VAR ' : ''}${asWrittenInCode(parameter.name)} : ${parameter.type}`,
  );
  const line = `${begin}${written.join('; ')}${end}`;
  if (written.length <= 1 || line.length <= MAX_LINE) {
    return [line];
  }
  const last = written.length - 1;
  return [begin, ...written.map((parameter, i) => `  ${parameter}${i < last ? ';' : ''}`), end];
}

function describeOption({ name, ordinal }: MeaningOf<'option'>, options: string[] = []): string[] {
  const parts = [calBlock(`${name.trim() ? asWrittenInCode(name) : '" "'} = ${ordinal}`)];
  const all = options.length > 1 ? `\n\n${listOptions(options, ordinal)}` : '';
  parts.push(`Option ${ordinal}${all}`);
  return parts;
}

function describeObject(object: ObjectDeclaration): string[] {
  const parts = [calBlock(`${object.type} ${object.id} ${object.name}`)];
  if (object.obsolete) {
    parts.push(`Obsolete: ${object.obsolete}.`);
  }
  if (isOfPlatform(object)) {
    parts.push('A table of the platform. Exports do not contain it.');
  }
  const counts = [
    countOf(object.fields, 'field'),
    countOf(object.functions, 'function'),
    countOf(object.columns, 'column'),
  ].filter(Boolean);
  if (counts.length) {
    parts.push(counts.join(', '));
  }
  return parts;
}

const countOf = ({ length }: unknown[], what: string) => (length ? `${length} ${what}${length === 1 ? '' : 's'}` : '');

function describeTriggerEvent({ event, type }: MeaningOf<'trigger event'>): string[] {
  const parameters = event.params.map(({ byRef, name, type: written }) => `${byRef ? 'VAR ' : ''}${name} : ${written}`);
  return [
    calBlock(`${event.name}(${parameters.join('; ')})`),
    `Published by every ${type.toLowerCase()}, without any source text.`,
  ];
}

function columnOwner({ object, label }: MeaningOf<'column' | 'control'>): string {
  if (object) {
    return `Column of ${objectTitle(object)}`;
  }
  return label ? 'Label of this report' : 'Column of this report';
}

export const PARTLY_KNOWN =
  'What this belongs to exists twice in this workspace, or its text has errors, so not everything about it is known.';

function describeUnknown({ why, missing }: MeaningOf<'unknown'>, about: HoverContext): string[] | undefined {
  switch (why) {
    case 'table':
    case 'object':
      return [missingObject(missing, about)];
    case 'rule':
      return ['Which record this name belongs to here is not proven, so it is left open.'];
    case 'text':
      return [PARTLY_KNOWN];
    case 'type':
      return undefined;
  }
}

const nameAsWritten = ({ start, end }: Binding, { doc }: HoverContext) =>
  unquoted(doc.text.slice(start, end)).replaceAll('`', "'");

function missingMemberText(owner: string): string {
  if (owner === 'Record') {
    return 'the table has no field or function of this name.';
  }
  return owner ? `a ${owner} has nothing of this name.` : 'nothing of this name is declared.';
}

/** Why something cannot be explained: it lies outside, and that is no mistake (F-HOV-7, RES-004, OBJ-081). */
export function missingObject(type: Type | undefined, { whole, complete }: HoverContext): string {
  if (!type || (!type.id && !type.object)) {
    return 'What this belongs to is not known, because an object it depends on is not in this workspace.';
  }
  const kind = type.kind === 'Record' ? 'Table' : type.kind;
  const what = `${kind} ${type.id ?? `"${escapeMarkdown(type.object ?? '')}"`}`;
  return whole && complete
    ? `${what} does not exist in this workspace.`
    : `${what} is not in this workspace. It may exist in the database.`;
}
