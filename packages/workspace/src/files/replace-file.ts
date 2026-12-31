import {
  accessSync,
  chmodSync,
  chownSync,
  constants,
  existsSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

/** The new text stands beside the old file until it is complete, so a full disk or a power cut leaves the old one. Throws when it cannot. */
export function replaceFile(path: string, text: string) {
  const target = existsSync(path) ? realpathSync(path) : path;
  const old = statSync(target, { throwIfNoEntry: false });
  if (old) {
    accessSync(target, constants.W_OK); // a rename would replace a file that is protected
  }
  const fresh = `${target}.new`;
  rmSync(fresh, { force: true });
  try {
    writeFileSync(fresh, text, { flag: 'wx', flush: true });
    if (process.getuid?.() === 0) {
      // The container of cal-check is root, and the project belongs to somebody else.
      const { uid, gid } = old ?? statSync(dirname(target));
      chownSync(fresh, uid, gid);
    }
    if (old) {
      chmodSync(fresh, old.mode);
    }
    renameSync(fresh, target);
  } catch (error) {
    rmSync(fresh, { force: true });
    throw error;
  }
}
