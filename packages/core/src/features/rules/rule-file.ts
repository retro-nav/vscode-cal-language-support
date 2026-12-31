import { knownCodePages } from '../../files/encoding.ts';
import { foldCase } from '../../text/fold-case.ts';
import type { TextRange } from '../../text/text-range.ts';
import { type RuleCode, SEVERITIES, familyOf, isRuleCode, ruleCodes, usualLimit } from './code-rules.ts';
import { OBJECT_TYPES } from '../../declarations/object-declaration.ts';
import { type RuleFamily, familyNames, isRuleFamily } from './rule-families.ts';
import { testCodeSigns } from '../checks/test-code.ts';
import { numberRange, numberRanges } from '../../declarations/number-ranges.ts';
import { patternMistake } from './file-pattern.ts';
import { JsonChecker, type JsonMistake } from '../json/json-checker.ts';
import type { JsonNode } from '../json/json-tree.ts';
import { readYaml } from '../yaml/yaml-tree.ts';
import type { CheckSettings, RuleSetting, RuleSettings } from './rule-judge.ts';

/** Stands in the root of a project. Where it exists, every code rule is on unless it says otherwise (F-RUL-2). */
export const RULE_FILE = 'cal-rules.yaml';

/** With its place, so that a pattern that finds nothing can be marked later. */
export interface WrittenPattern extends TextRange {
  pattern: string;
}
/** What the file says about the project. The names and values are those of the settings `cal.*`. */
export interface ProjectFacts {
  /** Where the C/AL files are, from the folder of the rule file on; undefined: anywhere in it. No setting has this. */
  files?: WrittenPattern[];
  encoding?: string;
  completeWorkspace?: boolean;
  numberRanges?: string[];
  tests?: { numberRanges?: string[]; versionTags?: string[] };
  /** That every text should have. No setting has this. */
  languages?: string[];
}
export interface RuleFile extends ProjectFacts {
  rules: RuleSettings['rules'];
}
/** The settings of an editor, where anything may stand. */
export interface WrittenProject {
  encoding?: unknown;
  completeWorkspace?: unknown;
  numberRanges?: unknown;
  tests?: { numberRanges?: unknown; versionTags?: unknown };
}
/** With a mistake in it a file says nothing at all: half of it would be a guess. */
export type RuleFileResult = { file: RuleFile } | { mistakes: JsonMistake[] };

export const ENCODINGS: readonly string[] = ['auto', ...knownCodePages];
/** Whom each of them is for. */
export const aboutEncoding: Readonly<Record<string, string>> = {
  auto: 'tells Unicode, 850 and 1252 apart',
  cp437: 'DOS, United States',
  cp737: 'DOS, Greek',
  cp775: 'DOS, Baltic: Estonian, Latvian, Lithuanian',
  cp850: 'DOS, Western Europe: English, German, French, Spanish, Danish and others',
  cp852: 'DOS, Central Europe: Polish, Czech, Slovak, Hungarian and others',
  cp855: 'DOS, Cyrillic: Serbian, Macedonian, Bulgarian',
  cp857: 'DOS, Turkish',
  cp858: 'DOS, Western Europe: as cp850, but with €',
  cp866: 'DOS, Cyrillic: Russian',
  windows1250: 'Windows, Central Europe',
  windows1251: 'Windows, Cyrillic',
  windows1252: 'Windows, Western Europe',
  windows1253: 'Windows, Greek',
  windows1254: 'Windows, Turkish',
  windows1257: 'Windows, Baltic',
};

/** `50000..99999` or one number; what begins behind its end is a mistake too. */
export function isNumberRange(written: string): boolean {
  const range = numberRange(written);
  return range !== undefined && range[0] <= range[1];
}
/** One tag of `Version List`, where commas stand between them. */
export const isVersionTag = (written: string): boolean => written.trim() !== '' && !written.includes(',');

/** What a list may hold, and what to say when something else stands in it. */
interface ListedText {
  accepts(text: string): boolean;
  advice: string;
}
const RANGE: ListedText = {
  accepts: isNumberRange,
  advice: 'Write one number, or two with .. between them and the smaller one first: 50000..99999.',
};
const TAG: ListedText = { accepts: isVersionTag, advice: 'Write one tag, without commas.' };
const LANGUAGE: ListedText = {
  accepts: (text) => /^[A-Z]{3}$/.test(text),
  advice: 'Write a language as in the texts, with three capital letters: DEU.',
};
const TYPE: ListedText = {
  accepts: (text) => OBJECT_TYPES.some((type) => foldCase(type) === foldCase(text)),
  advice: `Write a type of objects: ${OBJECT_TYPES.join(', ')}.`,
};

