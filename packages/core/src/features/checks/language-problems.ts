import type { ProblemDescription } from './code-problem.ts';

/** What C/SIDE refuses, and code that is never used or reached: always shown, no project has to ask for it (ADR 0006). */
export const languageProblems = {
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
  'unused-variable': {
    rule: 'SEM-090',
    message: "The variable '{0}' is never used.",
    look: 'faded',
    dependsOn: 'function',
  },
  'unused-parameter': {
    rule: 'SEM-091',
    message: "The parameter '{0}' is never used in this function.",
    look: 'faded',
    dependsOn: 'function',
  },
  // It never stands in a function, and only there comments silence something.
  'unused-global': {
    rule: 'SEM-093',
    message: "Nothing in this object uses '{0}'.",
    look: 'faded',
    neverSilenced: true,
  },
  'unused-local-function': {
    rule: 'SEM-094',
    message: "Nothing in this object calls the local function '{0}'.",
    look: 'faded',
    dependsOn: 'object',
  },
  'unreachable-code': { rule: 'SEM-092', message: 'This code never runs.', look: 'faded' },
  'obsolete-name': { rule: 'OBJ-014', message: "'{0}' is obsolete: {1}.", look: 'struck' },
  'incomplete-silencing': {
    rule: 'FMT-061',
    message: 'To silence something here, write {0}',
    look: 'warning',
    neverSilenced: true,
  },
  'cannot-be-silenced': {
    rule: 'FMT-061',
    message: "This comment cannot silence '{0}'.",
    look: 'warning',
    neverSilenced: true,
  },
} satisfies Record<string, ProblemDescription>;
