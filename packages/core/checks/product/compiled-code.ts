// What NAV's compiler wrote into its C#: the type and number behind each variable, and the numbers of the fields that code uses.
import { existsSync, readFileSync } from 'node:fs';
import type { Variable } from '../../src/meaning/binding/binder.ts';
import type { LanguageText } from '../../src/declarations/constant.ts';
import { NOTE } from '../../src/declarations/text-constants.ts';
import type { ObjectDeclaration } from '../../src/declarations/declarations.ts';
import { foldCase } from '../../src/platform/platform.ts';
import { type Type, typeOf } from '../../src/platform/types.ts';
import { PRODUCT } from './product-xml.ts';

/** C# writes a space as `_` and any other sign as `a45`. */
export const compiledName = (name: string) =>
  name
    .replace(/^@/, '')
    .replace(/ /g, '_')
    .replace(/[^\p{L}\p{N}_]/gu, (sign) => `a${sign.codePointAt(0)}`)
    .toLowerCase();

/** Variables by the name they have in C#, also when somebody asks for the name in C/AL. */
export class CompiledVariables extends Map<string, Variable> {
  override get(name: string) {
    return super.get(compiledName(name));
  }
}

export interface CompiledObject {
  /** What stands before the first scope. */
  globals: string;
  /** The classes of its functions; two functions may have the same name in C#. */
  scopes: Map<string, string[]>;
  /** `TableNo` of a codeunit. */
  table: number;
}

