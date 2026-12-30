import { parseArgs } from 'node:util';
import type { Severity } from '@cal/core';
import { type FormatName, formatNames, isFormatName } from './reports/formats.ts';

export interface WantedReport {
  format: FormatName;
  /** Undefined: the output of the program. */
  file?: string;
}
/** What the baseline becomes: `update` only loses entries, `accept` only gets some (F-RUL-4). */
export type BaselineChange = 'update' | 'accept';
export interface Order {
  folder: string;
  change?: BaselineChange;
  /** Accept what is found in the files of this folder, and not in those of the project. */
  from?: string;
  reports: WantedReport[];
  /** From this seriousness on a new finding makes the check fail. */
  failOn: Severity | 'never';
}

export class UsageError extends Error {}

const FAIL_ON: readonly Order['failOn'][] = ['error', 'warning', 'hint', 'never'];

export const HELP = `cal-check [folder] [options]

Checks the C/AL files of a project, as its cal-rules.json says. Without a folder: the current one.

  --format <name>[=<file>]  ${formatNames.join(', ')}. May stand several times.
                            Without a file it goes to the output. Without this option: text
  --fail-on <severity>      error, warning (the default), hint or never
  --update                  removes from cal-baseline.json what is not found any more
  --accept                  adds to cal-baseline.json what is new
  --accept --from <folder>  the same for the files of another folder, such as Microsoft's originals
  --help, --version

Ends with 0: nothing new was found that --fail-on names; 1: something was; 2: the project could not be checked.
`;

export function readArguments(args: string[]): Order | 'help' | 'version' {
  const { values, positionals } = parse(args);
  if (values.help) {
    return 'help';
  }
  if (values.version) {
    return 'version';
  }
  if (positionals.length > 1) {
    throw new UsageError(`Only one folder can be checked at a time, and here are ${positionals.length}.`);
  }
  // An empty variable of a build script must not become the current folder.
  if (positionals[0] === '' || values.from === '') {
    throw new UsageError('The name of the folder is empty.');
  }
  if (values.update && values.accept) {
    throw new UsageError('--update and --accept are two decisions: make one after the other.');
  }
  if (values.from !== undefined && !values.accept) {
    throw new UsageError('--from belongs to --accept.');
  }
  return {
    folder: positionals[0] ?? '.',
    change: changeIn(values),
    from: values.from,
    reports: (values.format ?? ['text']).map(readReport),
    failOn: readFailOn(values['fail-on'] ?? 'warning'),
  };
}

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        format: { type: 'string', multiple: true },
        'fail-on': { type: 'string' },
        update: { type: 'boolean' },
        accept: { type: 'boolean' },
        from: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean' },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

function changeIn({ update, accept }: { update?: boolean; accept?: boolean }): BaselineChange | undefined {
  if (update) {
    return 'update';
  }
  return accept ? 'accept' : undefined;
}

function readReport(written: string): WantedReport {
  const at = written.indexOf('=');
  const format = at < 0 ? written : written.slice(0, at);
  const file = at < 0 ? undefined : written.slice(at + 1);
  if (!isFormatName(format)) {
    throw new UsageError(`There is no format '${format}'. There are: ${formatNames.join(', ')}.`);
  }
  if (file === '') {
    throw new UsageError(`The name of a file is missing behind '${written}'.`);
  }
  return { format, file };
}

function readFailOn(written: string): Order['failOn'] {
  const failOn = FAIL_ON.find((known) => known === written);
  if (!failOn) {
    throw new UsageError(`--fail-on takes one of these: ${FAIL_ON.join(', ')}.`);
  }
  return failOn;
}
