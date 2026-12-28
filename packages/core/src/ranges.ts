import type { CalDocument, Placed } from './document.ts';
import { K, isTrivia } from './kinds.ts';
import type { Lines } from './lines.ts';

export interface Fold {
  start: number;
  end: number;
  kind?: 'comment' | 'region';
}

const KEEPS_LAST_LINE = new Set<number>([
  K.ObjectDecl,
  K.Section,
  K.Entry,
  K.Function,
  K.EventHandler,
  K.Block,
  K.CaseStatement,
  K.RepeatStatement,
  K.TriggerBody,
  K.ActionList,
  K.Set,
  K.Parameters,
]);

/** Folding ranges in lines (F-EDT-1). */
export function folds(doc: CalDocument, lines: Lines): Fold[] {
  const found: Fold[] = [];
  const add = (from: number, to: number, keepLast: boolean, kind?: Fold['kind']) => {
    const start = lines.lineAt(from);
    const end = lines.lineAt(to) - (keepLast ? 1 : 0);
    if (end > start) {
      found.push(kind ? { start, end, kind } : { start, end });
    }
  };
  const regions: number[] = [];
  let run: { from: number; to: number; count: number } | undefined;
  const endRun = () => {
    if (run && run.count > 1) {
      add(run.from, run.to, false, 'comment');
    }
    run = undefined;
  };

  const stack: Placed[] = [{ node: doc.root, start: 0 }];
  while (stack.length) {
    const { node, start } = stack.pop()!;
    const end = start + node.width;
    if (!node.children) {
      if (node.kind === K.LineComment) {
        const text = doc.text.slice(start, Math.min(end, start + 30));
        if (/^\/\/\s*#region\b/i.test(text)) {
          endRun();
          regions.push(start);
        } else if (/^\/\/\s*#endregion\b/i.test(text)) {
          endRun();
          const from = regions.pop();
          if (from !== undefined) {
            add(from, start, false, 'region');
          }
        } else if (run) {
          run.to = start;
          run.count++;
        } else {
          run = { from: start, to: start, count: 1 };
        }
      } else if (node.kind !== K.Whitespace) {
        endRun();
      }
      if (node.kind === K.BlockComment) {
        add(start, end - 1, false, 'comment');
      }
      if (node.kind === K.Raw) {
        layout(doc.text, start, end, add);
      }
      continue;
    }
    let from = start;
    if (node.kind === K.Function || node.kind === K.EventHandler) {
      // from its name, not from its attributes
      for (const c of node.children) {
        if (c.kind === K.Attribute || isTrivia(c.kind)) {
          from += c.width;
        } else {
          break;
        }
      }
    }
    if (KEEPS_LAST_LINE.has(node.kind)) {
      add(from, end - 1, true);
    } else if (
      node.kind === K.VarSection ||
      node.kind === K.Property ||
      node.kind === K.CaseLine ||
      node.kind === K.CaseElse
    ) {
      add(from, end - 1, false);
    }
    let at = end;
    for (let i = node.children.length - 1; i >= 0; i--) {
      at -= node.children[i].width;
      stack.push({ node: node.children[i], start: at });
    }
  }
  endRun();
  // One fold per line: the outermost.
  const best = new Map<number, Fold>();
  for (const f of found) {
    const b = best.get(f.start);
    if (!b || f.end > b.end) {
      best.set(f.start, f);
    }
  }
  return [...best.values()].sort((a, b) => a.start - b.start);
}

/** Report layouts fold by XML element, never by indentation (OBJ-035). */
function layout(text: string, start: number, end: number, add: (from: number, to: number, keepLast: boolean) => void) {
  const tag = /<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w:.-]*)[^<>]*?(\/?)>/g;
  const open: { name: string; at: number }[] = [];
  const part = text.slice(start, end); // never look further: broken files consist of thousands of such pieces
  for (let m = tag.exec(part); m; m = tag.exec(part)) {
    if (!m[2] || m[3]) {
      continue;
    }
    if (!m[1]) {
      open.push({ name: m[2], at: start + m.index });
      continue;
    }
    let i = open.length - 1;
    while (i >= 0 && open[i].name !== m[2]) {
      i--;
    }
    if (i < 0) {
      continue;
    }
    add(open[i].at, start + m.index, true);
    open.length = i;
  }
}

/** Ever larger selections around a position (F-EDT-2). */
export function selections(doc: CalDocument, offset: number): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  for (const p of doc.pathAt(offset).reverse()) {
    if (p.node.kind === K.Whitespace) {
      continue;
    }
    const range = { start: p.start, end: p.start + p.node.width };
    if (!found.length && (p.node.kind === K.String || p.node.kind === K.QuotedIdent) && p.node.width > 2) {
      found.push({ start: range.start + 1, end: range.end - 1 });
    }
    const last = found[found.length - 1];
    if (!last || range.start !== last.start || range.end !== last.end) {
      found.push(range);
    }
  }
  return found;
}
