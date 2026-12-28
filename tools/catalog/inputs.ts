import { readFileSync } from 'node:fs';
import type { FunctionEntry, Parameter, TriggerEntry, WrittenSignature } from './model.ts';

type BySlug<Value> = Partial<Record<string, Value>>;

/** Topics of the help by kind. */
interface Sources {
  function: string[];
  property: string[];
  trigger: string[];
  'property-index': string[];
}
/** Where the help is wrong, unclear or silent. Keys are slugs of its topics, unless said otherwise. */
interface Overrides {
  /** By what a title says between parentheses, in lower case. */
  owners: BySlug<string[]>;
  notFunctions: string[];
  notProperties: string[];
  notTriggers: string[];
  signatures: BySlug<WrittenSignature[]>;
  names: BySlug<string>;
  propertyNames: BySlug<string>;
  /** `null`: the help seems to list values, but they are none. */
  propertyValues: BySlug<string[] | null>;
  triggers: BySlug<Partial<TriggerEntry>>;
  ownersBySlug: BySlug<string[]>;
  forms: BySlug<string>;
  syntaxTypos: string[];
  /** By the free text of the help, in lower case. */
  typeWords: BySlug<string>;
  /** By slug, then by parameter; `return` is the result. */
  paramTypes: BySlug<BySlug<string>>;
  propertyAppliesTo: BySlug<string[]>;
  /** By numbers in C/SIDE's symbol list. */
  productFunctions: { form: string; owners: string[]; ids: number[] }[];
  classicOnly: [from: number, to: number][];
  /** By the name that the symbol list gives a result. */
  productReturnTypes: BySlug<string>;
  /** By name of the function. */
  shapeExceptions: BySlug<string[]>;
  /** `Owner.NAME` */
  stops: string[];
  neverStops: string[];
}
/** How exports write properties, where that differs from the help. */
interface Exported {
  spelling: BySlug<string>;
  spellingHere: BySlug<BySlug<string>>;
  notProperties: string[];
  named: string[];
  columns: BySlug<string[]>;
  onlyInExports: Record<string, string>;
  elements: Record<string, ExportedElement>;
  yesNo: string[];
  values: BySlug<string[]>;
}
export interface ExportedElement {
  /** `index/element` of the matrix. */
  from: string;
  add?: string[];
  drop?: string[];
  triggers?: string[];
  topics?: BySlug<string>;
}
/** Facts from the product itself, made by `product-facts`. */
interface Product {
  functions: ProductFunction[];
  optionTypes: Record<string, string[]>;
  propertyValues: BySlug<string[]>;
  images: string[];
  menuSuiteLevels: object[];
  systemTables: object[];
}
export interface ProductFunction {
  id: number;
  name: string;
  params: Parameter[];
  returns?: string;
  returnsOptional?: true;
}

const readInput = (name: string) => JSON.parse(readFileSync(`tools/catalog/${name}.json`, 'utf8'));

export const sources: Sources = readInput('sources').nav2018;
export const overrides: Overrides = readInput('overrides');
/** In our own words, by `Owner.NAME` or `NAME`. */
export const functionTexts: Record<string, string> = readInput('descriptions').items;
/** In our own words, by slug or name. */
export const propertyTexts: Record<string, string> = readInput('property-descriptions').items;
export const exported: Exported = readInput('exported');
export const supplement: { functions: FunctionEntry[] } = readInput('supplement');
export const product: Product = readInput('product');
