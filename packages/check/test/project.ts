// A project in a temporary folder, and the program run on it as a build server does.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { makeTemporaryFolder, removeFolder } from '../../workspace/test/folder.ts';
import { CHECKER, WORKER } from '../../workspace/test/programs.ts';
import { run } from '../src/run.ts';

export const withCrLf = (text: string) => text.replaceAll('\n', '\r\n');
export const LOOP = '      REPEAT\n        COMMIT;\n      UNTIL FALSE;\n';
/** Nothing calls what stands in a single object, and most tests are about something else. */
export const NOT_UNUSED = '"unused-object": "off", "unused-function": "off"';
export const codeunit = (id: number, code: string, functionName = 'Go') =>
  withCrLf(`OBJECT Codeunit ${id} Case ${id}
{
  CODE
  {
    PROCEDURE ${functionName}@1();
    BEGIN
${code}    END;

    BEGIN
    END.
  }
}
`);

export class TestProject {
  readonly folder = makeTemporaryFolder();

  constructor(files: Record<string, string | Uint8Array>) {
    for (const [name, text] of Object.entries(files)) {
      this.write(name, text);
    }
  }
  write(name: string, text: string | Uint8Array) {
    const path = join(this.folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  read(name: string) {
    return readFileSync(join(this.folder, name), 'utf8');
  }
  has(name: string) {
    return existsSync(join(this.folder, name));
  }
  check(...args: string[]) {
    return this.checkIn('.', ...args);
  }
  async checkIn(currentFolder: string, ...args: string[]) {
    let output = '';
    let said = '';
    const code = await run(args, {
      programs: { worker: WORKER, checker: CHECKER },
      currentFolder: join(this.folder, currentFolder),
      output: (text) => {
        output += text;
      },
      say: (text) => {
        said += text;
      },
    });
    return { code, output, said };
  }
  remove() {
    removeFolder(this.folder);
  }
}
