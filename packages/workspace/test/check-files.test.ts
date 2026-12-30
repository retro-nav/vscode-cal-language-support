// A whole project is checked in threads, with the same result as in the editor (specs/005: E12, E14).
import { promises as fs, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Baseline, type FindingKey, everyRule, numberRanges } from '@cal/core';
import { expect, test, vi } from 'vitest';
import {
  type CheckOptions,
  Index,
  LARGE_FILE_BYTES,
  type WorkControl,
  checkFiles,
  readProject,
  searchProject,
} from '../src/index.ts';
import { findingsIn } from '../src/checking/findings.ts';
import { makeTemporaryFolder, removeFolder } from './folder.ts';
import { CHECKER, WORKER } from './programs.ts';

const crlf = (text: string) => text.replaceAll('\n', '\r\n');
const table = (functionName: string) =>
  crlf(`OBJECT Table 50000 Boat
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
  }
  CODE
  {
    PROCEDURE ${functionName}@1();
    BEGIN
    END;

    BEGIN
    END.
  }
}
`);
const caller = (id: number, code: string) =>
  crlf(`OBJECT Codeunit ${id} Caller ${id}
{
  CODE
  {
    PROCEDURE Run@1();
    VAR
      Boat@1000 : Record 50000;
    BEGIN
${code}    END;

    BEGIN
    END.
  }
}
`);
const NOT_STOPPED: WorkControl = { stopped: () => false, progress: () => {} };

/** Checks these files after `change` was made to them. */
async function checked(
  files: Record<string, string>,
  {
    options = {},
    control = NOT_STOPPED,
    change = () => {},
  }: { options?: CheckOptions; control?: WorkControl; change?: (folder: string) => void } = {},
) {
  const folder = makeTemporaryFolder();
  const index = new Index(WORKER);
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(folder, name), text);
    }
    await index.start([folder]);
    expect(await index.ready(20_000)).toBe(true);
    change(folder);
    const { files: found, failed, unused } = await checkFiles(index, CHECKER, options, control);
    const nameOf = (file: string) => file.slice(folder.length + 1);
    return {
      found: found.flatMap(({ file, findings }) =>
        findings.map(({ code, line, character, severity }) =>
          [`${nameOf(file)}:${line + 1}:${character + 1}`, code, severity].filter(Boolean).join(' '),
        ),
      ),
      failed: [...failed].map(([file, reason]) => ({ file: nameOf(file), reason })),
      unused: unused?.map(
        ({ file, line, character, kind, name }) =>
          `${nameOf(file)}:${line + 1}:${character + 1} ${kind} ${name.toLowerCase()}`,
      ),
    };
  } finally {
    index.stop();
    removeFolder(folder);
  }
}

test('SEM-003: a function that another file does not have is found, and one that it has is not', async () => {
  const { found, failed } = await checked({
    'boat.txt': table('Sail'),
    'a.txt': caller(50001, '      Boat.Sail;\n'),
    'b.txt': caller(50002, '      Boat.Sail;\n      Boat.Fly;\n'),
  });
  expect(found).toEqual(['b.txt:10:12 unknown-name']);
  expect(failed).toEqual([]);
});

test('SEM-100, OBJ-080: of a table that exists twice, nobody knows what it lacks', async () => {
  const { found } = await checked({
    'boat.txt': table('Sail'),
    'boat2.txt': table('Fly'),
    'a.txt': caller(50001, '      Boat.Sail;\n      Boat.Fly;\n'),
  });
  expect(found).toEqual([]);
});

test('E1, E2, Q-COR-5: a code rule counts in the threads only with a rule file, and as it says', async () => {
  const files = {
    'boat.txt': table('Sail'),
    'a.txt': caller(50001, '      REPEAT\n        COMMIT;\n      UNTIL FALSE;\n'),
    'b.txt': caller(60001, '      REPEAT\n        COMMIT;\n      UNTIL FALSE;\n'),
  };
  expect((await checked(files)).found.filter((found) => found.includes('commit'))).toEqual([]);
  const rules = {
    ownNumbers: numberRanges(['50000..59999']),
    rules: { 'commit-in-loop': { severity: 'error' as const } },
  };
  const { found } = await checked(files, { options: { settings: { rules } } });
  expect(found.filter((place) => place.includes('commit'))).toEqual(['a.txt:10:9 commit-in-loop error']);
});

