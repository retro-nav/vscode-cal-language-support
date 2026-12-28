import { expect, test, vi } from 'vitest';
import { OpenDocument } from '../src/session/open-document.ts';
import { ProblemSearch } from '../src/session/problem-search.ts';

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
    ready: async () => index.isRead,
    currentGeneration: () => 1,
    object: () => undefined,
    named: () => undefined,
  };
  const session = { index, documents: new Map(documents.map((open) => [open.uri, open])), isCurrentSource: () => true };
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
  search.schedule('used');
  await vi.waitFor(() => expect(published).toEqual(['used', 'small', 'large']), { timeout: 20_000 });
  expect(small.problemsOfMeaning.map(({ code }) => code)).toEqual(['unknown-name', 'unknown-name']);
});

test('SEM-100: files that change during a search end it, and nothing half known is shown', async () => {
  const large = new OpenDocument('large', codeunit(1, 3000), 1);
  const { index, search, published } = sessionWith(large);
  const ready = vi.spyOn(index, 'ready');
  search.schedule('large');
  await vi.waitFor(() => expect(ready).toHaveBeenCalled());
  index.busy = true;
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(published).toEqual([]);
  expect(large.problemsOfMeaning).toEqual([]);
});

test('SEM-100: when the user stops the reading, what was found before is taken back', async () => {
  const open = new OpenDocument('open', codeunit(1, 1), 1);
  const { index, search, published } = sessionWith(open);
  search.schedule('open');
  await vi.waitFor(() => expect(open.problemsOfMeaning).toHaveLength(1));
  index.isRead = false;
  search.schedule();
  await vi.waitFor(() => expect(published).toEqual(['open', 'open']));
  expect(open.problemsOfMeaning).toEqual([]);
});

test('Q-COR-3: a fault in a check is reported and does not end the server', async () => {
  const open = new OpenDocument('open', codeunit(1, 1), 1);
  vi.spyOn(open, 'meanings').mockImplementation(() => {
    throw new Error('broken');
  });
  const { search, failures } = sessionWith(open);
  search.schedule('open');
  await vi.waitFor(() => expect(failures).toEqual([new Error('broken')]));
});
