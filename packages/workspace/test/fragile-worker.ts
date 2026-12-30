// A program of threads that ends when it meets a bad file, as one that needs too much memory does.
import { basename } from 'node:path';
import { serveJobs } from '../src/jobs/thread-jobs.ts';

serveJobs(async (file) => {
  if (basename(file).startsWith('bad')) {
    process.exit(1);
  }
  return file;
});
