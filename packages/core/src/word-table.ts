export type WordTable = Readonly<Record<string, string | undefined>>;

/** A lookup for words that users write. It has no prototype, so that `constructor` is not found in it either. */
export const wordTable = (entries: Readonly<Record<string, string>>): WordTable =>
  Object.assign(Object.create(null), entries);
