import { Binder } from '../binding/binder.ts';
import type { ObjectDeclaration } from '../../declarations/declarations.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { NameDeclarer, addVariable, systemVariable } from './name-declarer.ts';
import { ObjectContext } from './object-context.ts';
import { readControls } from './page-controls.ts';
import type { Pieces, Unit, Units } from './pieces.ts';
import { eachOfKind } from '../../document/place-queries.ts';
import { RecordEntryReader } from './record-entries.ts';
import { type Type, UNKNOWN } from '../../platform/types.ts';
import { readUnits } from './unit-reader.ts';
import { ValueBinder } from '../binding/values.ts';
import type { Binding, Workspace } from '../binding/binding.ts';

export type { Pieces, Routine, Unit, Units } from './pieces.ts';

/** All code of one object, each piece with its scope. The declarations are those of the text as it is now, not of the index. */
export function units(doc: CalDocument, object: Placed, declared: ObjectDeclaration, workspace: Workspace): Units {
  const found: Units = { units: [], declared: [], routines: [] };
  const context = new ObjectContext(object, { doc, declared, workspace });
  const declarer = new NameDeclarer(context, found.declared);
  // The first declaration of a name counts, so the order of these matters.
  declareGlobals(context, declarer);
  new RecordEntryReader(context, declarer).read();
  readControls(context, declarer);
  addSystemVariables(context);
  readUnits(object, context, found);
  return found;
}

function declareGlobals({ sections, globals }: ObjectContext, declarer: NameDeclarer) {
  const code = sections.get('CODE');
  if (code) {
    for (const variables of eachOfKind(code, SyntaxKind.VarSection)) {
      declarer.addVariables(globals, eachOfKind(variables, SyntaxKind.VarDecl), 'global');
    }
  }
}

/** What the platform adds (OBJ-001). */
function addSystemVariables({ declared, globals, ownRecord, sections }: ObjectContext) {
  const add = (name: string, type: Type) => addVariable(globals, systemVariable(name, type));
  const { type, id } = declared;
  if (ownRecord && type === 'XMLport') {
    add('Rec', UNKNOWN); // on a request page it was seen in reports only
  } else if (ownRecord && type !== 'Codeunit') {
    add('Rec', ownRecord);
    add('xRec', ownRecord);
  }
  switch (type) {
    case 'Table':
      add('CurrFieldNo', { kind: 'Integer' });
      break;
    case 'Page':
      add('CurrPage', { kind: 'CurrPage' });
      break;
    case 'Report':
      add('CurrReport', { kind: 'Report', id });
      break;
    case 'XMLport':
      add('currXMLport', { kind: 'XMLport', id });
      break;
  }
  if (sections.has('REQUESTPAGE')) {
    add('RequestOptionsPage', { kind: 'CurrPage' });
  }
}

/** The meaning of the names in one piece. */
export function bindingsOfUnit(doc: CalDocument, unit: Unit, workspace: Workspace): Binding[] {
  if ('sides' in unit) {
    const { place, property, sides } = unit;
    return new ValueBinder({ workspace, text: doc.text, property, sides }).bind(place);
  }
  const binder = new Binder(workspace, doc.text, unit.scope);
  binder.code(unit.place);
  return binder.found;
}

/** The meaning of every name in an object, in no particular order. */
export function bindings(
  doc: CalDocument,
  object: Placed,
  declared: ObjectDeclaration,
  workspace: Workspace,
): Binding[] {
  const bindingsOf = (pieces: Pieces) => [
    ...pieces.declared,
    ...pieces.units.flatMap((unit) => bindingsOfUnit(doc, unit, workspace)),
  ];
  const all = units(doc, object, declared, workspace);
  return [all, ...all.routines.map((routine) => routine.read())].flatMap(bindingsOf);
}
