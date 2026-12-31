import type { ProblemDescription } from '../checks/code-problem.ts';
import type { RuleFamily } from './rule-families.ts';

/** The worst first. */
export const SEVERITIES = ['error', 'warning', 'hint'] as const;
export type Severity = (typeof SEVERITIES)[number];

interface RuleDescription extends ProblemDescription {
  family: RuleFamily;
  /** The rule that gave the idea, by its number there. */
  after?: string;
  /** How serious it is unless the project says otherwise. */
  look: 'warning' | 'hint';
  /** Not shown in test code (OBJ-066). */
  isNormalInTests?: true;
  /** Only a check of the whole project can answer it, and what it finds is faded (RES-030). */
  isAboutProject?: true;
  /** It marks a declaration or the head of a function, and no comment in the body stands above those. */
  marksDeclaration?: true;
  /** By what a baseline knows it again, when the marked code does not tell: the details of its message, alone or with that code. */
  toldBy?: 'details' | 'code and details';
  /** More than this is found, unless the project says another number. Rules without one take none. */
  limit?: number;
  /** What it looks for. */
  finds: string;
}

/** The checks that a project switches on with its rule file: they judge what compiles (ADR 0006). */
export const codeRules = {
  'field-not-calculated': {
    rule: 'SEM-051',
    family: 'ms:design',
    after: 'AA0211',
    message: "'{0}' is neither a FlowField nor a BLOB, so it cannot be calculated.",
    look: 'warning',
    finds: 'CALCFIELDS or SETAUTOCALCFIELDS on a field that is neither a FlowField nor a BLOB',
  },
  'text-too-long': {
    rule: 'SEM-062',
    family: 'ms:design',
    after: 'AA0139',
    message: 'This can have {0} characters, and there is room for {1}. If it does, the program stops with an error.',
    look: 'warning',
    finds: 'texts that may be longer than the variable or field they are assigned to',
  },
  'page-in-transaction': {
    rule: 'SEM-074',
    family: 'cal:transactions',
    message: 'No page can wait for the user after a write. COMMIT before it, or open it first.',
    look: 'warning',
    finds: 'RUNMODAL of a page, or of a report with its request page, after a write without COMMIT',
  },
  'run-result-in-transaction': {
    rule: 'SEM-074',
    family: 'cal:transactions',
    message: 'The result of CODEUNIT.RUN cannot be used after a write. COMMIT before it, or do not ask for the result.',
    look: 'warning',
    finds: 'IF CODEUNIT.RUN after a write without COMMIT',
  },
  'write-in-try-function': {
    rule: 'SEM-075',
    family: 'alcops:platform',
    after: 'PC0040',
    message:
      '{0} is an error here when the result of the try function is used, unless the server allows it. Then a failure does not undo it.',
    look: 'warning',
    isNormalInTests: true,
    finds: 'INSERT, MODIFY, DELETE and the like in a try function',
  },
  'temporary-record-for-page': {
    rule: 'SEM-061',
    family: 'alcops:platform',
    after: 'PC0036',
    message: "'{0}' is temporary, and the help says that SETRECORD cannot use such a record.",
    look: 'hint',
    finds: 'SETRECORD with a temporary record',
  },
  'fields-do-not-fit': {
    rule: 'SEM-054',
    family: 'alcops:platform',
    after: 'PC0020',
    message: 'TRANSFERFIELDS fails: field {0} is {1} in one table and {2} in the other.',
    look: 'warning',
    finds: 'TRANSFERFIELDS between tables that have different types under one field number',
  },
  'question-in-transaction': {
    rule: 'SEM-076',
    family: 'cal:transactions',
    message: 'Others wait for the locked records until the user has answered. Ask first, or COMMIT before {0}.',
    look: 'hint',
    isNormalInTests: true,
    finds: 'CONFIRM or STRMENU after a write or LOCKTABLE without COMMIT',
  },
  'too-many-key-values': {
    rule: 'SEM-053',
    family: 'alcops:platform',
    after: 'PC0013',
    message: "GET gets {2} values, but the primary key of table '{0}' has {1}.",
    look: 'warning',
    finds: 'GET with more values than the primary key has fields',
  },
  'filter-as-value': {
    rule: 'SEM-055',
    family: 'alcops:platform',
    after: 'PC0003',
    message: "SETRANGE takes '{0}' as a part of the value. Use SETFILTER for a filter.",
    look: 'warning',
    finds: 'SETRANGE with a filter, which it takes as a value',
  },
  'formula-in-one-language': {
    rule: 'SEM-056',
    family: 'ms:localizability',
    after: 'AA0462',
    message: "'{0}' is read in the language of the user. '<{0}>' means the same in every language.",
    look: 'warning',
    finds: 'date formulas without <…>, which are read in the language of the user',
  },
  'placeholder-without-value': {
    rule: 'SEM-057',
    family: 'ms:design',
    after: 'AA0131',
    message: 'There is no value for {0}, so it stays in the text.',
    look: 'warning',
    finds: 'texts with a placeholder, such as %2, that gets no value',
    toldBy: 'code and details', // one text may have several mistakes
  },
  'placeholders-differ': {
    rule: 'SEM-057',
    family: 'cal:translations',
    message: 'Unlike the original, the {0} text {1}.',
    look: 'warning',
    finds: 'translations with other placeholders than the original',
    marksDeclaration: true,
    toldBy: 'code and details', // one text may have several mistakes
  },
  'option-captions-differ': {
    rule: 'SEM-058',
    family: 'ms:localizability',
    after: 'AA0224',
    message: '{0} has {1} captions for {2} options.',
    look: 'warning',
    finds: 'more or fewer option captions than options',
    neverSilenced: true, // captions never stand in a function
  },
  'missing-translation': {
    rule: 'DCL-017',
    family: 'alcops:linter',
    after: 'LC0091',
    message: 'The {0} text is missing, so users read another language.',
    look: 'warning',
    isNormalInTests: true,
    finds:
      'texts and captions that lack one of the "languages" of the project, but not controls and fields without any caption',
    neverSilenced: true, // `{Locked}` says that nobody should translate a text (DCL-016)
    toldBy: 'details', // the marked language changes when somebody adds one
  },
  'untranslated-name': {
    rule: 'SEM-072',
    family: 'ms:localizability',
    after: 'AA0448',
    message: '{0} gives a name that is never translated. Users should see {1}.',
    look: 'warning',
    isNormalInTests: true,
    finds: 'names that are never translated, as from FIELDNAME, in texts for users',
  },
  'locked-after-reading': {
    rule: 'SEM-066',
    family: 'cal:transactions',
    message: 'What was read before may have changed since. Lock the table first, or read again.',
    look: 'hint',
    finds: 'LOCKTABLE after the table was read',
  },
  'commit-in-loop': {
    rule: 'SEM-073',
    family: 'cal:transactions',
    message: 'If a later round fails, what was committed here stays.',
    look: 'hint',
    isNormalInTests: true,
    finds: 'COMMIT in a loop',
  },
  'count-compared-with-zero': {
    rule: 'SEM-080',
    family: 'alcops:linter',
    after: 'LC0081',
    message: 'ISEMPTY answers this faster than COUNT.',
    look: 'hint',
    finds: 'COUNT compared with 0, where ISEMPTY is faster',
  },
  'calculated-in-loop': {
    rule: 'SEM-081',
    family: 'alcops:platform',
    after: 'PC0035',
    message: 'SETAUTOCALCFIELDS before the loop is faster than CALCFIELDS in every round.',
    look: 'hint',
    finds: 'CALCFIELDS in every round of a loop, where SETAUTOCALCFIELDS before it is faster',
  },
  'findfirst-before-loop': {
    rule: 'SEM-082',
    family: 'ms:design',
    after: 'AA0233',
    message: 'FINDFIRST is for a single record. Use FINDSET before a loop.',
    look: 'hint',
    finds: 'FINDFIRST before a loop, where FINDSET belongs',
  },
  'findset-without-loop': {
    rule: 'SEM-082',
    family: 'ms:design',
    after: 'AA0181',
    message:
      'FINDSET is for loops, and none follows. Use FINDFIRST for one record, or ISEMPTY to ask whether there is any.',
    look: 'hint',
    finds: 'FINDSET without a loop behind it',
  },
  'text-not-translatable': {
    rule: 'SEM-079',
    family: 'ms:localizability',
    after: 'AA0216',
    message: 'Users read this text, and nobody can translate it here. A text constant has every language.',
    look: 'warning',
    isNormalInTests: true,
    finds: 'words written directly in MESSAGE, ERROR or CONFIRM instead of in a text constant',
  },
  'key-changed-in-loop': {
    rule: 'SEM-077',
    family: 'cal:transactions',
    message:
      "The loop goes through the records by '{0}'. When it changes, NEXT goes on from the new place, and may pass over records.",
    look: 'hint',
    finds: 'loops that change a field of the key by which they go, and save the record',
  },
  'value-as-filter': {
    rule: 'SEM-078',
    family: 'alcops:platform',
    after: 'PC0019',
    message:
      "In '{0}' a sign such as & or * becomes a part of the filter. If you want this one value, SETRANGE takes it as it is.",
    look: 'hint',
    finds: 'SETFILTER with a field as the filter, whose value may hold signs such as & or *',
  },
  'needless-strsubstno': {
    rule: 'SEM-116',
    family: 'ms:design',
    after: 'AA0231',
    message: '{0} fills in the values itself, so STRSUBSTNO is not needed.',
    look: 'hint',
    finds: 'STRSUBSTNO in MESSAGE, ERROR or CONFIRM, which fill in values themselves',
  },
  'assigned-not-used': {
    rule: 'SEM-117',
    family: 'ms:design',
    after: 'AA0206',
    message: "'{0}' gets a value, and nothing reads it.",
    look: 'hint',
    finds: 'local variables that get values, and that nothing reads',
    marksDeclaration: true,
  },
  'name-hides-another': {
    rule: 'SEM-118',
    family: 'ms:design',
    after: 'AA0198',
    message: "'{0}' is also the name of {1}, which this hides.",
    look: 'hint',
    finds: 'local variables and parameters with the name of a global variable or a field',
    marksDeclaration: true,
  },
  'asserterror-outside-tests': {
    rule: 'SEM-115',
    family: 'ms:design',
    after: 'AA0161',
    message: 'ASSERTERROR is meant for tests: it stops with an error when the statement behind it has none.',
    look: 'hint',
    isNormalInTests: true,
    finds: 'ASSERTERROR in code that is no test',
  },
  'object-by-number': {
    rule: 'SEM-114',
    family: 'alcops:linter',
    after: 'LC0003',
    message: '{1}::"…" says which object {0} is, and is found when somebody searches for its uses.',
    look: 'hint',
    finds: 'objects that are run by number, as in PAGE.RUN(21)',
  },
  'nested-with': {
    rule: 'SEM-111',
    family: 'ms:readability',
    after: 'AA0040',
    message: 'A WITH in another WITH: nobody sees which record a name belongs to.',
    look: 'hint',
    finds: 'WITH inside of another WITH',
  },
  'compared-with-true': {
    rule: 'SEM-112',
    family: 'ms:readability',
    message: 'The value is a Boolean already: {0}.',
    look: 'hint',
    finds: 'Boolean values compared with TRUE or FALSE',
  },
  'temporary-without-temp': {
    rule: 'SEM-119',
    family: 'ms:readability',
    after: 'AA0073',
    message: "'{0}' is a temporary record, and its name does not say so.",
    look: 'hint',
    finds: 'temporary records without Temp in their name',
    marksDeclaration: true,
  },
  'needless-begin': {
    rule: 'SEM-113',
    family: 'ms:readability',
    after: 'AA0005',
    message: 'BEGIN and END stand around a single statement.',
    look: 'hint',
    finds: 'BEGIN and END around a single statement',
  },
  'complex-function': {
    rule: 'SEM-110',
    family: 'alcops:linter',
    after: 'LC0090',
    message: "'{0}' is hard to follow: {1} points, and the limit is {2}.",
    look: 'hint',
    limit: 15,
    finds: 'functions and triggers with many conditions and loops in one another',
    marksDeclaration: true,
  },
  'unused-object': {
    rule: 'RES-030',
    family: 'cal:unused',
    message: 'Nothing in this project uses {0}.',
    look: 'hint',
    isAboutProject: true,
    finds:
      'objects that nothing in the project uses. Web services, job queues, layouts in the database and extensions are not seen',
  },
  'unused-field': {
    rule: 'RES-030',
    family: 'cal:unused',
    message: "Nothing in this project uses field '{0}'.",
    look: 'hint',
    isAboutProject: true,
    finds: 'fields that nothing in the project uses. Web services, layouts in the database and extensions are not seen',
  },
  'unused-function': {
    rule: 'RES-030',
    family: 'cal:unused',
    message: "Nothing in this project uses function '{0}'.",
    look: 'hint',
    isAboutProject: true,
    finds:
      'functions that others may call, but nothing in the project does. Web services, job queues and extensions are not seen',
  },
  'useless-silencing': {
    rule: 'FMT-061',
    family: 'cal:unused',
    message: "Nothing is found here that this comment silences: '{0}'.",
    look: 'hint',
    finds: 'comments // cal-off and // cal-ignore-rule that silence nothing any more',
    neverSilenced: true,
  },
} satisfies Record<string, RuleDescription>;

