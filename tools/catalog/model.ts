export interface Parameter {
  name: string;
  type?: string;
  optional?: true;
  byRef?: true;
  repeats?: true;
}
export interface Result {
  type?: string;
  optional?: true;
}
export interface Signature {
  params: Parameter[];
  returns?: Result;
}
/** As a syntax block shows it: `Record.FIND`. */
export interface WrittenSignature extends Signature {
  receiver?: string;
  name: string;
}

export interface FunctionEntry {
  name: string;
  form: string;
  owners: string[];
  signatures: Signature[];
  docs?: string;
  evidence?: string;
  undocumented?: true;
  description?: string;
  stops?: true;
}
export interface PropertyEntry {
  name: string;
  description?: string;
  appliesTo?: string[];
  values?: string[];
  docs?: string;
  evidence?: string;
}
export interface TriggerEntry {
  name: string;
  appliesTo: string[];
  params?: Parameter[];
  returns?: Result;
  docs: string;
}
/** The properties of an element as the help lists them. */
export interface MatrixEntry {
  index: string;
  element: string;
  properties: string[];
}
