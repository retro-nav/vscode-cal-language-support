export { type LanguageText, textConstant } from './declarations/constant.ts';
export * from './declarations/declarations.ts';
export { CalDocument, type Edit, type Placed, applyEdits, childrenOf } from './document/document.ts';
export {
  type Detected,
  decode,
  detectEncoding,
  encode,
  knownCodePages,
  knownEncodings,
  hasLaterObject,
  looksLikeCal,
} from './files/encoding.ts';
export { Green, type NodeProblem, type ProblemCode, problems } from './syntax/green.ts';
export { SyntaxKind, isReservedWord, isTrivia, kindName } from './syntax/kinds.ts';
export { compareTexts } from './text/compare-texts.ts';
export { foldCase } from './text/fold-case.ts';
export { Lines } from './text/lines.ts';
export type { TextRange } from './text/text-range.ts';
export { type OutlineItem, outline } from './features/structure/outline.ts';
export { covers, pathTo } from './document/place-queries.ts';
export { functionRange } from './features/structure/function-range.ts';
export { hasSoundHeaders } from './features/structure/headers.ts';
export { type Fold, folds, selections } from './features/structure/ranges.ts';
export { Parser } from './parser/structure.ts';
export { Binder } from './meaning/binding/binder.ts';
export * from './meaning/binding/binding.ts';
export { hiddenBy, isFunction } from './meaning/binding/call-forms.ts';
export { declaredNamesOf, findObject } from './meaning/binding/object-lookup.ts';
export * from './features/looks/colours.ts';
export * from './features/rules/checks/call-problems.ts';
export * from './features/checks/code-problem.ts';
export { type TestCodeSigns, testCodeSigns } from './features/checks/test-code.ts';
export * from './features/rules/checks/translation-problems.ts';
export * from './features/rules/checks/record-hints.ts';
export * from './features/reported/problem-list.ts';
export * from './features/reported/problem-words.ts';
export * from './features/rules/code-rules.ts';
export * from './features/reported/reported-problems.ts';
export * from './features/unused/file-uses.ts';
export * from './features/unused/unused-in-project.ts';
export * from './features/unused/unused-finding.ts';
export { Routines } from './features/checks/routines.ts';
export { isRunByPlatform } from './features/checks/run-by-platform.ts';
export * from './features/checks/semantic-problems.ts';
export { syntaxProblems } from './features/checks/syntax-problems.ts';
export * from './features/checks/type-problems.ts';
export { unreachableCode } from './features/checks/unreachable-code.ts';
export * from './meaning/typing/expression-types.ts';
export * from './features/completion/completion.ts';
export * from './features/completion/declaring.ts';
export * from './features/fixes/quick-fixes.ts';
export * from './features/rename/rename-edits.ts';
export * from './features/rename/rename-target.ts';
export { familyOf, modelOf, usualLimit } from './features/rules/code-rules.ts';
export { FilePattern, pathParts } from './features/rules/file-pattern.ts';
export { type RuleFamily, familyNames, ruleFamilies } from './features/rules/rule-families.ts';
export { newRuleFile } from './features/rules/new-rule-file.ts';
export {
  type ProjectSetting,
  type SettingChoice,
  type SettingInput,
  changeSetting,
  projectSettings,
} from './features/rules/project-settings.ts';
export {
  type ProjectFacts,
  ENCODINGS,
  RULE_FILE,
  aboutEncoding,
  type RuleFile,
  type RuleFileResult,
  type WrittenPattern,
  type WrittenProject,
  checkSettings,
  readRuleFile,
} from './features/rules/rule-file.ts';
export { type CheckSettings, type RuleSetting, type RuleSettings, everyRule } from './features/rules/rule-judge.ts';
export * from './features/signature/signature.ts';
export { unproven } from './meaning/binding/call-forms.ts';
export { identifier } from './declarations/names.ts';
export * from './features/completion/snippets.ts';
export * from './meaning/binding/events.ts';
export * from './files/files.ts';
export * from './features/hover/formulas.ts';
export * from './features/looks/hints.ts';
export * from './meaning/meanings.ts';
export * from './features/structure/pairs.ts';
export * from './declarations/number-ranges.ts';
export * from './platform/platform.ts';
export { type PlatformProperty, platformProperty, triggerOf, valuesOf } from './platform/property-catalog.ts';
export { type PropertyAt, columnOf, propertyAt, propertyNames } from './features/properties/property-position.ts';
export { type ValueOffer, valueOffer } from './features/properties/property-offer.ts';
export { type Label, labelAt } from './features/hover/labels.ts';
export { valueKind } from './parser/property-kinds.ts';
export * from './meaning/scopes/scopes.ts';
export { NOTE } from './declarations/text-constants.ts';
export * from './platform/type-rules.ts';
export * from './platform/types.ts';
export * from './meaning/binding/values.ts';
export {
  BASELINE_FILE,
  Baseline,
  type BaselineResult,
  type Comparison,
  readBaseline,
} from './features/baseline/baseline.ts';
export { type FindingKey, FindingKeys, keyText, onOneLine } from './features/baseline/finding-key.ts';
export type { JsonMistake } from './features/json/json-checker.ts';
export type { OutlineKind } from './features/structure/outline-entries.ts';
