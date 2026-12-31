import { applyEdits } from '../../document/document.ts';
import type { Edit } from '../../document/rereading.ts';
import type { JsonMistake } from '../json/json-checker.ts';
import { type JsonValue, changeJson, losesComment } from '../json/json-edit.ts';
import { type JsonNode, readJson } from '../json/json-tree.ts';
import {
  type RuleCode,
  type Severity,
  codeRules,
  familyOf,
  ruleCodes,
  usualLimit,
  usualSeverity,
  SEVERITIES,
} from './code-rules.ts';
import { foldCase } from '../../text/fold-case.ts';
import { projectOf } from './new-rule-file.ts';
import { type RuleFamily, familyNames, isRuleFamily, ruleFamilies } from './rule-families.ts';
import { ENCODINGS, type RuleFile, type WrittenProject, readRuleFile } from './rule-file.ts';
import { OBJECT_TYPES } from '../../declarations/object-declaration.ts';

/** One thing that a project can say in its rule file, for a list where it is seen and changed (F-RUL-10). */
export interface ProjectSetting {
  /** Where it stands in the file. */
  path: string[];
  /** Settings with the same one stand together. */
  group: string;
  title: string;
  about: string;
  /** What counts now, for people. */
  shown: string;
  /** What stands in the file, as `changeSetting` takes it: a list with commas between its items, in quotes where one has a comma itself, and nothing when it is missing. */
  written: string;
  input: SettingInput;
  /** Of a setting that the editor has too: the file says it, so the editor's own does not count. */
  isInFile?: boolean;
  /** What else can be said about a rule that is on. */
  more?: ProjectSetting[];
}
export interface SettingChoice {
  value: string;
  about?: string;
}
export type SettingInput =
  | { is: 'one of'; choices: SettingChoice[] }
  | { is: 'some of'; choices: SettingChoice[] }
  | { is: 'list' | 'folders' | 'number'; example: string };

type Project = Omit<ProjectSetting, 'group' | 'shown' | 'written'> & {
  read(file: RuleFile): readonly string[] | string | undefined;
  /** What counts without it. */
  without: string;
};

const yesOrNo = (value: boolean) => (value ? 'yes' : 'no');

const PROJECT: Project[] = [
  {
    path: ['files'],
    title: 'C/AL files',
    about: 'Where the C/AL files are, from the project folder on',
    input: { is: 'folders', example: 'Objects, Fixes/**/*.cal' },
    read: ({ files }) => files?.map(({ pattern }) => pattern),
    without: 'every folder',
  },
  {
    path: ['numberRanges'],
    title: 'Your own numbers',
    about: 'Objects and fields that are yours. Rules judge nothing else',
    input: { is: 'list', example: '50000..99999, 37' },
    read: ({ numberRanges }) => numberRanges,
    without: 'everything is yours',
  },
  {
    path: ['encoding'],
    title: 'Encoding of the exports',
    about: 'The code page (OEM) of the machine that runs C/SIDE',
    input: {
      is: 'one of',
      choices: ENCODINGS.map((value) => ({
        value,
        ...(value === 'auto' && { about: 'tells Unicode, 850 and 1252 apart' }),
      })),
    },
    read: ({ encoding }) => encoding,
    without: 'auto',
  },
  {
    path: ['languages'],
    title: 'Languages',
    about: 'Every text and caption should have them',
    input: { is: 'list', example: 'ENU, DEU' },
    read: ({ languages }) => languages,
    without: 'translations are not checked',
  },
  {
    path: ['completeWorkspace'],
    title: 'The whole database is here',
    about: 'Whether an object that is not in this folder is missing',
    input: {
      is: 'one of',
      choices: [
        { value: 'no', about: 'an object that is not here is not known, which is no error' },
        { value: 'yes', about: 'an object that is not here is missing' },
      ],
    },
    read: ({ completeWorkspace }) => (completeWorkspace === undefined ? undefined : yesOrNo(completeWorkspace)),
    without: 'no',
  },
  {
    path: ['tests', 'numberRanges'],
    title: 'Numbers of your test code',
    about: 'Beside what is recognised anyway. Some rules do not count there',
    input: { is: 'list', example: '90000..90999' },
    read: ({ tests }) => tests?.numberRanges,
    without: 'none',
  },
  {
    path: ['tests', 'versionTags'],
    title: 'Version tags of your test code',
    about: 'Whole tags in Version List, beside Test',
    input: { is: 'list', example: 'MYTEST, QA1.00' },
    read: ({ tests }) => tests?.versionTags,
    without: 'none',
  },
];

