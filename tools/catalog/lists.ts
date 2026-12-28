/** Sorts in place, by code unit, so that the order does not depend on the locale. */
export const sortBy = <Item>(items: Item[], key: (item: Item) => string): Item[] =>
  items.sort((a, b) => {
    const [keyOfA, keyOfB] = [key(a), key(b)];
    if (keyOfA === keyOfB) {
      return 0;
    }
    return keyOfA < keyOfB ? -1 : 1;
  });

/** Without members that say nothing. An empty `params` does say something: there are none. */
export const compact = <T extends object>(item: T): T =>
  Object.fromEntries(
    Object.entries(item).filter(([key, value]) => {
      const isEmptyList = Array.isArray(value) && value.length === 0 && key !== 'params';
      return value !== undefined && !isEmptyList;
    }),
  ) as T;
