import type { RuleCode } from '../../packages/core/src/index.ts';

/** What the page about the rules shows for one of them. `rule-page.test.ts` checks that `before` is found and `after` is not. */
export interface RuleExample {
  before: string;
  after: string;
  /** Beyond what the rule finds: why somebody should care. */
  why: string;
  /** What Microsoft's own application has of it. The numbers are those of chapter 10. */
  inCronus: string;
  /** What the example is: statements, whole functions, global variables, or fields of a table. */
  is?: 'statements' | 'functions' | 'globals' | 'fields';
}

export const ruleExamples: Record<RuleCode, RuleExample> = {
  'field-not-calculated': {
    why: 'The statement stops with an error as soon as it runs.',
    inCronus: '0 of 1,965 calls',
    before: 'Customer.CALCFIELDS(Name);',
    after: 'Customer.CALCFIELDS(Balance);',
  },
  'text-too-long': {
    why: 'NAV does not cut a text that is too long. It works with the data of the test, and stops with an error at the first customer with a long name.',
    inCronus: '50',
    before: 'ShortName := Customer.Name;',
    after: 'ShortName := COPYSTR(Customer.Name,1,MAXSTRLEN(ShortName));',
  },
  'page-in-transaction': {
    why: 'NAV refuses to wait for a user while records are locked, and the user sees that as an error.',
    inCronus: '0 of 2,213',
    before: 'Customer.INSERT;\nPAGE.RUNMODAL(PAGE::"Customer Card",Customer);',
    after: 'Customer.INSERT;\nCOMMIT;\nPAGE.RUNMODAL(PAGE::"Customer Card",Customer);',
  },
  'run-result-in-transaction': {
    why: 'Whoever asks for the result wants to go on after an error, and then NAV could not undo what was written before.',
    inCronus: '0',
    before: 'Customer.MODIFY;\nIF NOT CODEUNIT.RUN(CODEUNIT::"Send Letter") THEN\n  MESSAGE(LateMsg,Customer.Name);',
    after:
      'Customer.MODIFY;\nCOMMIT;\nIF NOT CODEUNIT.RUN(CODEUNIT::"Send Letter") THEN\n  MESSAGE(LateMsg,Customer.Name);',
  },
  'write-in-try-function': {
    why: 'By default the server forbids it when the result of the function is used. Where `DisableWriteInsideTryFunctions` allows it, what was written stays, although the function failed.',
    inCronus: '0 in 138 functions',
    is: 'functions',
    before: '[TryFunction]\nPROCEDURE TryRegister@1();\nBEGIN\n  Customer.INSERT;\n  Check(Customer);\nEND;',
    after: '[TryFunction]\nPROCEDURE TryRegister@1();\nBEGIN\n  Check(Customer);\nEND;',
  },
  'temporary-record-for-page': {
    why: 'The help says that the page cannot use such a record. Microsoft does it all the same, so this is a hint: see whether the page shows the right record.',
    inCronus: '6 of 152',
    before: 'CustomerCard.SETRECORD(TempCustomer);',
    after: 'CustomerCard.SETRECORD(Customer);',
  },
  'fields-do-not-fit': {
    why: 'Fields are paired by number, and only `Text` and `Code` are converted. It stops with an error as soon as it runs.',
    inCronus: '0 of 555',
    before: 'Vendor.TRANSFERFIELDS(Customer);',
    after: 'Vendor.Name := Customer.Name;',
  },
  'question-in-transaction': {
    why: 'What was written or locked stays locked until the user answers, and they may be at lunch.',
    inCronus: '4 of 1,110',
    before: 'Customer.LOCKTABLE;\nIF CONFIRM(SureQst) THEN\n  Customer.DELETEALL;',
    after: 'IF CONFIRM(SureQst) THEN BEGIN\n  Customer.LOCKTABLE;\n  Customer.DELETEALL;\nEND;',
  },
  'too-many-key-values': {
    why: 'The statement stops with an error as soon as it runs. Fewer values are allowed.',
    inCronus: '0 of 12,505',
    before: "Customer.GET('10000',1);",
    after: "Customer.GET('10000');",
  },
  'filter-as-value': {
    why: 'It looks for a customer whose name really is `A*`, and finds none.',
    inCronus: '0 of 24,563',
    before: "Customer.SETRANGE(Name,'A*');",
    after: "Customer.SETFILTER(Name,'A*');",
  },
  'formula-in-one-language': {
    why: 'A German user writes *30T* for thirty days, so for them `30D` is no date formula.',
    inCronus: '0 of 639',
    before: "DueDate := CALCDATE('30D',TODAY);",
    after: "DueDate := CALCDATE('<30D>',TODAY);",
  },
  'placeholder-without-value': {
    why: 'The user reads `%1` instead of a name.',
    inCronus: '25 of 11,525',
    before: 'MESSAGE(LateMsg);',
    after: 'MESSAGE(LateMsg,Customer.Name);',
  },
  'placeholders-differ': {
    why: 'Users of that language do not see the value, or read `%2`.',
    inCronus: 'not counted: it has one language',
    is: 'globals',
    before: "PaidMsg@1100 : TextConst 'ENU=%1 has paid %2.;DEU=%1 hat bezahlt.';",
    after: "PaidMsg@1100 : TextConst 'ENU=%1 has paid %2.;DEU=%1 hat %2 bezahlt.';",
  },
  'option-captions-differ': {
    why: 'Every caption behind the missing one stands at the wrong option.',
    inCronus: '2 of 1,921',
    is: 'fields',
    before:
      '{ 10  ;   ;Status              ;Option        ;OptionCaptionML=ENU=Open,Closed;\n                                               OptionString=Open,Released,Closed }',
    after:
      '{ 10  ;   ;Status              ;Option        ;OptionCaptionML=ENU=Open,Released,Closed;\n                                               OptionString=Open,Released,Closed }',
  },
  'missing-translation': {
    why: 'Users of that language read the text in another one. `cal-rules.yaml` says which languages a project has, here `languages: [ENU, DEU]`. Without that this rule finds nothing.',
    inCronus: 'not counted: it has one language',
    is: 'globals',
    before: "PaidMsg@1100 : TextConst 'ENU=Paid.';",
    after: "PaidMsg@1100 : TextConst 'ENU=Paid.;DEU=Bezahlt.';",
  },
  'untranslated-name': {
    why: 'Names of fields and tables are for developers. Captions are translated.',
    inCronus: '9',
    before: 'MESSAGE(LateMsg,Customer.FIELDNAME(Name));',
    after: 'MESSAGE(LateMsg,Customer.FIELDCAPTION(Name));',
  },
  'locked-after-reading': {
    why: 'Somebody else may have changed the record between reading and locking, and their change is overwritten.',
    inCronus: '14 of 913',
    before: 'Customer.FINDLAST;\nCustomer.LOCKTABLE;',
    after: 'Customer.LOCKTABLE;\nCustomer.FINDLAST;',
  },
  'commit-in-loop': {
    why: 'When the third customer fails, the first two are written, and whoever starts it again does them twice.',
    inCronus: '38 of 774',
    before: 'REPEAT\n  Customer.MODIFY;\n  COMMIT;\nUNTIL Customer.NEXT = 0;',
    after: 'REPEAT\n  Customer.MODIFY;\nUNTIL Customer.NEXT = 0;\nCOMMIT;',
  },
  'count-compared-with-zero': {
    why: 'The database counts all records, although one would be enough to know.',
    inCronus: '57 of 874',
    before: 'IF Customer.COUNT = 0 THEN\n  EXIT;',
    after: 'IF Customer.ISEMPTY THEN\n  EXIT;',
  },
  'calculated-in-loop': {
    why: 'Every round asks the database once more. Before the loop, the sums are read together with the records.',
    inCronus: '140 of 1,904',
    before:
      'IF Customer.FINDSET THEN\n  REPEAT\n    Customer.CALCFIELDS(Balance);\n    Total += Customer.Balance;\n  UNTIL Customer.NEXT = 0;',
    after:
      'Customer.SETAUTOCALCFIELDS(Balance);\nIF Customer.FINDSET THEN\n  REPEAT\n    Total += Customer.Balance;\n  UNTIL Customer.NEXT = 0;',
  },
  'findfirst-before-loop': {
    why: '`FINDFIRST` reads one record, and the loop has to ask again for the others.',
    inCronus: '61 of 3,173',
    before: 'IF Customer.FINDFIRST THEN\n  REPEAT\n    Total += 1;\n  UNTIL Customer.NEXT = 0;',
    after: 'IF Customer.FINDSET THEN\n  REPEAT\n    Total += 1;\n  UNTIL Customer.NEXT = 0;',
  },
  'findset-without-loop': {
    why: '`FINDSET` prepares many records, and only one is used.',
    inCronus: '0 of 2,752',
    is: 'functions',
    before:
      'PROCEDURE Show@1();\nVAR\n  OneCustomer@1000 : Record 50000;\nBEGIN\n  IF OneCustomer.FINDSET THEN\n    MESSAGE(OneCustomer.Name);\nEND;',
    after:
      'PROCEDURE Show@1();\nVAR\n  OneCustomer@1000 : Record 50000;\nBEGIN\n  IF OneCustomer.FINDFIRST THEN\n    MESSAGE(OneCustomer.Name);\nEND;',
  },
  'text-not-translatable': {
    why: 'Only text constants have several languages.',
    inCronus: '0 of 7,555',
    before: "MESSAGE('%1 is late.',Customer.Name);",
    after: 'MESSAGE(LateMsg,Customer.Name);',
  },
  'key-changed-in-loop': {
    why: '`NEXT` looks for the record behind the values that the record has now. Change a copy, or announce it with `FINDSET(TRUE,TRUE)`.',
    inCronus: '12',
    before:
      "Customer.SETCURRENTKEY(Name);\nIF Customer.FINDSET THEN\n  REPEAT\n    Customer.Name := 'Z';\n    Customer.MODIFY;\n  UNTIL Customer.NEXT = 0;",
    after:
      "Customer.SETCURRENTKEY(Name);\nIF Customer.FINDSET THEN\n  REPEAT\n    Customer2 := Customer;\n    Customer2.Name := 'Z';\n    Customer2.MODIFY;\n  UNTIL Customer.NEXT = 0;",
  },
  'value-as-filter': {
    why: 'A customer called *Smith & Sons* gives the filter `Smith` and `Sons`, which nobody passes.',
    inCronus: '147',
    before: 'Customer2.SETFILTER(Name,Customer.Name);',
    after: 'Customer2.SETRANGE(Name,Customer.Name);',
  },
  'needless-strsubstno': {
    why: 'It is one call more to read.',
    inCronus: '325 of 7,555',
    before: 'MESSAGE(STRSUBSTNO(LateMsg,Customer.Name));',
    after: 'MESSAGE(LateMsg,Customer.Name);',
  },
  'assigned-not-used': {
    why: 'Either it is left over, or somebody forgot to use it.',
    inCronus: '17',
    is: 'functions',
    before:
      'PROCEDURE Show@1();\nVAR\n  OldName@1000 : Text[50];\nBEGIN\n  OldName := Customer.Name;\n  MESSAGE(Customer.Name);\nEND;',
    after: 'PROCEDURE Show@1();\nBEGIN\n  MESSAGE(Customer.Name);\nEND;',
  },
  'name-hides-another': {
    why: 'Whoever reads the function believes that it changes the global variable.',
    inCronus: '2,613 of 213,677 local variables and parameters',
    is: 'functions',
    before: 'PROCEDURE Add@1(Total@1000 : Integer) : Integer;\nBEGIN\n  EXIT(Total + 1);\nEND;',
    after: 'PROCEDURE Add@1(OldTotal@1000 : Integer) : Integer;\nBEGIN\n  EXIT(OldTotal + 1);\nEND;',
  },
  'asserterror-outside-tests': {
    why: 'It is made for tests that expect an error. Ordinary code asks for the result, or uses a try function.',
    inCronus: '0',
    before: 'ASSERTERROR Customer.INSERT;',
    after: 'IF NOT Customer.INSERT THEN\n  MESSAGE(LateMsg,Customer.Name);',
  },
  'object-by-number': {
    why: 'Nobody knows all numbers by heart, and C/SIDE checks a name when it compiles.',
    inCronus: '0',
    before: 'PAGE.RUN(50000);',
    after: 'PAGE.RUN(PAGE::"Customer Card");',
  },
  'nested-with': {
    why: 'Both records may have a field `Name`. The inner one wins, and a new field can change that without a word.',
    inCronus: '4 of 4,110',
    before: 'WITH Customer DO\n  WITH Vendor DO\n    MESSAGE(Name);',
    after: 'WITH Vendor DO\n  MESSAGE(Name);',
  },
  'compared-with-true': {
    why: '`Blocked` and `NOT Blocked` are shorter and say the same.',
    inCronus: '70',
    before: 'IF Customer.Blocked = TRUE THEN\n  EXIT;',
    after: 'IF Customer.Blocked THEN\n  EXIT;',
  },
  'temporary-without-temp': {
    why: 'Whoever reads `OldCustomer.DELETEALL` far from the declaration has to know that no customer is lost.',
    inCronus: '68 among local variables',
    is: 'globals',
    before: 'OldCustomer@1100 : TEMPORARY Record 50000;',
    after: 'TempOldCustomer@1100 : TEMPORARY Record 50000;',
  },
  'needless-begin': {
    why: 'Two words and a line that say nothing.',
    inCronus: '709',
    before: 'IF Customer.Blocked THEN BEGIN\n  EXIT;\nEND;',
    after: 'IF Customer.Blocked THEN\n  EXIT;',
  },
  'complex-function': {
    why: 'Mistakes hide where nobody can keep all conditions in mind. The limit is an option, and is 3 in this example instead of 15. [How it counts](../specs/007-rule-sets.md#how-hard-a-function-is-to-follow).',
    inCronus: '1,610 of 55,587 functions',
    is: 'functions',
    before:
      'PROCEDURE Check@1();\nBEGIN\n  IF Customer.FIND THEN\n    IF Customer.Blocked THEN\n      IF Total > 0 THEN\n        MESSAGE(LateMsg,Customer.Name);\nEND;',
    after:
      'PROCEDURE Check@1();\nBEGIN\n  IF NOT Customer.FIND THEN\n    EXIT;\n  IF NOT Customer.Blocked THEN\n    EXIT;\n  IF Total > 0 THEN\n    MESSAGE(LateMsg,Customer.Name);\nEND;',
  },
  'unused-object': {
    why: 'Old code has to be read, compiled and upgraded too. **C/AL: Check the Whole Project**, **C/AL: Show Unused Code** and `cal-check` find it; typing does not.',
    inCronus: 'not counted: nobody uses all of the standard application',
    is: 'functions',
    before: '// No other object of the project names codeunit 50002.',
    after: '// The object is deleted, or something runs it.',
  },
  'unused-field': {
    why: 'As for objects. Before a field goes, look into the database: it may hold data.',
    inCronus: 'not counted',
    is: 'functions',
    before: '// No code, page, report or key names the field.',
    after: '// The field is deleted, or something shows it.',
  },
  'unused-function': {
    why: 'As for objects. A `LOCAL` function that nothing calls is faded in the editor, without any rule.',
    inCronus: 'not counted',
    is: 'functions',
    before: '// No code calls the function, and no event runs it.',
    after: '// The function is deleted, or something calls it.',
  },
  'useless-silencing': {
    why: 'The comment says that something is wrong here, and it no longer is.',
    inCronus: 'none: the comment is ours',
    before: '// cal-off commit-in-loop: each customer counts for itself\nCustomer.MODIFY;',
    after: 'Customer.MODIFY;',
  },
};
