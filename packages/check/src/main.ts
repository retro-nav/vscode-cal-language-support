import { realpathSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EXIT, run } from './run.ts';

// The first program of a container gets no signal that it does not ask for.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => process.exit(EXIT.notAble));
}

// Whatever breaks, such as an output that takes no more: 1 would mean that something was found.
process.on('uncaughtException', (error) => {
  try {
    writeSync(process.stderr.fd, `${error.stack}\n`);
  } finally {
    process.exit(EXIT.notAble);
  }
});

const folder = dirname(realpathSync(process.argv[1]));
run(process.argv.slice(2), {
  programs: { worker: join(folder, 'worker.js'), checker: join(folder, 'checker.js') },
  currentFolder: process.cwd(),
  output: (text) => process.stdout.write(text),
  say: (text) => process.stderr.write(text),
}).then(
  (code) => {
    process.exitCode = code; // and not `exit`, which would cut off what is still being written
  },
  (error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : error}\n`);
    process.exitCode = EXIT.notAble;
  },
);
