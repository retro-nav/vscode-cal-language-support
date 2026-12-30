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
    if (old) {
      if (process.getuid?.() === 0) {
        chownSync(fresh, old.uid, old.gid); // the container of cal-check is root, and the file belongs to somebody else
      }
      chmodSync(fresh, old.mode);
    }
    renameSync(fresh, target);
  } catch (error) {
    rmSync(fresh, { force: true });
    throw error;
  }
}
