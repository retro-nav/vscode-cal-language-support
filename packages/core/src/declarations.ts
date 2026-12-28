import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';

/** What one object tells the others (OBJ-080). Places are those of the names. Types are kept as they are written, and read when somebody asks. */
export interface ObjectDeclaration {
  type: string; id: number; name: string; at: number;
  /** The table behind the implicit record: `SourceTable`, `TableNo`; 0 if there is none (OBJ-001, OBJ-002). */
  table: number;
  fields: FieldDeclaration[]; functions: FunctionDeclaration[];
  /** The columns of a query (OBJ-050). */
  columns: ColumnDeclaration[];
}
export interface FieldDeclaration { id: number; name: string; at: number; type: string; class: string; options: string; caption: string }
export interface FunctionDeclaration { name: string; at: number; local: boolean; parameters: ParameterDeclaration[]; returns: string }
export interface ParameterDeclaration { name: string; byReference: boolean; type: string }
export interface ColumnDeclaration { name: string; at: number }

/** The same few thousand names and types come back in every file: each is kept once, and not as a piece of its file, which would keep the whole text alive. */
export class Names {
  private readonly known = new Map<string, string>();
  keep(s: string): string {
    const found = this.known.get(s);
    if (found !== undefined) return found;
    const own = JSON.parse(JSON.stringify(s)) as string;
    this.known.set(own, own);
    return own;
  }
}

/** `"No."` and `No.` are the same name (LEX-002). */
export const unquoted = (s: string) => (s.charCodeAt(0) === 34 ? s.slice(1, s.endsWith('"') && s.length > 1 ? -1 : undefined) : s);

export function declarations(doc: CalDocument, names = new Names()): ObjectDeclaration[] {
  const found: ObjectDeclaration[] = [];
  const text = (p: Placed) => names.keep(doc.slice(p)), name = (p: Placed) => names.keep(unquoted(doc.slice(p)));
  /** Types are written over several lines only by hand; one space is as good as many. */
  const type = (p: Placed) => names.keep(doc.slice(p).replace(/\s+/g, ' '));

  function routine(place: Placed): FunctionDeclaration | undefined {
    const f: FunctionDeclaration = { name: '', at: -1, local: false, parameters: [], returns: '' };
    for (const p of childrenOf(place)) switch (p.node.kind) {
      case K.Local: f.local = true; break;
      case K.Ident: case K.QuotedIdent: if (f.at < 0) { f.name = name(p); f.at = p.start; } break;
      case K.Parameters:
        for (const q of childrenOf(p)) if (q.node.kind === K.Parameter) {
          const one: ParameterDeclaration = { name: '', byReference: false, type: '' };
          for (const c of childrenOf(q)) {
            if (c.node.kind === K.Var) one.byReference = true;
            else if (c.node.kind === K.Ident || c.node.kind === K.QuotedIdent) one.name = name(c);
            else if (c.node.kind === K.Type) one.type = type(c);
          }
          f.parameters.push(one);
        }
        break;
      case K.ReturnValue: for (const c of childrenOf(p)) if (c.node.kind === K.Type) f.returns = type(c); break;
      case K.VarSection: case K.Block: case K.Raw: return f.at < 0 ? undefined : f;
    }
    return f.at < 0 ? undefined : f;
  }
  /** The positional columns of an entry (FMT-041), and its properties by name. */
  function entry(place: Placed) {
    const columns: (Placed | undefined)[] = [], properties: [string, Placed][] = [];
    let last: Placed | undefined;
    for (const p of childrenOf(place)) {
      const { kind } = p.node;
      if (kind === K.Column) last = p;
      else if (kind === K.Semicolon || kind === K.RBrace) { columns.push(last); last = undefined; }
      else if (kind === K.Property) { const [n, , ...value] = childrenOf(p); const v = value.find(c => !isTrivia(c.node.kind) && c.node.kind !== K.LBracket); if (v) properties.push([doc.slice(n), v]); }
    }
    if (last) columns.push(last);
    return { columns, property: (wanted: string) => properties.find(([n]) => n === wanted)?.[1] };
  }
  /** The text in the development language, or else the first (DCL-010). */
  function caption(value: Placed | undefined): string {
    let first: string | undefined;
    if (value?.node.kind === K.LanguageList) for (const l of childrenOf(value)) {
      const parts = [...childrenOf(l)], words = parts.find(p => p.node.kind === K.Text), code = parts.find(p => p.node.kind === K.LangCode);
      if (!words) continue;
      if (code && doc.slice(code) === 'ENU') return text(words);
      first ??= text(words);
    }
    return first ?? '';
  }

  for (const object of childrenOf({ node: doc.root, start: 0 })) {
    if (object.node.kind !== K.ObjectDecl) continue;
    const o: ObjectDeclaration = { type: '', id: 0, name: '', at: object.start, table: 0, fields: [], functions: [], columns: [] };
    for (const part of childrenOf(object)) {
      if (part.node.kind === K.ObjectHeader) {
        let words = 0;
        for (const p of childrenOf(part)) {
          if (p.node.kind === K.Word && ++words === 2) o.type = text(p);
          else if (p.node.kind === K.Integer) o.id = Number(doc.slice(p));
          else if (p.node.kind === K.ObjectName) { o.name = text(p); o.at = p.start; }
        }
        continue;
      }
      if (part.node.kind !== K.Section) continue;
      let section = '';
      for (const p of childrenOf(part)) {
        const { kind } = p.node;
        if (kind === K.SectionName) section = doc.slice(p);
        else if (kind === K.Function) { const f = routine(p); if (f) o.functions.push(f); }
        else if (kind === K.Property && section === 'PROPERTIES') {
          const [n, , ...value] = childrenOf(p), what = doc.slice(n);
          if (what !== 'SourceTable' && what !== 'TableNo') continue;
          const reference = value.find(v => v.node.kind === K.ObjectReference);
          if (reference) for (const c of childrenOf(reference)) if (c.node.kind === K.Integer) o.table = Number(doc.slice(c));
        } else if (kind === K.Entry && section === 'FIELDS') {
          const { columns: [id, , called, typed], property } = entry(p);
          if (!id || !called) continue;
          const options = property('OptionString'), fieldClass = property('FieldClass');
          o.fields.push({ id: Number(doc.slice(id)), name: name(called), at: called.start, type: typed ? text(typed) : '', class: fieldClass ? text(fieldClass) : 'Normal', options: options ? text(options) : '', caption: caption(property('CaptionML')) });
        } else if (kind === K.Entry && section === 'ELEMENTS' && o.type === 'Query') {
          const { columns: [, , kind, called] } = entry(p);
          if (called && !/^dataitem$/i.test(kind ? doc.slice(kind).trim() : '')) o.columns.push({ name: name(called), at: called.start });
        }
      }
    }
    if (o.type === 'Table') o.table = o.id;
    found.push(o);
  }
  return found;
}
