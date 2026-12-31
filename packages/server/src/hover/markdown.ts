import { type MarkupContent, MarkupKind } from 'vscode-languageserver/node';

/** More options or values than this are cut off. */
const MAX_LISTED = 40;

/** Names may hold any sign that Markdown takes for its own. */
export const escapeMarkdown = (text: string) =>
  text.replace(/[\\`*_{}[\]()<>#+!|~&-]/g, '\\$&').replace(/[\r\n]+/g, ' ');

export const calBlock = (...lines: string[]) => `\`\`\`cal\n${lines.join('\n').replaceAll('```', '` ` `')}\n\`\`\``;

export const documentationLink = (url: string) => `[Microsoft's documentation](${url})`;

/** With many options, those that end with the chosen one. */
export function listOptions(options: string[], chosen = -1): string {
  const first = chosen >= MAX_LISTED ? chosen - MAX_LISTED + 1 : 0;
  const end = first + MAX_LISTED;
  const shown = options.slice(first, end).map((option, i) => {
    const ordinal = first + i;
    const text = `${ordinal} ${escapeMarkdown(option.trim() || '(blank)')}`;
    return ordinal === chosen ? `**${text}**` : text;
  });
  return shown.join(' · ') + (options.length > end ? ' · …' : '');
}

export function listValues(values: string[]): string {
  const shown = values.slice(0, MAX_LISTED).map((value) => `\`${value}\``);
  return shown.join(' · ') + (values.length > MAX_LISTED ? ' · …' : '');
}

export const markdown = (value: string): MarkupContent => ({ kind: MarkupKind.Markdown, value });
