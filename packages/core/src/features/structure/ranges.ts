import type { CalDocument } from '../../document/document.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { matchAt } from '../../parser/landmarks.ts';
import type { Lines } from '../../text/lines.ts';
import { type Placed, childrenOf, endOf } from '../../document/tree.ts';

export interface Fold {
  start: number;
  end: number;
  kind?: 'comment' | 'region';
}

/** The nodes that fold, and whether their last line does too. It stays visible where it closes what the first one opens. */
const FOLDS_LAST_LINE = new Map<number, boolean>([
  [SyntaxKind.ObjectDecl, false],
  [SyntaxKind.Section, false],
  [SyntaxKind.Entry, false],
  [SyntaxKind.Function, false],
  [SyntaxKind.EventHandler, false],
  [SyntaxKind.Block, false],
  [SyntaxKind.CaseStatement, false],
  [SyntaxKind.RepeatStatement, false],
  [SyntaxKind.TriggerBody, false],
  [SyntaxKind.ActionList, false],
  [SyntaxKind.Set, false],
  [SyntaxKind.Parameters, false],
  [SyntaxKind.VarSection, true],
  [SyntaxKind.Property, true],
  [SyntaxKind.CaseLine, true],
  [SyntaxKind.CaseElse, true],
]);

const REGION_START = /^\/\/\s*#region\b/i;
const REGION_END = /^\/\/\s*#endregion\b/i;
/** No more of a comment than this is looked at. */
const LONGEST_REGION_START = 30;
const COMMENT_OR_TAG = /<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w:.-]*)[^<>]*?(\/?)>/g;

/** Folding ranges in lines (F-EDT-1). */
export function folds(doc: CalDocument, lines: Lines): Fold[] {
  return new FoldFinder(doc, lines).find();
}

class FoldFinder {
  private readonly doc: CalDocument;
  private readonly lines: Lines;
  /** One for each first line: the outermost. */
  private readonly foldOfLine = new Map<number, Fold>();
  /** Where the regions start that are still open. */
  private readonly regions: number[] = [];
  /** Line comments that follow each other. */
  private commentRun: { from: number; to: number } | undefined;

  constructor(doc: CalDocument, lines: Lines) {
    this.doc = doc;
    this.lines = lines;
  }

  find(): Fold[] {
    const waiting: Placed[] = [{ node: this.doc.root, start: 0 }];
    for (let place = waiting.pop(); place; place = waiting.pop()) {
      const { children } = place.node;
      if (!children) {
        this.visitToken(place);
        continue;
      }
      this.visitNode(place);
      let at = endOf(place);
      for (let i = children.length - 1; i >= 0; i--) {
        at -= children[i].width;
        waiting.push({ node: children[i], start: at });
      }
    }
    this.endCommentRun();
    return [...this.foldOfLine.values()].sort((a, b) => a.start - b.start);
  }

  /** `from` and `to` are places in the text. */
  private add(from: number, to: number, kind?: Fold['kind']) {
    this.addLines(this.lines.lineAt(from), this.lines.lineAt(to), kind);
  }
  private addButLastLine(from: number, to: number) {
    this.addLines(this.lines.lineAt(from), this.lines.lineAt(to) - 1);
  }
  private addLines(start: number, end: number, kind?: Fold['kind']) {
    const known = this.foldOfLine.get(start);
    if (end > start && (!known || end > known.end)) {
      this.foldOfLine.set(start, kind ? { start, end, kind } : { start, end });
    }
  }

  private visitNode(place: Placed) {
    const foldsLastLine = FOLDS_LAST_LINE.get(place.node.kind);
    if (foldsLastLine) {
      this.add(place.start, endOf(place) - 1);
    } else if (foldsLastLine === false) {
      this.addButLastLine(foldStart(place), endOf(place) - 1);
    }
  }

  private visitToken(place: Placed) {
    switch (place.node.kind) {
      case SyntaxKind.Whitespace:
        return;
      case SyntaxKind.LineComment:
        this.visitLineComment(place);
        return;
      case SyntaxKind.BlockComment:
        this.endCommentRun();
        this.add(place.start, endOf(place) - 1, 'comment');
        return;
      case SyntaxKind.Raw:
        this.endCommentRun();
        this.visitLayout(place);
        return;
      default:
        this.endCommentRun();
    }
  }
  private visitLineComment({ node, start }: Placed) {
    const text = this.doc.text.slice(start, start + Math.min(node.width, LONGEST_REGION_START));
    if (REGION_START.test(text)) {
      this.endCommentRun();
      this.regions.push(start);
    } else if (REGION_END.test(text)) {
      this.endCommentRun();
      const regionStart = this.regions.pop();
      if (regionStart !== undefined) {
        this.add(regionStart, start, 'region');
      }
    } else if (this.commentRun) {
      this.commentRun.to = start;
    } else {
      this.commentRun = { from: start, to: start };
    }
  }
  private endCommentRun() {
    if (this.commentRun) {
      this.add(this.commentRun.from, this.commentRun.to, 'comment');
      this.commentRun = undefined;
    }
  }

  /** Report layouts fold by XML element, never by indentation (OBJ-035). */
  private visitLayout(place: Placed) {
    const layout = this.doc.slice(place); // never look further: broken files consist of thousands of such pieces
    const open: { name: string; start: number }[] = [];
    for (let match = matchAt(COMMENT_OR_TAG, layout, 0); match; match = COMMENT_OR_TAG.exec(layout)) {
      const [, closes, name, closesItself] = match;
      if (!name || closesItself) {
        continue;
      }
      const start = place.start + match.index;
      if (!closes) {
        open.push({ name, start });
        continue;
      }
      const index = open.findLastIndex((element) => element.name === name);
      if (index >= 0) {
        this.addButLastLine(open[index].start, start);
        open.length = index;
      }
    }
  }
}

/** A function folds from its name, not from its attributes. */
function foldStart(place: Placed): number {
  if (place.node.kind !== SyntaxKind.Function && place.node.kind !== SyntaxKind.EventHandler) {
    return place.start;
  }
  for (const child of childrenOf(place)) {
    if (child.node.kind !== SyntaxKind.Attribute && !isTrivia(child.node.kind)) {
      return child.start;
    }
  }
  return endOf(place);
}

/** Ever larger selections around a position (F-EDT-2). */
export function selections(doc: CalDocument, offset: number): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  for (const place of doc.pathAt(offset).reverse()) {
    const { kind, width } = place.node;
    if (kind === SyntaxKind.Whitespace) {
      continue;
    }
    const range = { start: place.start, end: endOf(place) };
    const isQuoted = kind === SyntaxKind.String || kind === SyntaxKind.QuotedIdent;
    if (!found.length && isQuoted && width > 2) {
      found.push({ start: range.start + 1, end: range.end - 1 });
    }
    const last = found.at(-1);
    if (!last || range.start !== last.start || range.end !== last.end) {
      found.push(range);
    }
  }
  return found;
}
