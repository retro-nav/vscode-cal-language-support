// The metadata that NAV keeps of its objects, as far as the checks need it. It is well-formed and small, so it needs no parser of its own.
export const PRODUCT = '.cache/nav2018-product/database';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export const unescapeXml = (escaped: string) =>
  escaped.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (whole, hexadecimal, decimal, name) => {
    if (hexadecimal) {
      return String.fromCharCode(Number.parseInt(hexadecimal, 16));
    }
    return decimal ? String.fromCharCode(Number(decimal)) : (ENTITIES[name] ?? whole);
  });

export interface XmlElement {
  tag: string;
  attributes: Record<string, string>;
  children: XmlElement[];
}

const TAG = /<(?<closing>\/?)(?<name>[\w:]+)(?<attributes>(?:\s+[\w:]+="[^"]*")*)\s*(?<empty>\/?)>/g;

/** The elements without their texts. */
export function parseXml(text: string): XmlElement {
  const root: XmlElement = { tag: '', attributes: {}, children: [] };
  const open = [root];
  for (const { groups = {} } of text.matchAll(TAG)) {
    if (groups.closing) {
      open.pop();
      continue;
    }
    const element: XmlElement = { tag: groups.name, attributes: attributesOf(groups.attributes), children: [] };
    open[open.length - 1].children.push(element);
    if (!groups.empty) {
      open.push(element);
    }
  }
  return root;
}

export function attributesOf(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [, name, value] of tag.matchAll(/([\w:]+)="([^"]*)"/g)) {
    attributes[name] = unescapeXml(value);
  }
  return attributes;
}

/** The element and all below it. A stack, because metadata is nested deeper than calls may be. */
export function descendants(element: XmlElement): XmlElement[] {
  const found: XmlElement[] = [];
  const stack = [element];
  for (let next = stack.pop(); next; next = stack.pop()) {
    found.push(next);
    stack.push(...next.children);
  }
  return found;
}