const SEVERITY_CHOICES: Record<'off' | Severity, string> = {
  off: 'not looked for',
  hint: 'shown quietly, and fails no build',
  warning: 'cal-check fails, unless --fail-on says otherwise',
  error: 'shown in red, and cal-check fails',
};
const severityInput = (usual?: Severity): SettingInput => ({
  is: 'one of',
  choices: (['off', ...SEVERITIES.toReversed()] as const).map((value) => ({
    value,
    about: value === usual ? `${SEVERITY_CHOICES[value]} (usual)` : SEVERITY_CHOICES[value],
  })),
});

/** As one line that `itemsOf` can take apart again. */
const lineOf = (value: readonly string[] | string = ''): string =>
  typeof value === 'string' ? value : value.map((item) => (item.includes(',') ? `"${item}"` : item)).join(', ');

const itemsOf = (line: string): string[] =>
  (line.match(/\s*"[^"]*"\s*|[^,]+/g) ?? []).map((item) => item.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);

/** All that the file can say, with what counts now; or why it says nothing. What it leaves out the editor may have in its own settings. */
export function projectSettings(
  text: string,
  editor: WrittenProject = {},
): { settings: ProjectSetting[] } | { mistakes: JsonMistake[] } {
  const result = readRuleFile(text);
  if ('mistakes' in result) {
    return result;
  }
  const { file } = result;
  const ofProject = PROJECT.map(({ read, without, ...setting }) => {
    const value = read(file);
    const written = lineOf(value);
    const ofEditor = value === undefined ? lineOf(read({ ...projectOf(editor), rules: {} })) : '';
    const other = ofEditor && ofEditor !== without ? `${ofEditor}, from your VS Code settings only` : without;
    return { ...setting, group: 'Project', written, shown: written || other, isInFile: value !== undefined };
  });
  const ofRules = familyNames.flatMap((family) => [
    familySetting(family, file),
    ...rulesOf(family).map((code) => ruleSetting(code, file)),
  ]);
  return { settings: [...ofProject, ...ofRules] };
}

const rulesOf = (family: RuleFamily) => ruleCodes.filter((code) => familyOf(code) === family);

function severityIn({ rules }: RuleFile, code: RuleCode): 'off' | Severity {
  const setting = rules[code] ?? {};
  return setting === 'off' ? 'off' : (setting.severity ?? usualSeverity(code));
}

function familySetting(family: RuleFamily, file: RuleFile): ProjectSetting {
  const all = rulesOf(family).map((code) => severityIn(file, code));
  const isOne = all.every((severity) => severity === all[0]);
  return {
    path: ['rules', family],
    group: family,
    title: `All of ${family}`,
    about: ruleFamilies[family],
    shown: isOne ? all[0] : 'mixed',
    written: isOne ? all[0] : '',
    input: severityInput(),
  };
}

function ruleSetting(code: RuleCode, file: RuleFile): ProjectSetting {
  const severity = severityIn(file, code);
  const more = severity === 'off' ? [] : limitsOf(code, file);
  return {
    path: ['rules', code],
    group: familyOf(code),
    title: code,
    about: codeRules[code].finds,
    shown: [severity, ...more.filter(({ written }) => written).map(({ shown }) => shown)].join(', '),
    written: severity,
    input: severityInput(usualSeverity(code)),
    more,
  };
}

function limitsOf(code: RuleCode, { rules }: RuleFile): ProjectSetting[] {
  const setting = rules[code] ?? {};
  const { objectTypes = [], numbers = [], limit } = setting === 'off' ? {} : setting;
  const usual = usualLimit(code);
  const isNamed = (type: string) => objectTypes.some((name) => foldCase(name) === foldCase(type));
  const types = OBJECT_TYPES.filter(isNamed).join(', ');
  const ranges = numbers.map(([from, to]) => (from === to ? `${from}` : `${from}..${to}`)).join(', ');
  const common = { group: familyOf(code) };
  return [
    ...(usual === undefined
      ? []
      : [
          {
            ...common,
            path: ['rules', code, 'limit'],
            title: 'Limit',
            about: 'More than this is found',
            shown: `limit ${limit ?? usual}`,
            written: `${limit ?? ''}`,
            input: { is: 'number' as const, example: `${usual}` },
          },
        ]),
    {
      ...common,
      path: ['rules', code, 'objectTypes'],
      title: 'Only in some types of objects',
      about: 'Without any it counts in all',
      shown: types || 'all',
      written: types,
      input: { is: 'some of', choices: OBJECT_TYPES.map((value) => ({ value })) },
    },
    {
      ...common,
      path: ['rules', code, 'numberRanges'],
      title: 'Only for some numbers',
      about: 'Of objects and fields. Without any it counts for all that are yours',
      shown: ranges || 'all',
      written: ranges,
      input: { is: 'list', example: '50000..59999' },
    },
  ];
}

/** `value` is written as in `ProjectSetting`; nothing takes the setting out of the file. Whether it can stand there the reader of the file decides. */
export function changeSetting(
  text: string,
  path: readonly string[],
  value: string,
): { edits: Edit[] } | { mistake: string } {
  const listed = projectSettings(text);
  if ('mistakes' in listed) {
    return { mistake: listed.mistakes[0].message };
  }
  const setting = listed.settings
    .flatMap((one) => [one, ...(one.more ?? [])])
    .find((one) => one.path.join('/') === path.join('/'));
  if (!setting) {
    return { mistake: `There is no setting '${path.join('/')}'.` };
  }
  if (value.trim() === setting.written) {
    return { edits: [] };
  }
  const edits = editsFor(text, setting, value.trim()).sort((a, b) => b.start - a.start); // as `applyEdits` wants them
  if (!edits.length) {
    return { mistake: 'The family of this rule says so: change its line in the file.' };
  }
  if (losesComment(text, edits)) {
    return { mistake: 'A comment stands in there and would be lost: make this change in the file.' };
  }
  const changed = readRuleFile(applyEdits(text, edits));
  return 'mistakes' in changed ? { mistake: changed.mistakes[0].message } : { edits };
}

function editsFor(text: string, { path, input }: ProjectSetting, value: string): Edit[] {
  const [section, name, limit] = path;
  if (section !== 'rules') {
    return changeJson(text, path, value === '' ? undefined : jsonOf(value, path, input));
  }
  if (isRuleFamily(name)) {
    return familyEdits(text, name, value);
  }
  const written = writtenRules(text).get(name);
  if (!limit) {
    // What else is said about the rule stays, unless it is switched off.
    return changeJson(text, written?.is === 'object' && value !== 'off' ? [...path, 'severity'] : path, value);
  }
  const wanted = value === '' ? undefined : jsonOf(value, path, input);
  return written?.is === 'text' && wanted !== undefined
    ? changeJson(text, [section, name], { severity: written.value, [limit]: wanted })
    : changeJson(text, path, wanted);
}

/** What stands in the file about each rule and family. */
function writtenRules(text: string): Map<string, JsonNode> {
  const root = readJson(text);
  const rules = root.is === 'object' ? root.members.find(({ key }) => key.value === 'rules')?.value : undefined;
  return new Map(rules?.is === 'object' ? rules.members.map(({ key, value }) => [key.value, value]) : []);
}

/** A rule with a line of its own does not listen to its family, so that line changes too. */
function familyEdits(text: string, family: RuleFamily, value: string): Edit[] {
  const written = writtenRules(text);
  const named = rulesOf(family).filter((code) => written.has(code));
  const isFamilyNeeded = named.length < rulesOf(family).length || written.has(family);
  return [...(isFamilyNeeded ? [family] : []), ...named].flatMap((name) => {
    const path = ['rules', name];
    return changeJson(
      text,
      written.get(name)?.is === 'object' && value !== 'off' ? [...path, 'severity'] : path,
      value,
    );
  });
}

function jsonOf(value: string, path: readonly string[], { is }: SettingInput): JsonValue {
  if (is === 'number') {
    return /^\d+$/.test(value) ? Number(value) : value; // the reader of the file says what is wrong with it
  }
  if (is !== 'one of') {
    return itemsOf(value);
  }
  return path[0] === 'completeWorkspace' ? value === 'yes' : value;
}
