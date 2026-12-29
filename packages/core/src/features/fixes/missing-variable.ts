import type { CalDocument, Placed } from '../../document/document.ts';
import { pathTo } from '../../document/place-queries.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { TextRange } from '../../text/text-range.ts';
import { newLocal } from '../completion/declaring.ts';
import { type QuickFix, typesAround } from './quick-fix.ts';

const CONDITIONAL = new Set<number>([SyntaxKind.IfStatement, SyntaxKind.WhileStatement, SyntaxKind.RepeatStatement]);
const LOGICAL = new Set<number>([SyntaxKind.And, SyntaxKind.Or, SyntaxKind.Xor]);
/** Types that say everything about a variable. */
const SIMPLE_TYPES = new Set([
  'Boolean',
  'Integer',
  'BigInteger',
  'Decimal',
  'Char',
  'Text',
  'Date',
  'Time',
  'DateTime',
  'Duration',
  'GUID',
]);

/** Declares a name that nothing declares as a local variable, where the code around it says of which type. */
export function missingVariable(doc: CalDocument, meanings: Meanings, { start, end }: TextRange): QuickFix | undefined {
  const name = doc.text.slice(start, end);
  const isAlone = !/[.:]\s*$/.test(doc.text.slice(0, start)) && !/^\s*(?:[.([]|::)/.test(doc.text.slice(end));
  const isField = meanings.at(start)?.reason === 'argument';
  const declare = isAlone && !isField ? newLocal(doc, start) : undefined;
  const types = declare && typesAround(doc, meanings, start);
  const type = types && neededType(pathTo(doc, start + 1), types);
  return type ? { title: `Declare ${name} as a local variable: ${type}`, edits: [declare(name, type)] } : undefined;
}

/** The type that the place around the name asks for. */
function neededType(path: Placed[], types: ExpressionTypes): string | undefined {
  const name = path[path.length - 1];
  const around = path[path.length - 2];
  const parts = partsOf(around);
  const { kind } = around.node;
  switch (kind) {
    case SyntaxKind.Assignment:
      return writtenType(name.start === parts[0].start ? parts[2] : parts[0], types);
    case SyntaxKind.ForStatement:
      return name.start === parts[1].start ? 'Integer' : undefined;
    case SyntaxKind.Comparison:
      return writtenType(
        parts.find(({ start }, i) => i % 2 === 0 && start !== name.start),
        types,
      );
    case SyntaxKind.Sum:
    case SyntaxKind.Product:
      return parts.some(({ node }) => LOGICAL.has(node.kind)) ? 'Boolean' : undefined;
    case SyntaxKind.Unary:
      return parts[0].node.kind === SyntaxKind.Not ? 'Boolean' : undefined;
    case SyntaxKind.Arguments:
      return typeOfParameter(path, types);
    default:
      return CONDITIONAL.has(kind) ? 'Boolean' : undefined;
  }
}

function typeOfParameter(path: Placed[], types: ExpressionTypes): string | undefined {
  const [call, list, name] = path.slice(-3);
  const parts = partsOf(call);
  const called = parts[parts.findIndex(({ start }) => start === list.start) - 1];
  const meaning = called && types.certain(called)?.meaning;
  const position = valuesIn(list).findIndex(({ start }) => start === name.start);
  return meaning?.is === 'function' ? declarable(meaning.function.parameters[position]?.type) : undefined;
}

/** As the declaration writes it, or else the type of the value. */
function writtenType(value: Placed | undefined, types: ExpressionTypes): string | undefined {
  if (!value) {
    return undefined;
  }
  const isOneName = value.node.kind === SyntaxKind.Ident || value.node.kind === SyntaxKind.QuotedIdent;
  const isMember = value.node.kind === SyntaxKind.Postfix && partsOf(value).at(-1)?.node.kind === SyntaxKind.Member;
  const meaning = isOneName || isMember ? types.certain(value)?.meaning : undefined;
  switch (meaning?.is) {
    case 'variable':
      return declarable(meaning.variable.written);
    case 'field':
      return declarable(meaning.field.type.replace(/^(Text|Code)(\d+)$/i, '$1[$2]')); // TYP-011
    default: {
      const { kind } = types.of(value);
      return SIMPLE_TYPES.has(kind) ? kind : undefined;
    }
  }
}

/** Without what belongs to one declaration only, such as the members of an option. */
function declarable(written = ''): string | undefined {
  const type = written.replace(/\s+/g, ' ').trim();
  const isWhole = /^(?:Text|Code)\[\d+\]$|^(?:Record|Codeunit|Page|Report|Query|XMLport) \d+$/i.test(type);
  return isWhole || SIMPLE_TYPES.has(type) ? type : undefined;
}
