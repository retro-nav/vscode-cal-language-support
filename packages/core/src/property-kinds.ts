/** Which small language a property value is written in (PRP-001). Names are compared in lower case. */
export type ValueKind =
  | 'plain'
  | 'languages'
  | 'options'
  | 'expression'
  | 'object'
  | 'fields'
  | 'formula'
  | 'relation'
  | 'view'
  | 'filters'
  | 'link'
  | 'permissions'
  | 'sourceField'
  | 'element';

const table: Record<Exclude<ValueKind, 'plain'>, string> = {
  languages:
    'CaptionML ToolTipML OptionCaptionML InstructionalTextML RequestFilterHeadingML AbbreviatedCaptionML PromotedActionCategoriesML AdditionalSearchTermsML',
  options: 'OptionString',
  expression:
    'SourceExpr StyleExpr CaptionClass AutoFormatExpr DataCaptionExpr TableIDExpr Visible Enabled Editable HideValue ShowMandatory QuickEntry FreezeColumnID',
  object:
    'SourceTable DataItemTable PagePartID RunObject TableNo CardPageID CardFormID LookupPageID DrillDownPageID LookupFormID DrillDownFormID',
  fields: 'SumIndexFields ReqFilterFields DataCaptionFields SQLIndex CalcFields LinkTableForceInsert',
  formula: 'CalcFormula',
  relation: 'TableRelation',
  view: 'SourceTableView DataItemTableView RunPageView SubPageView RunFormView SubFormView',
  filters: 'DataItemTableFilter ColumnFilter',
  link: 'DataItemLink SubPageLink RunPageLink LinkFields RunFormLink SubFormLink',
  permissions: 'Permissions AccessByPermission',
  sourceField: 'SourceField',
  element: 'DataItemLinkReference LinkTable',
};
const kinds = new Map<string, ValueKind>();
for (const [kind, names] of Object.entries(table)) {
  for (const n of names.split(' ')) {
    kinds.set(n.toLowerCase(), kind as ValueKind);
  }
}
kinds.delete('linktableforceinsert');
kinds.delete('freezecolumnid');

export const valueKind = (property: string): ValueKind => kinds.get(property.toLowerCase()) ?? 'plain';

/** `OnRun`, `Import::OnAfterInsertRecord` (FMT-032, FMT-033). */
/** As C/SIDE writes it: other names, such as a field `Online`, start with the same letters. */
export const isTriggerSpelling = (property: string) => /^(?:(?:Import|Export)::)?On[A-Z]/.test(property);
export const isTriggerName = (property: string) => /^(?:(?:Import|Export)::)?On[A-Z]/i.test(property);
