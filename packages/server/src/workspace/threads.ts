import { availableParallelism } from 'node:os';
import { type MessagePort, Worker, parentPort } from 'node:worker_threads';
import type { Section } from '@cal/core';

/** More are hardly faster, and each needs 200 MB. */
const MAX_THREADS = 3;
/** One processor is left for the thread that answers the editor. */
export const threadCount = () => Math.max(1, Math.min(MAX_THREADS, availableParallelism() - 1));

export const startThread = (program: string) =>
  new Worker(program, { resourceLimits: { maxYoungGenerationSizeMb: 32, maxOldGenerationSizeMb: 1024 } });

/** The port to the thread that started this one. */
export function portToParent(): MessagePort {
  if (!parentPort) {
    throw new Error('this program runs only as a thread of the server');
  }
  return parentPort;
}

/** A large file in equal parts, one job each. They begin at multiples of four bytes, so that no code unit of UTF-16 is cut in two. */
export function sectionsOf(size: number, count: number): (Section & { index: number })[] {
  const step = Math.ceil(size / count / 4) * 4;
  return Array.from({ length: count }, (_, index) => ({
    index,
    from: index * step,
    to: index === count - 1 ? size : (index + 1) * step,
  }));
}
