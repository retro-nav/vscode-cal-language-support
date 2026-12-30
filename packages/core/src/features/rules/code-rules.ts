import type { ProblemDescription } from '../checks/code-problem.ts';
import type { RuleFamily } from './rule-families.ts';

export type Severity = 'error' | 'warning' | 'hint';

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
  },
  'placeholders-differ': {
    rule: 'SEM-057',
    family: 'cal:translations',
    message: 'Unlike the original, the {0} text {1}.',
    look: 'warning',
    finds: 'translations with other placeholders than the original',
  },
  'option-captions-differ': {
    rule: 'SEM-058',
    family: 'ms:localizability',
    after: 'AA0224',
    message: '{0} has {1} captions for {2} options.',
    look: 'warning',
    finds: 'more or fewer option captions than options',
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
  'complex-function': {
    rule: 'SEM-110',
    family: 'alcops:linter',
    after: 'LC0090',
    message: "'{0}' is hard to follow: {1} points, and the limit is {2}.",
    look: 'hint',
    limit: 15,
    finds: 'functions and triggers with many conditions and loops in one another',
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
    finds: 'comments // cal-off that silence nothing any more',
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

export const usualSeverity = (code: RuleCode): Severity => descriptions[code].look;

export const familyOf = (code: RuleCode): RuleFamily => descriptions[code].family;

/** Undefined for a rule that has no limit. */
export const usualLimit = (code: RuleCode): number | undefined => descriptions[code].limit;

/** The rule that gave the idea, such as `AA0211`. */
export const modelOf = (code: RuleCode): string | undefined => descriptions[code].after;