test('RES-030, G1, G7: what nothing uses is found over all files, and only where it is asked for', async () => {
  const files = { 'boat.txt': table('Sail'), 'a.txt': caller(50001, '      Boat.Sail;\n') };
  expect((await checked(files)).unused).toBeUndefined();
  const { unused } = await checked(files, { options: { uses: true } });
  expect(unused?.sort()).toEqual([
    'a.txt:1:23 object caller 50001',
    'a.txt:5:15 function run',
    'boat.txt:5:16 field no.',
  ]);
  const { unused: later } = await checked({ ...files, 'a.txt': caller(50001, '') }, { options: { uses: true } });
  expect(later).toContain('boat.txt:9:15 function sail');
});

test('RES-033, G6: when a file cannot be read, nothing is called unused', async () => {
  const { failed, unused } = await checked(
    { 'boat.txt': table('Sail'), 'a.cal': table('Go') },
    {
      options: { uses: true },
      change: (folder) => {
        rmSync(join(folder, 'a.cal'));
        mkdirSync(join(folder, 'a.cal'));
      },
    },
  );
  expect(failed).toHaveLength(1);
  expect(unused).toBeUndefined();
});

test('RES-033, G6: when a file vanishes before it is checked, nothing is called unused', async () => {
  const { unused } = await checked(
    { 'boat.txt': table('Sail'), 'a.txt': caller(50001, '      Boat.Sail;\n') },
    { options: { uses: true }, change: (folder) => rmSync(join(folder, 'a.txt')) },
  );
  expect(unused).toBeUndefined();
});

test('errors of syntax are found as well', async () => {
  const { found } = await checked({ 'a.txt': caller(50001, '      IF TRUE EXIT;\n') });
  expect(found).toEqual([expect.stringMatching(/^a\.txt:9:\d+ /)]);
});

test('the text of an open document counts, and not its file', async () => {
  const open = new Map<string, string>();
  const { found } = await checked(
    { 'boat.txt': table('Sail'), 'a.txt': caller(50001, '      Boat.Sail;\n') },
    {
      options: { open },
      change: (folder) => {
        open.set(join(folder, 'a.txt'), caller(50001, '      Boat.Fly;\n'));
      },
    },
  );
  expect(found).toEqual(['a.txt:9:12 unknown-name']);
});

test('E14: findings in a file of 16 MB and more, which several threads share, have the right lines', async () => {
  const comments = `      // ${'x'.repeat(200)}\n`.repeat(400);
  const largeCaller = (id: number) => caller(50000 + id, `${comments}      Boat.Fly;\n`);
  const callers = Math.ceil(LARGE_FILE_BYTES / largeCaller(1).length) + 5;
  const text = table('Sail') + Array.from({ length: callers }, (_, i) => largeCaller(i + 1)).join('');
  const { found, failed } = await checked({ 'all.txt': text });
  expect(failed).toEqual([]);
  expect(found).toEqual(
    text
      .split('\r\n')
      .flatMap((row, line) => (row.includes('Boat.Fly') ? [`all.txt:${line + 1}:12 unknown-name`] : [])),
  );
});

test('E9: a file that cannot be read is named, with the reason, and the others are checked', async () => {
  const { found, failed } = await checked(
    {
      'boat.txt': table('Sail'),
      'a.cal': table('Go'),
      'b.txt': caller(50002, '      Boat.Nothing(;\n'),
      'notes.txt': 'No C/AL',
    },
    {
      change: (folder) => {
        for (const name of ['a.cal', 'notes.txt']) {
          rmSync(join(folder, name));
          mkdirSync(join(folder, name));
        }
      },
    },
  );
  expect(failed).toEqual([
    { file: 'a.cal', reason: expect.stringContaining('it is not a file') },
    { file: 'notes.txt', reason: expect.stringContaining('it is not a file') },
  ]);
  expect(found).not.toEqual([]);
});

