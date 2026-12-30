import { foldCase } from '../platform/platform.ts';
import { attributeParts } from './attributes.ts';
import type {
  ColumnDeclaration,
  FieldDeclaration,
  FunctionDeclaration,
  ObjectDeclaration,
  ObsoleteState,
  ParameterDeclaration,
} from './declarations.ts';
import { type CalDocument, type Placed, childrenOf } from '../document/document.ts';
import { type Green, derivedFacts } from '../syntax/green.ts';
import { SyntaxKind, isTrivia } from '../syntax/kinds.ts';
import { type Names, identifier, unquoted } from './names.ts';
import { eachOfKind, firstOfKind, propertyParts } from '../document/place-queries.ts';

/** Its place is kept relative to the node, so that a node that only moved need not be read again. */
interface KnownDeclaration<T> {
  declaration?: T;
  distance: number;
}

/** An entry of a list, with its positional columns (FMT-041) and the content of its properties. */
interface DeclaredEntry {
  columns: (Placed | undefined)[];
  property(name: string): Placed | undefined;
}

/** Reads what the objects of a document declare. It runs over every file of a workspace, so it keeps no part of a text. */
export class DeclarationReader {
  private readonly doc: CalDocument;
  private readonly names: Names;

  constructor(doc: CalDocument, names: Names) {
    this.doc = doc;
    this.names = names;
  }

  objects(): ObjectDeclaration[] {
    const objects: ObjectDeclaration[] = [];
    for (const object of eachOfKind({ node: this.doc.root, start: 0 }, SyntaxKind.ObjectDecl)) {
      objects.push(this.readObject(object));
    }
    return objects;
  }

  private keptText(place: Placed): string {
    return this.names.keep(this.doc.slice(place));
  }
  private keptName(place: Placed): string {
    return this.names.keep(unquoted(this.doc.slice(place)));
  }
  /** Only somebody who types by hand writes over several lines; one space is as good as many. */
  private keptOnOneLine(place: Placed): string {
    return this.names.keep(this.doc.slice(place).replace(/\s+/g, ' '));
  }

  /** The same function or field gives the same declaration: after a key only one of thousands is read again. */
  private readOnce<T extends { at: number }>(place: Placed, read: (place: Placed) => T | undefined): T | undefined {
    const { declaration, distance } = this.known<T>(place.node) ?? this.remember(place, read(place));
    return declaration && { ...declaration, at: place.start + distance };
  }
  private known<T>(node: Green) {
    // Only this class writes for functions and entries, and the kind of the node decides which of the two it is.
    return derivedFacts.get(node) as KnownDeclaration<T> | undefined;
  }
  private remember<T extends { at: number }>(place: Placed, declaration: T | undefined): KnownDeclaration<T> {
    const known = { declaration, distance: declaration ? declaration.at - place.start : 0 };
    derivedFacts.set(place.node, known);
    return known;
  }

  // ---- objects

  private readObject(place: Placed): ObjectDeclaration {
    const object: ObjectDeclaration = {
      type: '',
      id: 0,
      name: '',
      at: place.start,
      table: 0,
      fields: [],
      functions: [],
      columns: [],
      ...(isDamaged(place.node) && { damaged: true as const }),
    };
    for (const part of childrenOf(place)) {
      if (part.node.kind === SyntaxKind.ObjectHeader) {
        this.readHeader(part, object);
      } else if (part.node.kind === SyntaxKind.Section) {
        this.readSection(part, object);
      }
    }
    if (object.type === 'Table') {
      object.table = object.id;
    }
    return object;
  }

  /** `OBJECT Table 18 Customer`: the second word is the type. */
  private readHeader(header: Placed, object: ObjectDeclaration) {
    let words = 0;
    for (const child of childrenOf(header)) {
      if (child.node.kind === SyntaxKind.Word) {
        words++;
        if (words === 2) {
          object.type = this.keptText(child);
        }
      } else if (child.node.kind === SyntaxKind.Integer) {
        object.id = Number(this.doc.slice(child));
      } else if (child.node.kind === SyntaxKind.ObjectName) {
        object.name = this.keptText(child);
        object.at = child.start;
      }
    }
  }

  private readSection(section: Placed, object: ObjectDeclaration) {
    let name = '';
    for (const child of childrenOf(section)) {
      switch (child.node.kind) {
        case SyntaxKind.SectionName:
          name = this.doc.slice(child);
          break;
        case SyntaxKind.Function:
          addTo(object.functions, this.readOnce(child, this.readFunction));
          break;
        case SyntaxKind.Property:
          if (name === 'PROPERTIES') {
            this.readObjectProperty(child, object);
          }
          break;
        case SyntaxKind.Entry:
          this.readEntryOf(name, child, object);
          break;
      }
    }
  }

