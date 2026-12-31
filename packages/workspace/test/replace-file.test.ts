import { chownSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { replaceFile } from '../src/files/replace-file.ts';

const FOLDER_OWNER = 1001;
const FILE_OWNER = 1002;

test.runIf(process.getuid?.() === 0)(
  'F-RUL-4: what the container writes as root belongs to the user of the project',
  () => {
    const folder = mkdtempSync(join(tmpdir(), 'owner-'));
    onTestFinished(() => rmSync(folder, { recursive: true }));
    chownSync(folder, FOLDER_OWNER, FOLDER_OWNER);

    const fresh = join(folder, 'new.json');
    replaceFile(fresh, '{}');
    expect(statSync(fresh)).toMatchObject({ uid: FOLDER_OWNER, gid: FOLDER_OWNER });

    const old = join(folder, 'old.json');
    writeFileSync(old, '');
    chownSync(old, FILE_OWNER, FILE_OWNER);
    replaceFile(old, '{}');
    expect(statSync(old)).toMatchObject({ uid: FILE_OWNER, gid: FILE_OWNER });
  },
);
