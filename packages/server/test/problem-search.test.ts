import { setTimeout as delay } from 'node:timers/promises';
import { Baseline } from '@cal/core';
import { expect, test, vi } from 'vitest';
import { OpenDocument } from '../src/session/open-document.ts';
import { ProblemSearch } from '../src/session/problem-search.ts';
import { readSettings } from '../src/session/settings.ts';

const codeunit = (id: number, functions: number) => {
  const bodies = Array.from(
    { length: functions },
    (_, i) => `    PROCEDURE F${i}@${i + 1}();\n    BEGIN\n      Nowhere := ${i};\n    END;\n\n`,
  );
  return `OBJECT Codeunit ${id} Case\n{\n  CODE\n  {\n${bodies.join('')}    BEGIN\n    END.\n  }\n}\n`;
};

function sessionWith(...documents: OpenDocument[]) {
  const index = {
    busy: false,
    isRead: true,
    generation: 1,
    // Like the index, it answers later when it has to wait.
    ready: vi.fn(async (wait = 0) => {
      await delay(index.busy && wait ? 10 : 0);
      return !index.busy && index.isRead;
    }),
    currentGeneration: () => index.generation,
    includes: () => true,
    object: () => undefined,
    named: () => undefined,
  };
  const session = {
    index,
    documents: new Map(documents.map((open) => [open.uri, open])),
    settings: readSettings(),
    baselineFile: { accepted: new Baseline() },
    isCurrentSource: () => true,
  };
  const published: string[] = [];
  const failures: unknown[] = [];
  const search = new ProblemSearch(
    session,
    ({ uri }) => published.push(uri),
    (error) => failures.push(error),
  );
  return { index, published, failures, search };
}

test('Q-PER-1: the document in use is searched first, and a large one does not keep small ones waiting', async () => {
  const large = new OpenDocument('large', codeunit(1, 3000), 1);
  const small = new OpenDocument('small', codeunit(2, 2), 1);
  const used = new OpenDocument('used', codeunit(3, 50), 1);
  const { search, published } = sessionWith(large, used, small);
  search.documentChanged('used');
  await vi.waitFor(() => expect(published).toEqual(['used', 'small', 'large']), { timeout: 20_000 });
  expect(small.problemsOfMeaning.map(({ code }) => code)).toEqual(['unknown-name', 'unknown-name']);
});

test('SEM-100: a search waits while files are read, and ends when they declare something else', async () => {
  const large = new OpenDocument('large', codeunit(1, 3000), 1);
  const { index, search, published } = sessionWith(large);
  search.documentChanged('large');
  await vi.waitFor(() => expect(index.ready).toHaveBeenCalled());
  index.busy = true;
  await delay(300);
  expect(published).toEqual([]);
  index.generation++;
  index.busy = false;
  await delay(300);
  expect(large.problemsOfMeaning).toEqual([]);
  search.schedule();
  await vi.waitFor(() => expect(published).toEqual(['large']), { timeout: 20_000 });
});

test('Q-PER-1: files that change nothing do not keep a large document from being searched', async () => {
  const large = new OpenDocument('large', codeunit(1, 6000), 1);
  const { search, published } = sessionWith(large);
  const meanings = vi.spyOn(large, 'meanings');
  search.documentChanged('large');
  await vi.waitFor(() => expect(meanings).toHaveBeenCalled());
  search.schedule();
  await vi.waitFor(() => expect(published).toEqual(['large']), { timeout: 20_000 });
  await delay(400);
  expect(meanings).toHaveBeenCalledTimes(1);
});

test('Q-PER-4: thousands of findings take no more than their share', async () => {
  const { search, published } = sessionWith(new OpenDocument('many', codeunit(1, 12_000), 1));
  const start = performance.now();
  search.documentChanged('many');
  await vi.waitFor(() => expect(published).toEqual(['many']), { timeout: 60_000 });
  expect(performance.now() - start).toBeLessThan(15_000);
});

test('SEM-100: when the user stops the reading, what was found before is taken back', async () => {
  const open = new OpenDocument('open', codeunit(1, 1), 1);
  const { index, search, published } = sessionWith(open);
  search.documentChanged('open');
  await vi.waitFor(() => expect(open.problemsOfMeaning).toHaveLength(1));
  index.isRead = false;
  search.schedule();
  await vi.waitFor(() => expect(published).toEqual(['open', 'open']));
  expect(open.problemsOfMeaning).toEqual([]);
});

test('Q-COR-3: a fault in a check is reported, does not end the server, and the other documents get their problems', async () => {
  const good = new OpenDocument('good', codeunit(2, 1), 1);
  const open = new OpenDocument('open', codeunit(1, 1), 1);
  vi.spyOn(open, 'meanings').mockImplementation(() => {
    throw new Error('broken');
  });
  const { search, failures } = sessionWith(open, good);
  search.documentChanged('open');
  await vi.waitFor(() => expect(good.problemsOfMeaning).toHaveLength(1));
  expect(failures).toEqual([new Error('broken')]);
});