  private readEntryOf(section: string, entry: Placed, object: ObjectDeclaration) {
    if (section === 'FIELDS') {
      addTo(object.fields, this.readOnce(entry, this.readField));
    } else if (section === 'KEYS') {
      object.keyLength ??= lengthOfKey(entry);
    } else if (section === 'ELEMENTS' && object.type === 'Query') {
      addTo(object.columns, this.readQueryColumn(entry));
    }
  }

  private readObjectProperty(property: Placed, object: ObjectDeclaration) {
    const [name, , ...value] = childrenOf(property);
    switch (this.doc.slice(name)) {
      case 'ObsoleteState': {
        const state = value.find(({ node }) => !isTrivia(node.kind));
        if (state) {
          object.obsolete = this.obsoleteState(state);
        }
        break;
      }
      case 'TableType':
      case 'LinkedInTransaction': {
        const written = foldCase(
          value
            .map((part) => this.doc.slice(part))
            .join('')
            .trim(),
        );
        if (written !== 'normal' && written !== 'yes') {
          object.isElsewhere = true;
        }
        break;
      }
      case 'SourceTable':
      case 'TableNo': {
        const reference = value.find(({ node }) => node.kind === SyntaxKind.ObjectReference);
        const id = reference && firstOfKind(reference, SyntaxKind.Integer);
        if (id) {
          object.table = Number(this.doc.slice(id));
        }
        break;
      }
    }
  }

  private obsoleteState(place: Placed): ObsoleteState | undefined {
    const state = this.keptText(place).trim();
    return state === 'Pending' || state === 'Removed' ? state : undefined;
  }

  // ---- functions

  private readonly readFunction = (place: Placed): FunctionDeclaration | undefined => {
    const declaration: FunctionDeclaration = { name: '', at: -1, local: false, parameters: [], returns: '' };
    for (const child of childrenOf(place)) {
      if (
        child.node.kind === SyntaxKind.VarSection ||
        child.node.kind === SyntaxKind.Block ||
        child.node.kind === SyntaxKind.Raw
      ) {
        break; // the head of the function ends here
      }
      this.readFunctionPart(child, declaration);
    }
    return declaration.at < 0 ? undefined : declaration;
  };

  private readFunctionPart(part: Placed, declaration: FunctionDeclaration) {
    switch (part.node.kind) {
      case SyntaxKind.Attribute:
        this.readAttribute(part, declaration);
        break;
      case SyntaxKind.Local:
        declaration.local = true;
        break;
      case SyntaxKind.Ident:
      case SyntaxKind.QuotedIdent:
        if (declaration.at < 0) {
          declaration.name = this.keptName(part);
          declaration.at = part.start;
        }
        break;
      case SyntaxKind.Parameters:
        for (const parameter of eachOfKind(part, SyntaxKind.Parameter)) {
          declaration.parameters.push(this.readParameter(parameter));
        }
        break;
      case SyntaxKind.ReturnValue: {
        const type = firstOfKind(part, SyntaxKind.Type);
        if (type) {
          declaration.returns = this.keptOnOneLine(type);
        }
        break;
      }
    }
  }

  private readParameter(place: Placed): ParameterDeclaration {
    const parameter: ParameterDeclaration = { name: '', byReference: false, type: '' };
    for (const child of childrenOf(place)) {
      switch (child.node.kind) {
        case SyntaxKind.Var:
          parameter.byReference = true;
          break;
        case SyntaxKind.Ident:
        case SyntaxKind.QuotedIdent:
          parameter.name = this.keptName(child);
          break;
        case SyntaxKind.Type:
          parameter.type = this.keptOnOneLine(child);
          break;
      }
    }
    return parameter;
  }

  private readAttribute(place: Placed, declaration: FunctionDeclaration) {
    const { name, arguments: given } = attributeParts(this.doc, place);
    declaration.attributes ??= [];
    declaration.attributes.push(this.names.keep(name));
    const isTrue = (index: number) => given[index]?.text.toLowerCase() === 'true';
    const nameAt = (index: number) => this.names.keep(unquoted(given[index]?.text ?? ''));
    switch (name.toLowerCase()) {
      case 'integration':
        declaration.publishes = { kind: 'Integration', sender: isTrue(0), globals: isTrue(1) };
        break;
      case 'business':
        declaration.publishes = { kind: 'Business', sender: isTrue(0), globals: isTrue(1) };
        break;
      case 'eventsubscriber':
        declaration.subscribes = { type: nameAt(0), object: nameAt(1), event: nameAt(2), element: nameAt(3) };
        break;
    }
  }