export type RuleCode = keyof typeof codeRules;

const descriptions: Record<RuleCode, RuleDescription> = codeRules;

export const isRuleCode = (code: string): code is RuleCode => Object.hasOwn(codeRules, code);

export const ruleCodes: readonly RuleCode[] = Object.keys(codeRules).filter(isRuleCode);

export const isNormalInTests = (code: string): boolean =>
  isRuleCode(code) && descriptions[code].isNormalInTests === true;

/** Found only in a check of the whole project: an open document cannot say it about itself. */
export const isAboutProject = (code: string): boolean => isRuleCode(code) && descriptions[code].isAboutProject === true;

export const marksDeclaration = (code: RuleCode): boolean => descriptions[code].marksDeclaration === true;

export const toldBy = (code: string): RuleDescription['toldBy'] =>
  isRuleCode(code) ? descriptions[code].toldBy : undefined;

export const usualSeverity = (code: RuleCode): Severity => descriptions[code].look;

export const familyOf = (code: RuleCode): RuleFamily => descriptions[code].family;

/** Undefined for a rule that has no limit. */
export const usualLimit = (code: RuleCode): number | undefined => descriptions[code].limit;

/** The rule that gave the idea, such as `AA0211`. */
export const modelOf = (code: RuleCode): string | undefined => descriptions[code].after;