/** What was not checked when `change` is made to the files while they are checked. */
async function failedAfter(files: Record<string, string>, change: (path: (name: string) => string) => void) {
  const folder = makeTemporaryFolder();
  const path = (name: string) => join(folder, name);
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path(name), text);
    }
    const control = { ...NOT_STOPPED, progress: () => change(path) };
    const { failed } = await searchProject({ worker: WORKER, checker: CHECKER }, readProject(folder), control);
    return [...failed.keys()].map((file) => file.slice(folder.length + 1)).sort();
  } finally {
    removeFolder(folder);
  }
}

test('F-RUL-5: a file that vanishes or changes during the check was not checked', async () => {
  const files = { 'a.cal': caller(50001, ''), 'b.cal': caller(50002, ''), 'c.cal': caller(50003, '') };
  const failed = await failedAfter(files, (path) => {
    rmSync(path('a.cal'), { force: true });
    writeFileSync(path('b.cal'), caller(50002, '      Nowhere := 1;\n'));
  });
  expect(failed).toEqual(['a.cal', 'b.cal']);
});

test('RES-033: a C/AL file that arrives while uses are collected may use anything, so nothing is unused', async () => {
  const folder = makeTemporaryFolder();
  try {
    writeFileSync(join(folder, 'boat.cal'), table('Sail'));
    const arrive = (name: string, text: string) => ({
      ...NOT_STOPPED,
      progress: () => writeFileSync(join(folder, name), text),
    });
    const search = (control: WorkControl) =>
      searchProject({ worker: WORKER, checker: CHECKER }, readProject(folder), control, {
        problems: false,
        uses: true,
      });
    expect((await search(arrive('letter.txt', 'Dear Sir'))).unused).not.toHaveLength(0);
    const late = caller(50001, '      Boat.Sail;\n');
    for (const [name, text] of [
      ['late.cal', late],
      ['late.txt', `Exported by hand\r\n${late}`],
    ] as const) {
      const { unused, failed } = await search(arrive(name, text));
      expect(unused).toBeUndefined();
      expect([...failed.keys()].map((file) => file.slice(folder.length + 1))).toEqual([name]);
      rmSync(join(folder, name));
    }
  } finally {
    removeFolder(folder);
  }
});

test('F-RUL-5: a file that is no C/AL may change or vanish during the check, unless it becomes C/AL', async () => {
  const files = { 'a.cal': caller(50001, ''), 'build.txt': 'Step 1', 'gone.txt': 'Step 1', 'later.txt': 'Step 1' };
  const failed = await failedAfter(files, (path) => {
    writeFileSync(path('build.txt'), 'Step 1, step 2');
    rmSync(path('gone.txt'), { force: true });
    writeFileSync(path('later.txt'), caller(50002, ''));
  });
  expect(failed).toEqual(['later.txt']);
});

test('F-RUL-5: a project whose only file is deleted before it is read is not called clean', async () => {
  const folder = makeTemporaryFolder();
  writeFileSync(join(folder, 'a.cal'), caller(50001, ''));
  const stat = vi.spyOn(fs, 'stat').mockImplementationOnce(() => {
    rmSync(join(folder, 'a.cal'));
    return Promise.reject(new Error('it is gone'));
  });
  try {
    const search = searchProject({ worker: WORKER, checker: CHECKER }, readProject(folder), NOT_STOPPED);
    await expect(search).rejects.toThrow('There is no C/AL file');
  } finally {
    stat.mockRestore();
    removeFolder(folder);
  }
});