class RuleFileReader extends JsonChecker {
  /** Nothing behind a name, or in the whole file, is as good as leaving it out: every line below it may be a comment. */
  protected override eachMember(node: JsonNode, use: Parameters<JsonChecker['eachMember']>[1]) {
    if (node.is !== 'other' || node.value !== null) {
      super.eachMember(node, use);
    }
  }

  read(root: JsonNode): RuleFile {
    const file: RuleFile = { rules: {} };
    const readers: Record<'$schema' | keyof RuleFile, (value: JsonNode) => void> = {
      $schema: () => {}, // editors look for it
      files: (value) => {
        file.files = this.readFiles(value);
      },
      encoding: (value) => {
        file.encoding = this.readChoice(value, ENCODINGS);
      },
      completeWorkspace: (value) => {
        file.completeWorkspace = this.readTruth(value);
      },
      numberRanges: (value) => {
        file.numberRanges = this.readList(value, RANGE);
      },
      tests: (value) => {
        file.tests = this.readTests(value);
      },
      languages: (value) => {
        file.languages = this.readLanguages(value);
      },
      rules: (value) => {
        file.rules = this.readRules(value);
      },
    };
    this.readMembers(root, readers);
    return file;
  }

  /** One pattern may stand without brackets. */
  private readFiles(node: JsonNode): WrittenPattern[] {
    if (node.is !== 'text' && node.is !== 'list') {
      this.mistake(node, 'Write a folder or a pattern, such as Objects/**/*.cal, or a list of them.');
      return [];
    }
    if (node.is === 'list' && !node.items.length) {
      this.mistake(node, 'Name at least one, or leave this out: then every folder is searched.');
      return [];
    }
    return (node.is === 'text' ? [node] : node.items).flatMap((item) => {
      const mistake = item.is === 'text' ? patternMistake(item.value) : 'Write a folder or a pattern.';
      if (item.is !== 'text' || mistake) {
        this.mistake(item, mistake ?? '');
        return [];
      }
      return [{ pattern: item.value, start: item.start, end: item.end }];
    });
  }

  private readTests(node: JsonNode): RuleFile['tests'] {
    const tests: RuleFile['tests'] = {};
    this.readMembers(node, {
      numberRanges: (value) => {
        tests.numberRanges = this.readList(value, RANGE);
      },
      versionTags: (value) => {
        tests.versionTags = this.readList(value, TAG);
      },
    });
    return tests;
  }

  private readLanguages(node: JsonNode): string[] {
    if (node.is === 'list' && !node.items.length) {
      this.mistake(node, 'Name at least one, or leave this out: then no text lacks a translation.');
    }
    const seen = new Set<string>();
    for (const item of node.is === 'list' ? node.items : []) {
      if (item.is !== 'text' || !LANGUAGE.accepts(item.value)) {
        continue;
      }
      if (seen.has(item.value)) {
        this.mistake(item, `'${item.value}' stands here twice.`);
      }
      seen.add(item.value);
    }
    return this.readList(node, LANGUAGE);
  }

  private readRules(node: JsonNode): RuleFile['rules'] {
    const rules: { [code in RuleCode]?: RuleSetting } = {};
    const families: { [family in RuleFamily]?: RuleSetting } = {};
    this.eachMember(node, (name, value, key) => {
      if (isRuleCode(name)) {
        rules[name] = this.readRule(value, usualLimit(name) !== undefined);
      } else if (isRuleFamily(name)) {
        families[name] = this.readRule(value, false);
      } else if (name.includes(':')) {
        this.mistake(key, `There is no family '${name}'. There are: ${familyNames.join(', ')}.`);
      } else {
        this.mistake(key, `There is no rule '${name}'.`);
      }
    });
    return withFamilies(rules, families);
  }

