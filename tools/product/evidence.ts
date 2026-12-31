// Proves language rules from CRONUS: compares C/AL with the C# that NAV's own compiler made of it.
import { countCompiled } from './compiled-code.ts';
import { compiledBody, compiledOf, hasListing, listingOf, metadataOf, numbersOf, sourceOf } from './cronus.ts';
import { countNames } from './data-item-names.ts';
import { countExits, countLeavingCalls } from './exits.ts';
import { countLinks } from './links.ts';
import { countColumnsNamedByField, countCountingColumns, hasNumberedColumnFilter } from './query-columns.ts';
import { countSubscribers } from './subscribers.ts';

const compiled = countCompiled();
const links = countLinks();
const exits = countExits();
const columnNames = countColumnsNamedByField();
const countingColumns = countCountingColumns();
const names = countNames();
const leaving = countLeavingCalls();
const events = countSubscribers();
const tables = numbersOf('table').map((table) => metadataOf(`table-${table}`));
const reports = numbersOf('report').map((report) => metadataOf(`report-${report}`));
const menu = metadataOf('menusuite-1010');
const countIn = (texts: string[], pattern: RegExp) =>
  texts.reduce((sum, text) => sum + (text.match(pattern)?.length ?? 0), 0);
const decimalFormats = countIn(reports, /<IsDecimalFormatter>1</g);
const fieldGroups = countIn(tables, / GroupName="/g);
const otherFieldGroups = countIn(tables, / GroupName="(?!DropDown"|Brick")/g);
const integerFormats = countIn(reports, /<FieldType>Integer<(?:(?!<\/DataItemField>)[\s\S])*<DecimalFormatter>/g);
const decimalColumns = countIn(reports, /<FieldType>Decimal</g);
const menuItems = countIn([menu], / RunObjectType="\w+" TargetID="\d+"/g);
const reportsWithBasic = reports.filter((report) => /<Code>[^<]*\n(?:Public |End |Dim |Shared )/.test(report)).length;

/** How often a formula of this field takes the upper end of a filter only (PRP-017). */
function upperLimitsIn(field: string): number {
  const definition = new RegExp(`<Field [^>]*Name="${field}"[\\s\\S]*?</Field>`).exec(metadataOf('table-15'))?.[0];
  return definition?.match(/OnlyMaxLimit="1"/g)?.length ?? 0;
}

const checks: [rule: string, what: string, isProven: boolean][] = [
  [
    'EXP-050',
    `AND and OR evaluate both sides: in ${compiled.objectsWithoutIn} objects without IN, lists of CASE values aside, ${compiled.fullOperators} compiled with & or |, ${compiled.shortOperators} with && or ||`,
    compiled.fullOperators > 1000 && compiled.shortOperators === 0,
  ],
  [
    'EXP-001',
    'NOT x AND y = TRUE compares the conjunction',
    /\(\(\(!\(.*ALReadPermission\)\)&.*ToBoolean\(\)\)==true\)/.test(compiledOf('table-5965')),
  ],
  [
    'TYP-042',
    'Integer / Integer is a Decimal',
    /\(Decimal18\)\(2\)/.test(compiledBody('codeunit-5450', '\\w+')) ||
      /\/\( \(Decimal18\)\(2\)/.test(compiledOf('codeunit-5450')),
  ],
  ['TYP-043', 'Integer DIV Integer is an Integer', /\ba = a\/2;/.test(compiledOf('codeunit-10'))],
  [
    'RES-001',
    'a WITH field wins over a global with the same name',
    /Decimal18 adjAmount/.test(compiledOf('report-595')) &&
      /adjExchRateBuffer\.Target\.GetFieldValueSafe\(5, NavType\.Decimal\)\.ToDecimal\(\)!=0/.test(
        compiledBody('report-595', 'HandlePostAdjmt'),
      ),
  ],
  [
    'RES-001',
    'a parameter wins over a field of Rec',
    /ALLowercase\(code\)/.test(compiledBody('table-348', 'UpdateText')) &&
      !/Rec\./.test(compiledBody('table-348', 'UpdateText')),
  ],
  [
    'RES-002',
    'a table function wins over the platform function GETURL',
    /IF GetURL <> ''/.test(listingOf('table-130')) &&
      /Parent\.Rec\.Invoke\(1, new Object\[\]\{\}\)\)!=@""/.test(compiledOf('table-130')) &&
      !/ALGetUrl/i.test(compiledOf('table-130')),
  ],
  [
    'RES-002',
    'the platform function is meant where the number of arguments fits only that one: EVALUATE with two, although codeunit 10 has an Evaluate with four',
    /^Evaluate\((?:[^;)]*;){3}[^;)]*\)/m.test(listingOf('codeunit-10')) &&
      /EVALUATE\(Decimal,Text\)/.test(sourceOf('codeunit-10', 'IsNumeric')) &&
      /\.ALEvaluate\(/.test(compiledBody('codeunit-10', 'IsNumeric')),
  ],
  [
    'RES-002',
    'the same behind CurrPage: SETSELECTIONFILTER with one argument, although page 5905 has a SetSelectionFilter without',
    /^SetSelectionFilter\(\)/m.test(listingOf('page-5905')) &&
      /CurrPage\.SetSelectionFilter\(servLine\.Target\)/.test(compiledOf('page-5905')),
  ],
  [
    'RES-002',
    'CurrPage reaches the platform function where that of the page is LOCAL: CAPTION on page 5911, read and assigned',
    /^Caption\(\) : Text/m.test(listingOf('page-5911')) &&
      /private NavText Caption\(\)/.test(compiledOf('page-5911')) &&
      /captionString = [^;]*CurrPage\.PageCaption/.test(compiledOf('page-5911')) &&
      /CurrPage\.PageCaption = [^;]*Parent\.Caption\(\)/.test(compiledOf('page-5911')),
  ],
  [
    'RES-002',
    'where both fit, the function of a table wins over that of the record: Init of table 9500',
    /^Init\(\)/m.test(listingOf('table-9500')) &&
      /EmailItem\.Init;/.test(listingOf('codeunit-431')) &&
      /emailItem\.Target\.Invoke\(1, new Object\[\]\{\}\)/.test(compiledOf('codeunit-431')) &&
      !/emailItem\.Target\.ALInit/.test(compiledOf('codeunit-431')),
  ],
  [
    'TYP-034',
    'a text is assigned to a GUID: the empty one in codeunit 1511',
    /NullGuid := '00000000-0000-0000-0000-000000000000';/.test(listingOf('codeunit-1511')) &&
      /StringToGuid\(/.test(compiledOf('codeunit-1511')),
  ],
  [
    'TYP-034',
    'a GUID is assigned to a text: CREATEGUID in table 5455',
    /GraphSubscription\.Id := CREATEGUID;/.test(listingOf('table-5455')),
  ],
  [
    'TYP-035',
    'a text of one character is assigned to a Char and compared with it: codeunit 424, table 85',
    /FormatString\[1\] := '#';/.test(listingOf('codeunit-424')) && /Formula\[i\] = '\('/.test(listingOf('table-85')),
  ],
  [
    'EXP-026',
    'assigning to a function with one parameter calls it',
    /SetHideWarrantyWarning := TRUE;/.test(listingOf('table-5902')) &&
      /Rec\.Invoke\(16, new Object\[\]\{true\}\)/.test(compiledBody('table-5902', 'Fault_Reason_Code_a45_OnValidate')),
  ],
  [
    'STM-041',
    `EXIT(value) stands only where a value is returned: ${exits.exitsWhereSomethingIsReturned} times, and ${exits.exitsWhereNothingIsReturned} times in ${exits.returningNothing} functions and triggers that return nothing`,
    exits.exitsWhereSomethingIsReturned > 10_000 && exits.exitsWhereNothingIsReturned === 0,
  ],
  [
    'OBJ-003',
    `a codeunit's Rec exists only in OnRun: used in ${compiled.recInOnRun} OnRun triggers and ${compiled.recElsewhere} other functions`,
    compiled.recInOnRun > 200 && compiled.recElsewhere === 0,
  ],
  [
    'OBJ-016',
    'INSERT(TRUE) runs OnInsert on a temporary record: the value it sets is required two lines later',
    /TempDimensionSetEntry\.INSERT\(TRUE\)/.test(sourceOf('codeunit-5468', 'GetDimensionSetFromJSON')) &&
      !/Value ID/.test(sourceOf('codeunit-5468', 'GetDimensionSetFromJSON')) &&
      /"Dimension Value ID" :=/.test(sourceOf('table-480', 'OnInsert')) &&
      /TESTFIELD\("Dimension Value ID"\)/.test(sourceOf('table-480', 'GetDimensionSetID')),
  ],
  [
    'PRP-030',
    "SubPageLink and RunPageLink name the target page's field first: field 1 is set to 36 on page 42 and to 18 on page 21, which only the target table can hold",
    /<SubFormLink [^>]*FieldID="1" FilterType="CONST" FilterValue="36"/.test(metadataOf('page-42')) &&
      /<Field ID="1" Datatype="Option"/.test(metadataOf('table-36')) &&
      /<RunFormLink>\s*<TableFilters [^>]*FieldID="1" FilterType="CONST" FilterValue="18"/.test(
        metadataOf('page-21'),
      ) &&
      /<Field ID="1" Datatype="Integer"[^>]*Name="Table ID"/.test(metadataOf('table-352')),
  ],
  [
    'PRP-030',
    `links read from the right tables join fields of one type: ${links.page.fitting} on pages, ${links.page.different} do not; ${links.report.fitting} in reports, ${links.report.different} do not`,
    links.page.fitting > 3000 &&
      links.page.different <= 1 &&
      links.report.fitting > 700 &&
      links.report.different === 0,
  ],
  [
    'PRP-030',
    `DataItemLinkReference counts, not the parent: read from the parent, ${links.parentInsteadOfReference.different} of ${links.parentInsteadOfReference.fitting + links.parentInsteadOfReference.different} links join different types`,
    links.parentInsteadOfReference.different > 100,
  ],
  [
    'PRP-034',
    `ProviderID: ${links.provider.fitting} links fit the part it names, ${links.provider.different} do not; ${links.pageInsteadOfProvider.different} do not fit the page's own table`,
    links.provider.fitting > 100 && links.provider.different === 0 && links.pageInsteadOfProvider.different > 50,
  ],
  ['PRP-021', 'ColumnFilter is stored with the number of a column', hasNumberedColumnFilter()],
  ['OBJ-053', `a query column is called after its field: ${columnNames} names with signs replaced`, columnNames > 200],
  [
    'OBJ-053',
    `a column that counts has no field and is called Count_, unless it has a name of its own: ${countingColumns.unnamed} times`,
    countingColumns.unnamed > 2 && countingColumns.withField === 0,
  ],
  [
    'PRP-017',
    'Balance at Date and Net Change of table 15 differ in UPPERLIMIT only, stored as OnlyMaxLimit',
    upperLimitsIn('Balance at Date') === 1 && upperLimitsIn('Net Change') === 0,
  ],
  [
    'RES-003',
    'a field wins over a platform function without parameters: TableName on a page of table Field',
    /\bTableName\b/.test(listingOf('page-6218')) &&
      /Rec\.GetFieldValueSafe\(3, NavType\.Text\)/.test(compiledOf('page-6218')) &&
      !/ALTableName/.test(compiledOf('page-6218')),
  ],
  [
    'EXP-022',
    `a record field may be passed by reference: ${compiled.fieldsByReference} times`,
    compiled.fieldsByReference > 1000,
  ],
  [
    'DCL-012',
    `the translator's note is stored as language 1: ${compiled.translatorNotes} times`,
    compiled.translatorNotes > 1000,
  ],
  [
    'PRP-031',
    `a link calls its data item by name: ${names.reportByName} of ${names.reportByName + names.reportOtherwise} in reports, ${names.queryByName} of ${names.queryByName + names.queryOtherwise} in queries, ${names.queryFurtherAway} of them not the one just before`,
    names.reportByName > 1000 &&
      names.reportOtherwise <= 1 &&
      names.queryByName > 100 &&
      names.queryOtherwise === 0 &&
      names.queryFurtherAway > 0,
  ],
  [
    'PRP-031',
    `LinkTable is the variable name of an element: ${names.xmlportByVariable} times, ${names.xmlportOtherwise} times not; ${names.xmlportNotElement} times no element has that name in the XML`,
    names.xmlportByVariable > 30 && names.xmlportOtherwise === 0 && names.xmlportNotElement > 10,
  ],
  [
    'RES-015',
    `a data item is named in the code of ${names.reportsNamingItems} reports and by ${names.columnsNamingItems} columns, a table element in the code of ${names.xmlportsNamingElements} XMLports`,
    names.reportsNamingItems > 200 && names.columnsNamingItems > 50 && names.xmlportsNamingElements > 5,
  ],
  [
    'DCL-041',
    `parameters of ${events.subscribers} subscribers have the names of the publisher's: ${events.sameName}, ${events.otherPlace} of them at another place; ${events.otherName} do not`,
    events.sameName > 600 && events.otherPlace > 50 && events.otherName === 0,
  ],
  [
    'DCL-047',
    `${events.withoutVar} of them leave out the publisher's VAR, among them that of the approval of customers, and ${events.addedVar} adds one`,
    events.withoutVar > 10 &&
      events.addedVar === 1 &&
      /^OnSendCustomerForApproval\(VAR Customer : /m.test(listingOf('codeunit-1535')) &&
      /^RunWorkflowOnSendCustomerForApproval\(Customer : /m.test(listingOf('codeunit-1520')),
  ],
  [
    'DCL-026',
    'EXIT without a value returns the named value: ConflictDetected of codeunit 5303',
    /return ;/.test(compiledBody('codeunit-5303', 'ConflictDetected')) &&
      /return \(\\u03b2scope\.isConflict\);/.test(compiledOf('codeunit-5303')),
  ],
  [
    'STM-043',
    `SKIP, BREAK and QUIT leave by themselves, in a function too: ${leaving.withReturn} of ${leaving.calls} calls have a return behind them`,
    leaving.calls > 1000 &&
      leaving.withReturn === 0 &&
      /CurrReport\.Break\(\);/.test(compiledBody('report-715', 'PrintSalesDisc')),
  ],
  [
    'PRP-054',
    'empty members count: Page and Query behind eight empty ones are 8 and 9 on page 6710',
    /@",,,,,,,,Page,Query"/.test(compiledOf('page-6710')) &&
      /SourceObjectType = SourceObjectType::Query/.test(listingOf('page-6710')) &&
      /sourceObjectType==9/.test(compiledOf('page-6710')) &&
      /sourceObjectType==8/.test(compiledOf('page-6710')),
  ],
  [
    'PRP-055',
    'comparisons are split at &, each with a member of its own: 5 and 6 in table 5090; and a member may contain &',
    /FilterType="FILTER" FilterValue="&lt;&gt;5&amp;&lt;&gt;6"/.test(metadataOf('table-5090')) &&
      tables.some((table) => /OptionString="[^"]*\w &amp; \w/.test(table)),
  ],
  [
    'PRP-007',
    'keywords stand in names: field End Date, members Title Case and Begin-Total',
    tables.some((table) => / Name="End Date"/.test(table)) &&
      tables.some((table) => /OptionString="[^"]*Title Case/.test(table)) &&
      tables.some((table) => /OptionString="[^"]*Begin-Total/.test(table)),
  ],
  [
    'OBJ-013',
    `${otherFieldGroups} of ${fieldGroups} field groups is not called DropDown or Brick`,
    fieldGroups > 200 && otherFieldGroups === 1,
  ],
  [
    'OBJ-034',
    `each of ${decimalColumns} Decimal columns gets a second field, called after it with Format: ${decimalFormats}, and ${integerFormats} Integer columns do`,
    decimalFormats > 3000 &&
      decimalFormats === decimalColumns &&
      integerFormats === 0 &&
      reports.some((report) => /<DecimalFormatter>(\w+)Format<[\s\S]*?<FriendlyFieldName>\1Format</.test(report)),
  ],
  [
    'OBJ-035',
    `Visual Basic starts in column 1 in ${reportsWithBasic} of ${reports.length} layouts`,
    reportsWithBasic > 600,
  ],
  [
    'OBJ-070',
    `${menuItems} menu items name an object by type and number, and the MenuSuite has no code`,
    menuItems > 1500 && !hasListing('menusuite-1010'),
  ],
  ['LEX-004', `the longest name has ${compiled.longestName} characters`, compiled.longestName === 128],
];
for (const [rule, what, isProven] of checks) {
  console.log(`${isProven ? 'ok  ' : 'FAIL'} ${rule} ${what}`);
}
process.exit(checks.every(([, , isProven]) => isProven) ? 0 : 1);