test('E9: what the index could not read is named too, unless its text is open', async () => {
  const folder = makeTemporaryFolder();
  const gone = join(folder, 'gone');
  const index = new Index(WORKER);
  try {
    writeFileSync(join(folder, 'boat.txt'), table('Sail'));
    await index.start([folder, gone]);
    expect(await index.ready(20_000)).toBe(true);
    const { failed } = await checkFiles(index, CHECKER, {}, NOT_STOPPED);
    expect([...failed.keys()]).toEqual([gone]);
    const open = new Map([[gone, table('Go')]]);
    expect((await checkFiles(index, CHECKER, { open }, NOT_STOPPED)).failed.size).toBe(0);
  } finally {
    index.stop();
    removeFolder(folder);
  }
});

test('SEM-100: nothing is checked before every file is read, nor after the reading was stopped', async () => {
  const folder = makeTemporaryFolder();
  const index = new Index(WORKER);
  try {
    writeFileSync(join(folder, 'boat.txt'), table('Sail'));
    await index.start([folder]);
    await expect(checkFiles(index, CHECKER, {}, NOT_STOPPED)).rejects.toThrow('not every file is read');
    index.stop();
    await expect(checkFiles(index, CHECKER, {}, NOT_STOPPED)).rejects.toThrow('not every file is read');
  } finally {
    index.stop();
    removeFolder(folder);
  }
});

test('E9, E12: a check that fails on one object loses nothing else, and says so', async () => {
  const broken = caller(50001, '      IF TRUE EXIT;\n');
  const ofMeaning = vi
    .fn()
    .mockRejectedValueOnce(new Error('a mistake of ours'))
    .mockResolvedValueOnce({ problems: [{ code: 'unknown-name', start: 0, end: 6 }] });
  const texts = [
    { text: broken, line: 0 },
    { text: table('Sail'), line: 100 },
  ];
  const { findings, failure } = await findingsIn('all.txt', texts, ofMeaning);
  expect(findings.map(({ line }) => line)).toEqual([8, 100]);
  expect(failure).toContain('a mistake of ours');
});

test('E14: a check that is stopped ends, and calls no file unreadable', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 400 }, (_, i) => [`${i}.txt`, caller(50001 + i, '      Boat.Fly;\n'.repeat(200))]),
  );
  let isStopped = false;
  const progress: [number, number][] = [];
  const { found, failed } = await checked(
    { ...files, 'boat.txt': table('Sail') },
    {
      control: {
        stopped: () => isStopped,
        progress: (done, all) => {
          progress.push([done, all]);
          isStopped = true;
        },
      },
    },
  );
  expect(progress[0]).toEqual([expect.any(Number), 401]);
  expect(found.length).toBeLessThan(400 * 200);
  expect(failed).toEqual([]);
});

/** The keys of what is found when these files are a project. */
async function keysIn(files: Record<string, string>): Promise<FindingKey[]> {
  const folder = makeTemporaryFolder();
  const index = new Index(WORKER);
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), text);
    }
    await index.start([folder]);
    expect(await index.ready(20_000)).toBe(true);
    const { files: found } = await checkFiles(index, CHECKER, { settings: { rules: everyRule } }, NOT_STOPPED);
    return found.flatMap(({ findings }) => findings.map(({ key }) => key));
  } finally {
    index.stop();
    removeFolder(folder);
  }
}

test('E5: a baseline still fits after files were renamed, split, and moved by lines', async () => {
  const mistakes = '      Boat.Fly;\n      REPEAT\n        COMMIT;\n      UNTIL FALSE;\n';
  const together = table('Sail') + caller(50001, mistakes) + caller(50002, mistakes);
  const accepted = Baseline.of(await keysIn({ 'all.txt': together }));
  expect(accepted.size).toBe(4);
  const now = await keysIn({
    'tables/boat.txt': table('Sail'),
    'z/first.cal': caller(50001, `      // moved\n\n${mistakes}`),
    'a/second.cal': caller(50002, mistakes),
  });
  expect(accepted.compare(now)).toEqual({ isNew: [false, false, false, false], unneeded: 0 });
});