  // ---- fields and columns

  private readEntry(place: Placed): DeclaredEntry {
    const columns: (Placed | undefined)[] = [];
    const properties: { name: string; content: Placed }[] = [];
    let column: Placed | undefined;
    for (const child of childrenOf(place)) {
      const { kind } = child.node;
      if (kind === SyntaxKind.Column) {
        column = child;
      } else if (kind === SyntaxKind.Semicolon || kind === SyntaxKind.RBrace) {
        columns.push(column);
        column = undefined;
      } else if (kind === SyntaxKind.Property) {
        const { name, content } = propertyParts(child);
        if (content) {
          properties.push({ name: this.doc.slice(name), content });
        }
      }
    }
    if (column) {
      columns.push(column);
    }
    return { columns, property: (wanted) => properties.find(({ name }) => name === wanted)?.content };
  }

  private readonly readField = (place: Placed): FieldDeclaration | undefined => {
    const { columns, property } = this.readEntry(place);
    const [id, enabled, name, type] = columns;
    if (!id || !name) {
      return undefined;
    }
    const fieldClass = property('FieldClass');
    const options = property('OptionString');
    const formula = property('CalcFormula');
    const relation = property('TableRelation');
    const state = property('ObsoleteState');
    const obsolete = state && this.obsoleteState(state);
    return {
      ...(formula && { formula: this.keptOnOneLine(formula) }),
      ...(relation && { relation: this.keptOnOneLine(relation) }),
      ...(obsolete && { obsolete }),
      ...(enabled && foldCase(this.doc.slice(enabled).trim()) === 'no' && { isDisabled: true as const }),
      ...(property('CaptionClass') && { captionClass: true }),
      id: Number(this.doc.slice(id)),
      name: this.keptName(name),
      at: name.start,
      type: type ? this.keptText(type) : '',
      class: fieldClass ? this.keptText(fieldClass) : 'Normal',
      options: options ? this.keptText(options) : '',
      caption: this.caption(property('CaptionML')),
    };
  };

  /** The text in the development language, or else the first (DCL-010). */
  private caption(value: Placed | undefined): string {
    if (value?.node.kind !== SyntaxKind.LanguageList) {
      return '';
    }
    let first: Placed | undefined;
    for (const language of childrenOf(value)) {
      const text = firstOfKind(language, SyntaxKind.Text);
      if (!text) {
        continue;
      }
      const code = firstOfKind(language, SyntaxKind.LangCode);
      if (code && this.doc.slice(code) === 'ENU') {
        return this.keptText(text);
      }
      first ??= text;
    }
    return first ? this.keptText(first) : '';
  }

  /** A column without a name is called after its method and its field (OBJ-053). */
  private readQueryColumn(place: Placed): ColumnDeclaration | undefined {
    const { columns, property } = this.readEntry(place);
    const [, , kind, name] = columns;
    if (kind && this.doc.slice(kind).trim().toLowerCase() === 'dataitem') {
      return undefined;
    }
    if (name) {
      return { name: this.keptName(name), at: name.start };
    }
    const source = property('DataSource');
    const method = property('Method');
    if (source) {
      const prefix = method ? `${this.doc.slice(method)}_` : '';
      return { name: this.names.keep(prefix + identifier(this.doc.slice(source))), at: source.start };
    }
    return method && this.doc.slice(method).toLowerCase() === 'count'
      ? { name: 'Count_', at: method.start }
      : undefined;
  }
}

function lengthOfKey(entry: Placed): number | undefined {
  const fields = firstOfKind(entry, SyntaxKind.FieldList);
  return fields && [...eachOfKind(fields, SyntaxKind.FieldReference)].length;
}

const ROUTINES = new Set<number>([SyntaxKind.Function, SyntaxKind.EventHandler, SyntaxKind.TriggerBody]);

/** Is there a syntax error outside the code and the local variables, which nobody sees from outside? */
function isDamaged({ kind, hasProblem, problems, children }: Green): boolean {
  if (!hasProblem || problems) {
    return hasProblem;
  }
  const isInside = (part: Green) =>
    part.kind === SyntaxKind.Block || (part.kind === SyntaxKind.VarSection && ROUTINES.has(kind));
  return (children ?? []).some((part) => !isInside(part) && isDamaged(part));
}

function addTo<T>(list: T[], item: T | undefined) {
  if (item) {
    list.push(item);
  }
}