export function readCompiledObject({ type, id }: ObjectDeclaration): CompiledObject | undefined {
  const file = `${PRODUCT}/csharp/${foldCase(type)}-${id}.cs`;
  if (!existsSync(file)) {
    return undefined;
  }
  const code = readFileSync(file, 'utf8').replace(/\\u03b[0-9]/g, 'Q');
  const firstScope = code.search(/^ {4}private class \w+_Scope\b/m);
  if (firstScope < 0) {
    return undefined;
  }
  const scopes = new Map<string, string[]>();
  for (const scope of code.slice(firstScope).split(/^(?= {4}(?:private|public|internal) (?:sealed )?class )/m)) {
    const name = /class (\w+)_Scope\b/.exec(scope)?.[1];
    if (name) {
      const key = compiledName(name);
      scopes.set(key, [...(scopes.get(key) ?? []), scope]);
    }
  }
  const table = Number(/NavCodeunitOptions\([^,]*, (\d+)/.exec(code)?.[1] ?? 0);
  return { globals: code.slice(0, firstScope), scopes, table };
}

/** The functions that are `LOCAL`, by their name in C#; a listing does not say which are. */
export function localFunctionsOf({ type, id }: ObjectDeclaration): Set<string> {
  const file = `${PRODUCT}/csharp/${foldCase(type)}-${id}.cs`;
  const code = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const names = code.matchAll(/FunctionVisibility\.Internal\)\]\s+private [^\n(]*? @?(\w+)\(/g);
  return new Set([...names].map(([, name]) => compiledName(name)));
}

/** The try functions that their own object calls so, by their name in C#; a listing has no attributes. */
export function triedFunctionsOf({ type, id }: ObjectDeclaration): Set<string> {
  const file = `${PRODUCT}/csharp/${foldCase(type)}-${id}.cs`;
  const code = existsSync(file) ? readFileSync(file, 'utf8') : '';
  return new Set(
    [...code.matchAll(/TryInvoke\(\(\) => \{base\.Parent\.@?(\w+)\(/g)].map(([, name]) => compiledName(name)),
  );
}

// ---- text constants

const TEXT_CONSTANT =
  /NavTextConstant (?<name>@?\w+) = new NavTextConstant\([^{]*\{(?<languages>[^}]*)\}, new String\[\] \{(?<texts>[^\n]*)\}\);/g;

/** Windows numbers the languages; NAV keeps the note to the translator as language 1. */
const NOTE_LANGUAGE = '1';

/** The texts of all constants, by their name in C#. Beside its notes, CRONUS has one language. */
export function constantsIn(code: string): Map<string, LanguageText[]> {
  const constants = new Map<string, LanguageText[]>();
  for (const { groups = {} } of code.matchAll(TEXT_CONSTANT)) {
    const languages = groups.languages.split(',').map((language) => language.trim());
    const texts = [...groups.texts.matchAll(/@"((?:[^"]|"")*)"/g)];
    constants.set(
      compiledName(groups.name),
      texts.map(([, text], i) => ({
        language: languages[i] === NOTE_LANGUAGE ? NOTE : 'ENU',
        text: text.replace(/""/g, '"'),
      })),
    );
  }
  return constants;
}

// ---- variables

const KINDS_OF_HANDLES: Record<string, string> = {
  Record: 'Record',
  Codeunit: 'Codeunit',
  Form: 'Page',
  Page: 'Page',
  Report: 'Report',
  Query: 'Query',
  XmlPort: 'XMLport',
  TestPage: 'TestPage',
};
/** `ByRef<NavText>`, `NavArray<Int32>` */
const TYPES_OF_CLASSES: Record<string, string> = {
  NavText: 'Text',
  NavCode: 'Code',
  NavOption: 'Option',
  Int32: 'Integer',
  Int64: 'BigInteger',
  Decimal18: 'Decimal',
  Boolean: 'Boolean',
  Char: 'Char',
  Byte: 'Byte',
  NavDate: 'Date',
  NavTime: 'Time',
  NavDateTime: 'DateTime',
  NavDuration: 'Duration',
  NavDateFormula: 'DateFormula',
  NavRecordId: 'RecordID',
  Guid: 'GUID',
};
/** `Value` stands for a type that matters to nobody here, and for the elements of an array of which nobody knows how many dimensions it has. */
function typeOfClass(written: string): Type {
  const array = /^NavArray<(.*)>$/.exec(written);
  if (array) {
    return { kind: 'Value', array: true };
  }
  return { kind: TYPES_OF_CLASSES[written.replace(/^ByRef<(.*)>$/, '$1')] ?? 'Value' };
}

const FIELD_OF_CLASS =
  /^(?<returned> +\[ReturnValue[^\n]*\n(?: +\[NavName[^\n]*\n)?)? {4,6}(?:public|private|internal) (?:static )?(?<type>[\w<>[\],. ]+?) (?<name>@?[\w\\]+)(?: = [^;]*)?;/gm;
const OPTION = /(?<name>[\w]+)_metadata = NCLOptionMetadata\.Create\(@"(?<members>(?:[^"]|"")*)"\)/g;
/** `name = NavText.Default(30)`; 0 stands for no limit. */
const LENGTH = /(?<name>\w+) = Nav(?:Text|Code)\.Default\((?<length>[1-9]\d*)\)/g;
/** Behind the number of a table stands whether the record is temporary. */
const HANDLE = /(?<name>[\w]+) = new Nav(?<handle>\w+?)Handle\(this, (?<id>\d+)(?:, (?<flag>true|false))?/g;
const ARRAY_OF_HANDLES =
  /(?<name>[\w]+) = new NavArray<Nav(?<handle>\w+?)Handle>\(new \w+\.Factory\(this, (?<id>\d+)(?:, (?<flag>true|false))?/g;
/** `new NavArray<NavText>(this,NavText.Default(250),3,4)`, `new NavArray<Decimal18>(this,0,3)`: the first value after `this` is what each element holds at first. */
const ARRAY =
  /(?<name>\w+) = new NavArray<(?<element>\w+)>\(this, ?[\w.@"]+(?:\((?<length>[^;]*?)\))?(?<sizes>(?:, ?\d+)+)\);/g;
const PARAMETER = /NavObjectId\(ObjectId = (?<id>\d+)\)\]I?Nav(?<handle>\w+?)Handle (?<name>@?\w+)/g;

export function variablesIn(code: string, scope: 'local' | 'global'): CompiledVariables {
  const variables = new CompiledVariables();
  const add = (name: string, type: Type) => variables.set(compiledName(name), { name, type, at: 0, scope });
  const addHandles = (pattern: RegExp, extra: Partial<Type> = {}) => {
    for (const { groups = {} } of code.matchAll(pattern)) {
      const kind = KINDS_OF_HANDLES[groups.handle];
      if (kind) {
        const temporary = kind === 'Record' && groups.flag === 'true';
        add(groups.name, { kind, id: Number(groups.id), ...(temporary && { temporary }), ...extra });
      }
    }
  };
  // Every field of the class is a variable.
  for (const { groups = {} } of code.matchAll(FIELD_OF_CLASS)) {
    add(groups.name, typeOfClass(groups.type));
    const variable = variables.get(groups.name);
    if (variable && groups.type.startsWith('ByRef<')) {
      variable.scope = 'parameter';
      variable.byReference = true;
    } else if (variable && groups.returned) {
      variable.scope = 'return value';
    }
  }
  for (const { groups = {} } of code.matchAll(OPTION)) {
    add(groups.name, typeOf('Option', groups.members.replace(/""/g, '"')));
  }
  for (const { groups = {} } of code.matchAll(LENGTH)) {
    const variable = variables.get(groups.name);
    if (variable) {
      variable.type.length = Number(groups.length);
    }
  }
  for (const { groups = {} } of code.matchAll(ARRAY)) {
    const dimensions = groups.sizes.split(',').length - 1;
    const length = Number(groups.length) || undefined;
    add(groups.name, { ...typeOfClass(groups.element), array: true, dimensions, length });
  }
  addHandles(HANDLE);
  addHandles(ARRAY_OF_HANDLES, { array: true });
  // Before the first scope, parameters belong to the signatures of all functions.
  if (scope === 'local') {
    addHandles(PARAMETER);
  }
  return variables;
}

// ---- fields

const TAKES_ONE_FIELD =
  'GetFieldValueSafe|SetFieldValueSafe|GetFieldRefSafe|ClearFieldValue|AL(?:SetRange|Validate|TestField|TestFieldNavValue|ModifyAll|GetRangeMax|GetRangeMin)Safe|AL(?:Validate|FieldNo|FieldCaption|FieldName|FieldActive|SetFilter|GetFilter|SetRange|FieldError|TestField|SetAscending|GetAscending|Relation)';
const TAKES_FIELDS = 'AL(?:CalcFields|CalcSums|SetCurrentKey|SetAutoCalcFields)(?:Safe)?';
const INDEX = String.raw`(?:\[(?:[^[\]]|\[[^\]]*\])*\])?`;
const RECORD = String.raw`(?<record>\w+)${INDEX}(?:\.Target)?`;
const DATA_ERROR = String.raw`(?:DataError\.\w+, ?)?`;
const FIELD_USE = new RegExp(
  String.raw`${RECORD}\.(?:(?:${TAKES_ONE_FIELD})\(${DATA_ERROR}(?<field>\d+)|(?:${TAKES_FIELDS})\(${DATA_ERROR}(?<fields>\d+(?:, ?\d+)*)|ALCopyFilter\((?<fromField>\d+), ?(?:\w+\.)*?(?<toRecord>\w+)${INDEX}\.Target, ?(?<toField>\d+))`,
  'g',
);
/** `PAGE.RUN(0,Rec,Field)` */
const PAGE_RUN = new RegExp(String.raw`NavForm\.Run\w*\([^;]*?${RECORD}, ?(?<field>\d+)\)`, 'g');
/** A field of a filter page is compiled to its number without the table. */
const FILTER_PAGE_FIELD = /ALAddField\((?:DataError\.\w+, ?)?[^;]*?, ?(\d+)(?=[,)])/g;

export interface FieldUse {
  /** The variable, as C# writes it. */
  record: string;
  fields: string[];
}

export function* fieldUses(code: string): Generator<FieldUse> {
  for (const { groups = {} } of code.matchAll(FIELD_USE)) {
    const numbers = groups.field ?? groups.fields ?? groups.fromField;
    yield { record: groups.record, fields: numbers.split(',').map((number) => number.trim()) };
    if (groups.toRecord) {
      yield { record: groups.toRecord, fields: [groups.toField] };
    }
  }
  for (const { groups = {} } of code.matchAll(PAGE_RUN)) {
    yield { record: groups.record, fields: [groups.field] };
  }
}

export const fieldsWithoutTable = (code: string) =>
  new Set([...code.matchAll(FILTER_PAGE_FIELD)].map(([, number]) => number));
