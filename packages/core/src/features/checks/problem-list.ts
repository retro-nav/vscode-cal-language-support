/** `struck`: a name that is on its way out. `hint`: it works, and there is something better. */
export type Look = 'warning' | 'hint' | 'faded' | 'struck';

interface ProblemDescription {
  rule: string;
  message: string;
  /** An error, unless it says otherwise: C/SIDE accepts these. */
  look?: Look;
  /** Not shown in test code (OBJ-066). */
  isNormalInTests?: true;
  /** What a code rule looks for. Only code rules have it: they judge what compiles, and only where a project has a rule file (ADR 0006). */
  finds?: string;
}

/** What is shown to users beside the errors of syntax. What other checks find is only measured, until it is proven that C/SIDE rejects it (OQ-15). */
export const reportedProblems = {
  'unknown-name': { rule: 'SEM-003', message: "There is no '{0}' that can be used here." },
  'duplicate-name': { rule: 'SEM-004', message: "'{0}' is declared twice in one place." },
  'too-few-arguments': { rule: 'SEM-008', message: "Too few arguments: '{0}' takes {1}, and here: {2}." },
  'too-many-arguments': { rule: 'SEM-008', message: "Too many arguments: '{0}' takes {1}, and here: {2}." },
  'condition-not-boolean': { rule: 'SEM-007', message: "The condition '{0}' is {2}; it has to be TRUE or FALSE." },
  'exit-with-value': {
    rule: 'SEM-010',
    message: 'EXIT cannot give a value here, because no return value is declared.',
  },
  'publisher-with-code': { rule: 'SEM-011', message: 'An event publisher cannot have code, only comments.' },
  'publisher-with-variables': { rule: 'SEM-011', message: 'An event publisher cannot have local variables.' },
  'publisher-with-return-value': { rule: 'SEM-011', message: 'An event publisher cannot have a return value.' },
  'try-function-with-return-value': {
    rule: 'SEM-013',
    message: 'A TryFunction cannot declare a return value: it always returns whether it succeeded.',
  },
  'case-on-record': { rule: 'SEM-014', message: "CASE cannot compare the record '{0}'; name one of its fields." },
  'array-too-large': { rule: 'SEM-015', message: 'An array has at most 10 dimensions and 1,000,000 elements.' },
  'subscriber-with-return-value': { rule: 'SEM-017', message: 'An event subscriber cannot have a return value.' },
  'unused-variable': { rule: 'SEM-090', message: "The variable '{0}' is never used.", look: 'faded' },
  'unused-parameter': {
    rule: 'SEM-091',
    message: "The parameter '{0}' is never used in this function.",
    look: 'faded',
  },
  'unreachable-code': { rule: 'SEM-092', message: 'This code never runs.', look: 'faded' },
  'field-not-calculated': {
    rule: 'SEM-051',
    message: "'{0}' is neither a FlowField nor a BLOB, so it cannot be calculated.",
    look: 'warning',
    finds: 'CALCFIELDS or SETAUTOCALCFIELDS on a field that is neither a FlowField nor a BLOB',
  },
  'too-many-key-values': {
    rule: 'SEM-053',
    message: "GET gets {2} values, but the primary key of table '{0}' has {1}.",
    look: 'warning',
    finds: 'GET with more values than the primary key has fields',
  },
  'filter-as-value': {
    rule: 'SEM-055',
    message: "SETRANGE takes '{0}' as a part of the value. Use SETFILTER for a filter.",
    look: 'warning',
    finds: 'SETRANGE with a filter, which it takes as a value',
  },
  'formula-in-one-language': {
    rule: 'SEM-056',
    message: "'{0}' is read in the language of the user. '<{0}>' means the same in every language.",
    look: 'warning',
    finds: 'date formulas without <…>, which are read in the language of the user',
  },
  'placeholder-without-value': {
    rule: 'SEM-057',
    message: 'There is no value for {0}, so it stays in the text.',
    look: 'warning',
    finds: 'texts with a placeholder, such as %2, that gets no value',
  },
  'placeholders-differ': {
    rule: 'SEM-057',
    message: 'Unlike the original, the {0} text {1}.',
    look: 'warning',
    finds: 'translations with other placeholders than the original',
  },
  'option-captions-differ': {
    rule: 'SEM-058',
    message: '{0} has {1} captions for {2} options.',
    look: 'warning',
    finds: 'more or fewer option captions than options',
  },
  'untranslated-name': {
    rule: 'SEM-072',
    message: '{0} gives a name that is never translated. Users should see {1}.',
    look: 'warning',
    isNormalInTests: true,
    finds: 'names that are never translated, as from FIELDNAME, in texts for users',
  },
  'locked-after-reading': {
    rule: 'SEM-066',
    message: 'What was read before may have changed since. Lock the table first, or read again.',
    look: 'hint',
    finds: 'LOCKTABLE after the table was read',
  },
  'commit-in-loop': {
    rule: 'SEM-073',
    message: 'If a later round fails, what was committed here stays.',
    look: 'hint',
    isNormalInTests: true,
    finds: 'COMMIT in a loop',
  },
  'count-compared-with-zero': {
    rule: 'SEM-080',
    message: 'ISEMPTY answers this faster than COUNT.',
    look: 'hint',
    finds: 'COUNT compared with 0, where ISEMPTY is faster',
  },
  'calculated-in-loop': {
    rule: 'SEM-081',
    message: 'SETAUTOCALCFIELDS before the loop is faster than CALCFIELDS in every round.',
    look: 'hint',
    finds: 'CALCFIELDS in every round of a loop, where SETAUTOCALCFIELDS before it is faster',
  },
  'findfirst-before-loop': {
    rule: 'SEM-082',
    message: 'FINDFIRST is for a single record. Use FINDSET before a loop.',
    look: 'hint',
    finds: 'FINDFIRST before a loop, where FINDSET belongs',
  },
  'findset-without-loop': {
    rule: 'SEM-082',
    message:
      'FINDSET is for loops, and none follows. Use FINDFIRST for one record, or ISEMPTY to ask whether there is any.',
    look: 'hint',
    finds: 'FINDSET without a loop behind it',
  },
  'obsolete-name': { rule: 'OBJ-014', message: "'{0}' is obsolete: {1}.", look: 'struck' },
  'incomplete-silencing': {
    rule: 'FMT-061',
    message: 'To silence a problem here, write its code and the reason: // cal-off unknown-name: why',
    look: 'warning',
  },
  'cannot-be-silenced': { rule: 'FMT-061', message: "A comment cannot silence '{0}'.", look: 'warning' },
} satisfies Record<string, ProblemDescription>;

export type ReportedProblemCode = keyof typeof reportedProblems;

/** A check that a project switches on with its rule file. */
export type RuleCode = {
  [Code in ReportedProblemCode]: (typeof reportedProblems)[Code] extends { finds: string } ? Code : never;
}[ReportedProblemCode];

export type Severity = 'error' | 'warning' | 'hint';

const knownProblem = (code: string): ProblemDescription | undefined =>
  isReportedCode(code) ? reportedProblems[code] : undefined;

export const isReportedCode = (code: string): code is ReportedProblemCode => Object.hasOwn(reportedProblems, code);

export const isRuleCode = (code: string): code is RuleCode => knownProblem(code)?.finds !== undefined;

export const ruleCodes: readonly RuleCode[] = Object.keys(reportedProblems).filter(isRuleCode);

export const isNormalInTests = (code: string): boolean => knownProblem(code)?.isNormalInTests === true;

/** How it is shown; undefined for an error. */
export const lookOf = (code: string): Look | undefined => knownProblem(code)?.look;

/** How serious a rule is unless the project says otherwise. */
export const usualSeverity = (code: RuleCode): Severity =>
  reportedProblems[code].look === 'hint' ? 'hint' : 'warning';
