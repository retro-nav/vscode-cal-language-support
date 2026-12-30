/** Rules that are switched together, named after the source of their ideas (ADR 0006), and what a rule file says about each. */
export const ruleFamilies = {
  'ms:design': 'After CodeCop, the rules of Microsoft for AL, and its guidelines for C/AL: design',
  'ms:localizability': 'After CodeCop and the guidelines: texts for users in several languages',
  'ms:readability': 'After CodeCop and the guidelines: code that is easy to read',
  'alcops:platform': 'After ALCops, a collection of the community for AL: what the platform does with the code',
  'alcops:linter': 'After ALCops: speed, translations, and code that is hard to follow',
  'cal:transactions': 'Our own: what is written, locked and undone together',
  'cal:translations': 'Our own: texts that differ between languages',
  'cal:unused': 'Our own: what nothing in the project uses',
} satisfies Record<`${string}:${string}`, string>;

export type RuleFamily = keyof typeof ruleFamilies;

export const isRuleFamily = (name: string): name is RuleFamily => Object.hasOwn(ruleFamilies, name);
export const familyNames: readonly RuleFamily[] = Object.keys(ruleFamilies).filter(isRuleFamily);
