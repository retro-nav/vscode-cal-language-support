import { type Binding, type Bound, type Label, type Meaning, unproven } from '@cal/core';
import { type HoverContext, PARTLY_KNOWN, describe, missingObject, shortName } from './hover-names.ts';
import { calBlock, documentationLink, escapeMarkdown, listValues } from './markdown.ts';

export type { HoverContext } from './hover-names.ts';

/** The text of a hover, or nothing when there is nothing to say. */
export function hoverText(binding: Binding, about: HoverContext): string | undefined {
  const parts = describe(binding, about);
  if (!parts) {
    return undefined;
  }
  const why = reasonText(binding);
  if (why && !binding.declares) {
    parts.splice(1, 0, why);
  }
  if (binding.hides) {
    parts.push(hiddenText(binding, binding.hides));
  }
  if (binding.unsure) {
    parts.push(unsureText(binding.unsure, about));
  }
  if (!about.complete) {
    parts.push('*The workspace has not been read completely, so something may be missing here.*');
  }
  return parts.join('\n\n');
}

function unsureText(unseen: Meaning, about: HoverContext): string {
  if (unseen.is === 'unknown' && unseen.why === 'rule') {
    return 'Another record around this code has this name too. Whether that one counts here is not proven.';
  }
  const why =
    unseen.is === 'unknown' && unseen.why === 'text'
      ? PARTLY_KNOWN
      : missingObject(unseen.is === 'unknown' ? unseen.missing : undefined, about);
  return `${why} It comes first here, so this name could also mean something of it.`;
}

/** Why the name means this and not something else (F-HOV-4). */
function reasonText({ reason, meaning }: Bound): string | undefined {
  if (meaning.is === 'unknown' || meaning.is === 'no member' || meaning.is === 'word') {
    return undefined;
  }
  if (reason === 'with') {
    return 'Found through the `WITH` around it.';
  }
  if (reason === 'implicit record') {
    return meaning.is === 'column' ? undefined : 'Found through the record that needs no name here.';
  }
  if (reason === 'argument' && meaning.is === 'field') {
    return 'This argument is the field itself, not its value: it is looked up in the record before the dot.';
  }
  return undefined;
}

function hiddenText(binding: Binding, hidden: Bound): string {
  const what = shortName(hidden.meaning);
  return unproven(binding)
    ? `There is also ${what}. We take the one above, but which of the two NAV uses is not proven.`
    : `Hides ${what}.`;
}

type TriggerLabel = Extract<Label, { is: 'trigger' }>;

/** Properties, triggers and attributes: what they are for and what they take (F-HOV-6). */
export function labelHover(label: Label): string {
  switch (label.is) {
    case 'attribute':
      return [calBlock(`[${label.name}]`), label.text].join('\n\n');
    case 'trigger':
      return triggerText(label);
    case 'property':
      return propertyText(label.property, label.values);
  }
}

function triggerText({ name, trigger: { params, docs } }: TriggerLabel): string {
  const parameters = params?.map(
    ({ byRef, name: parameter, type }) => `${byRef ? 'VAR ' : ''}${parameter}${type ? ` : ${type}` : ''}`,
  );
  const parts = [
    calBlock(parameters?.length ? `${name}(${parameters.join('; ')})` : name),
    'Trigger: the platform calls it.',
  ];
  if (docs) {
    parts.push(documentationLink(docs));
  }
  return parts.join('\n\n');
}

export function propertyText(
  { name, description, docs }: { name: string; description?: string; docs?: string },
  values: string[],
): string {
  const parts = [calBlock(name)];
  if (description) {
    parts.push(escapeMarkdown(description));
  }
  if (values.length) {
    parts.push(`Values: ${listValues(values)}`);
  }
  if (docs) {
    parts.push(documentationLink(docs));
  }
  return parts.join('\n\n');
}
