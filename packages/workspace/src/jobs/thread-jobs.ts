// The side of a thread that works on files: it gets one job after another, and asks for the declarations of other objects.
import { type Section, decode, detectEncoding, objectTexts } from '@cal/core';
import { LARGE_FILE_BYTES, withFile } from '../files/disk.ts';
import { portToParent } from '../threads.ts';
import { type Key, type KnownObject, RemoteWorkspace } from './remote-workspace.ts';

export interface FileJob {
  files: string[];
  /** Only the objects that begin here, in the one large file of this job. */
  section?: Section;
  /** Documents that are open: their text counts, and not the file. */
  texts?: Record<string, string>;
  encoding?: string;
}
export interface TextOfFile {
  text: string;
  /** The line of the file, or of the section, on which it begins. */
  line: number;
}
export interface Failure {
  file: string;
  reason: string;
}
export interface JobResult<Found> {
  found: Found[];
  failed: Failure[];
  /** How many lines a section has; what is found in it is counted from its beginning. */
  lines?: number;
}
export type FromThread<Found> = { need: Key[] } | JobResult<Found>;
export type ToThread<Job> = { job: Job } | { known: KnownObject[] };

/** What a job finds in one file; nothing when that need not be told. */
export type WorkOnFile<Job, Found> = (
  file: string,
  texts: Iterable<TextOfFile>,
  job: Job,
  workspace: RemoteWorkspace,
) => Promise<Found | undefined>;

export function serveJobs<Job extends FileJob, Found>(work: WorkOnFile<Job, Found>) {
  const port = portToParent();
  const workspace = new RemoteWorkspace(port);
  const run = async (job: Job) => {
    const result: JobResult<Found> = { found: [], failed: [] };
    for (const file of job.files) {
      try {
        const found = await work(file, textsOf(file, job), job, workspace);
        if (found) {
          result.found.push(found);
        }
      } catch (error) {
        if (!isGone(error)) {
          result.failed.push({ file, reason: String(error) });
        }
      }
    }
    port.postMessage({ ...result, lines: job.section?.lines } satisfies FromThread<Found>);
  };
  port.on('message', (message: ToThread<Job>) => {
    if ('job' in message) {
      void run(message.job);
    } else {
      workspace.learn(message.known);
    }
  });
}

const isGone = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

/** A generator, so that a file that cannot be opened fails where its texts are used. */
function* textsOf(file: string, { texts, section, encoding }: FileJob): Generator<TextOfFile> {
  const open = texts?.[file];
  if (open !== undefined) {
    yield { text: open, line: 0 };
    return;
  }
  const read = withFile<TextOfFile>(file, (size, readBytes) => {
    if (size >= LARGE_FILE_BYTES || section) {
      return { later: objectTexts({ size, read: readBytes, configured: encoding }, { section }) };
    }
    const bytes = readBytes(0, size);
    return { now: [{ text: decode(bytes, detectEncoding(bytes, encoding).encoding), line: 0 }] };
  });
  yield* read ?? [];
}
