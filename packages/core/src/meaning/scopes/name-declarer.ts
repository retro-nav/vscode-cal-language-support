import { type Binding, type Meaning, type Variable, type Workspace, bound } from '../binding/binding.ts';
import type { ObjectDeclaration } from '../../declarations/declarations.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { unquoted } from '../../declarations/names.ts';
import { eachOfKind, endOf } from '../../document/place-queries.ts';
import { foldCase } from '../../platform/platform.ts';
import { type Type, UNKNOWN, typeOf } from '../../platform/types.ts';
import { typeMeaning } from '../binding/values.ts';

/** The text of an object, and what is known of it and of the others. */
export interface ObjectSource {
  doc: CalDocument;
  declared: ObjectDeclaration;
  workspace: Workspace;
}

/** The first one counts: what the user declares comes before what the platform adds. Says whether the name was still free. */
export function addVariable(variables: Map<string, Variable>, variable: Variable): boolean {
  const key = foldCase(variable.name);
  if (key && variables.has(key)) {
    return false;
  }
  if (key) {
    variables.set(key, variable);
  }
  return true;
}

/** Something that the platform adds, and that stands nowhere in the text. */
export const systemVariable = (name: string, type: Type): Variable => ({ name, type, at: -1, scope: 'system' });

/** Reads declarations, and notes every name that is given in them. */
export class NameDeclarer {
  private readonly source: ObjectSource;
  private readonly declaredNames: Binding[];

  constructor(source: ObjectSource, declaredNames: Binding[]) {
    this.source = source;
    this.declaredNames = declaredNames;
  }

  declare(place: Placed | undefined, meaning: Meaning, type: Type = UNKNOWN) {
    if (place?.node.width) {
      this.declaredNames.push({
        ...bound(meaning, 'global', type),
        start: place.start,
        end: endOf(place),
        declares: true,
      });
    }
  }

  variable(place: Placed, scope: Variable['scope']): Variable {
    const { doc } = this.source;
    const variable: Variable = { name: '', type: UNKNOWN, at: place.start, scope };
    let name: Placed | undefined;
    for (const child of childrenOf(place)) {
      switch (child.node.kind) {
        case SyntaxKind.Var:
          variable.byReference = true;
          break;
        case SyntaxKind.Ident:
        case SyntaxKind.QuotedIdent:
          variable.name = unquoted(doc.slice(child));
          variable.at = child.start;
          name = child;
          break;
        case SyntaxKind.Type:
          variable.written = doc.slice(child).replace(/\s+/g, ' ');
          variable.type = typeOf(variable.written);
          this.objectInType(child);
          break;
        case SyntaxKind.TextConst:
          variable.type = { kind: 'Text' };
          variable.constant = child;
          break;
      }
    }
    this.declare(name, { is: 'variable', variable }, variable.type);
    return variable;
  }

  /** The parameters, the return value and the variables of a function or trigger. */
  locals(routine: Placed): Map<string, Variable> {
    const locals = new Map<string, Variable>();
    for (const part of childrenOf(routine)) {
      switch (part.node.kind) {
        case SyntaxKind.Parameters:
          this.addVariables(locals, eachOfKind(part, SyntaxKind.Parameter), 'parameter');
          break;
        case SyntaxKind.ReturnValue:
          this.addVariables(locals, [part], 'return value');
          break;
        case SyntaxKind.VarSection:
          this.addVariables(locals, eachOfKind(part, SyntaxKind.VarDecl), 'local');
          break;
      }
    }
    return locals;
  }

  addVariables(variables: Map<string, Variable>, places: Iterable<Placed>, scope: Variable['scope']) {
    for (const place of places) {
      const variable = this.variable(place, scope);
      if (!addVariable(variables, variable)) {
        this.markRepeated(variable.at);
      }
    }
  }

  /** The name that is given at this place was taken (SEM-004). */
  markRepeated(at: number) {
    const name = this.declaredNames.findLast(({ start, declares }) => declares && start === at);
    if (name) {
      name.repeats = true;
    }
  }

  /** The object in `Record 18`. */
  private objectInType(place: Placed) {
    const { doc, declared, workspace } = this.source;
    const named = typeMeaning(workspace, declared, doc.slice(place));
    if (named) {
      const { meaning, type, at, end } = named;
      this.declaredNames.push({
        ...bound(meaning, 'global', type),
        start: place.start + at,
        end: place.start + end,
      });
    }
  }
}
