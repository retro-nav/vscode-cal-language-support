import type { ObjectDeclaration } from '@cal/core';

/** Whoever unpacks a message or a record is busy until it is done, so each stays small: about this many declarations (Q-PER-4). */
const MAX_WEIGHT = 2000;

const weightOf = ({ fields, functions, columns }: ObjectDeclaration) =>
  1 + fields.length + functions.length + columns.length;

/** Collects declarations until there are enough for one message or record. */
export class Portion<Item> {
  private items: Item[] = [];
  private weight = 0;

  get isEmpty() {
    return !this.items.length;
  }
  get isFull() {
    return this.weight > MAX_WEIGHT;
  }
  /** Counts an object, which comes in with the item that holds it. */
  weigh(object: ObjectDeclaration) {
    this.weight += weightOf(object);
  }
  /** Adds an item that is complete. */
  add(item: Item) {
    this.items.push(item);
  }
  /** Counts a file, also when it holds nothing. */
  weighFile() {
    this.weight++;
  }
  /** What was collected; the next portion begins. */
  take(): Item[] {
    const { items } = this;
    this.items = [];
    this.weight = 0;
    return items;
  }
}
