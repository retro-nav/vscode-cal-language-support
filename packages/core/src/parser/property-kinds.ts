import { foldCase } from '../text/fold-case.ts';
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

const PROPERTIES_OF_KIND: Record<Exclude<ValueKind, 'plain'>, string> = {
  languages:
    'CaptionML ToolTipML OptionCaptionML InstructionalTextML ReqFilterHeadingML PageNamesML AbbreviatedCaptionML PromotedActionCategoriesML AdditionalSearchTermsML',
  options: 'OptionString',
  expression:
    'SourceExpr StyleExpr CaptionClass AutoFormatExpr DataCaptionExpr TableIDExpr Visible Enabled Editable HideValue ShowMandatory QuickEntry IndentationColumnName',
  object:
    'SourceTable DataItemTable PagePartID RunObject TableNo CardPageID CardFormID LookupPageID DrillDownPageID LookupFormID DrillDownFormID',
  fields: 'SumIndexFields ReqFilterFields DataCaptionFields ODataKeyFields SQLIndex CalcFields',
  formula: 'CalcFormula',
  relation: 'TableRelation',
  view: 'SourceTableView DataItemTableView RunPageView SubPageView RunFormView SubFormView',
  filters: 'DataItemTableFilter ColumnFilter',
  link: 'DataItemLink SubPageLink RunPageLink LinkFields RunFormLink SubFormLink',
  permissions: 'Permissions AccessByPermission',
  sourceField: 'SourceField',
  element: 'DataItemLinkReference LinkTable',
};
const kindOfProperty = new Map<string, ValueKind>();
for (const [kind, properties] of Object.entries(PROPERTIES_OF_KIND)) {
  for (const property of properties.split(' ')) {
    kindOfProperty.set(foldCase(property), kind as ValueKind);
  }
}

export const valueKind = (property: string): ValueKind => kindOfProperty.get(foldCase(property)) ?? 'plain';

/** `OnRun`, `Import::OnAfterInsertRecord` (FMT-032, FMT-033), in any case. */
export const isTriggerName = (property: string) => /^(?:(?:Import|Export)::)?On[A-Z]/i.test(property);
/** As C/SIDE writes it: other names, such as a field `Online`, start with the same letters. */
export const isTriggerSpelling = (property: string) => /^(?:(?:Import|Export)::)?On[A-Z]/.test(property);
