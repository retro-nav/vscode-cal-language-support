/** `Name [, VAR Value]`: the parameters as they are written; those in brackets may be left out. */
export function splitParameters(list: string): { text: string; isOptional: boolean }[] {
  const parts: { text: string; isOptional: boolean }[] = [];
  let depth = 0;
  let text = '';
  let isOptional = false;
  const finish = () => {
    if (text.trim()) {
      parts.push({ text: text.trim(), isOptional });
    }
    text = '';
  };
  for (const sign of list) {
    if (sign === '[' || sign === ']' || sign === ',') {
      finish();
    }
    if (sign === '[') {
      depth++;
    } else if (sign === ']') {
      depth = Math.max(0, depth - 1);
    } else if (sign !== ',') {
      isOptional = text.trim() ? isOptional : depth > 0;
      text += sign;
    }
  }
  finish();
  return parts;
}