  private readRule(node: JsonNode, hasLimit: boolean): RuleSetting | undefined {
    if (node.is !== 'object') {
      const chosen = this.readChoice(node, ['off', ...SEVERITIES]);
      return chosen === 'off' ? 'off' : { severity: chosen };
    }
    const setting: Exclude<RuleSetting, 'off'> = {};
    this.readMembers(node, {
      severity: (value) => {
        setting.severity = this.readChoice(value, SEVERITIES);
      },
      objectTypes: (value) => {
        setting.objectTypes = this.readLimit(value, TYPE);
      },
      numberRanges: (value) => {
        setting.numbers = numberRanges(this.readLimit(value, RANGE));
      },
      ...(hasLimit && {
        limit: (value: JsonNode) => {
          setting.limit = this.readNumber(value);
        },
      }),
    });
    return setting;
  }

  // ---- values

  private readTruth(node: JsonNode): boolean | undefined {
    if (node.is === 'other' && typeof node.value === 'boolean') {
      return node.value;
    }
    this.mistake(node, 'Write true or false.');
    return undefined;
  }

  private readNumber(node: JsonNode): number | undefined {
    if (node.is === 'other' && typeof node.value === 'number' && Number.isInteger(node.value) && node.value > 0) {
      return node.value;
    }
    this.mistake(node, 'Write a whole number from 1 on, without quotes.');
    return undefined;
  }

  private readChoice<Choice extends string>(node: JsonNode, choices: readonly Choice[]): Choice | undefined {
    const chosen = node.is === 'text' ? choices.find((choice) => choice === node.value) : undefined;
    if (chosen === undefined) {
      this.mistake(node, `Write one of these: ${choices.join(', ')}.`);
    }
    return chosen;
  }

  private readList(node: JsonNode, { accepts, advice }: ListedText): string[] {
    if (node.is !== 'list') {
      this.mistake(node, 'Write a list: each item in a line of its own behind a -, or all in square brackets.');
      return [];
    }
    return node.items.flatMap((item) => {
      const written = writtenIn(item);
      if (written !== undefined && accepts(written)) {
        return [written];
      }
      this.mistake(item, advice);
      return [];
    });
  }

  /** An empty list could mean everything or nothing. */
  private readLimit(node: JsonNode, listed: ListedText): string[] {
    if (node.is === 'list' && !node.items.length) {
      this.mistake(node, 'Name at least one, or leave this out: then there is no limit.');
    }
    return this.readList(node, listed);
  }
}

/** A number needs no quotes in a list of texts. */
function writtenIn(node: JsonNode): string | undefined {
  if (node.is === 'text') {
    return node.value;
  }
  return node.is === 'other' ? node.written : undefined;
}

/** What a rule says for itself counts before what its family says, wherever they stand. */
function withFamilies(
  rules: { [code in RuleCode]?: RuleSetting },
  families: { [family in RuleFamily]?: RuleSetting },
): RuleFile['rules'] {
  const all = { ...rules };
  for (const code of ruleCodes) {
    const own = rules[code];
    const ofFamily = families[familyOf(code)];
    if (own === undefined) {
      if (ofFamily !== undefined) {
        all[code] = ofFamily;
      }
    } else if (own !== 'off' && ofFamily !== undefined && ofFamily !== 'off') {
      all[code] = { ...ofFamily, ...own };
    }
  }
  return all;
}

/** The one way from what is written to what the checks take, for the editor and the build server (Q-COR-5). */
export function checkSettings(
  { numberRanges: own, tests, languages }: WrittenProject & Pick<ProjectFacts, 'languages'>,
  rules?: RuleFile['rules'],
) {
  const ownNumbers = numberRanges(own);
  return { testCode: testCodeSigns(tests), rules: rules && { ownNumbers, rules }, languages } satisfies CheckSettings;
}

export function readRuleFile(text: string): RuleFileResult {
  const reader = new RuleFileReader();
  const file = reader.check(text, (root) => reader.read(root), readYaml);
  return file ? { file } : { mistakes: reader.mistakes };
}

/** Without what cannot be read, which counts for nothing now either. */
export function projectOf({ encoding, completeWorkspace, numberRanges, tests }: WrittenProject): ProjectFacts {
  return {
    encoding: ENCODINGS.find((known) => known === encoding) ?? 'auto',
    completeWorkspace: completeWorkspace === true,
    numberRanges: textsIn(numberRanges, isNumberRange),
    tests: {
      numberRanges: textsIn(tests?.numberRanges, isNumberRange),
      versionTags: textsIn(tests?.versionTags, isVersionTag),
    },
  };
}

function textsIn(written: unknown, accepts: (text: string) => boolean): string[] {
  const entries: unknown[] = Array.isArray(written) ? written : [];
  return entries.filter((entry) => typeof entry === 'string').filter(accepts);
}
