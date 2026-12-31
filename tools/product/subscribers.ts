// Compares the parameters of subscribers with those of the events in CRONUS that C/AL code publishes (DCL-041).
import { compiledObjects, compiledOf } from './cronus.ts';

interface Parameter {
  name: string;
  byReference: boolean;
}
interface Publisher {
  sendsItself: boolean;
  parameters: Parameter[];
}
export interface SubscriberCounts {
  subscribers: number;
  sameName: number;
  otherName: number;
  /** Among those with the same name: at another place than in the publisher. */
  otherPlace: number;
  /** Among those with the same name: `VAR` on one side only. */
  withoutVar: number;
  addedVar: number;
}

const HEAD = String.raw`[^\n]*\n(?:\s*\[[^\n]*\n)*\s*(?:private|public|internal|protected) \w+ (\w+)\((.*)\)\s*\n`;
const PUBLISHER = new RegExp(String.raw`\[NavEvent\(NavEventType\.\w+,(true|false)${HEAD}`, 'g');
const SUBSCRIBER = new RegExp(String.raw`\[NavEventSubscriber\(ObjectType\.(\w+),(\d+),@"(\w+)"${HEAD}`, 'g');

const keyOf = (object: string, event: string) => `${object} ${event}`.toLowerCase();

export function countSubscribers(): SubscriberCounts {
  const counts: SubscriberCounts = {
    subscribers: 0,
    sameName: 0,
    otherName: 0,
    otherPlace: 0,
    withoutVar: 0,
    addedVar: 0,
  };
  const sources = compiledObjects().map((object) => ({ object, code: compiledOf(object) }));
  const publishers = new Map(
    sources.flatMap(({ object, code }) =>
      [...code.matchAll(PUBLISHER)].map(([, sender, name, list]): [string, Publisher] => [
        keyOf(object, name),
        { sendsItself: sender === 'true', parameters: parametersIn(list) },
      ]),
    ),
  );
  for (const { code } of sources) {
    for (const [, type, id, event, , list] of code.matchAll(SUBSCRIBER)) {
      const publisher = publishers.get(keyOf(`${type}-${id}`, event));
      if (publisher) {
        compare(parametersIn(list), publisher, counts);
      }
    }
  }
  return counts;
}

function compare(parameters: Parameter[], publisher: Publisher, counts: SubscriberCounts) {
  counts.subscribers++;
  for (const [place, { name, byReference }] of parameters.entries()) {
    const publishedPlace = publisher.parameters.findIndex((parameter) => parameter.name === name);
    const published = publisher.parameters[publishedPlace];
    if (published) {
      counts.sameName++;
      counts.otherPlace += Number(place !== publishedPlace);
      counts.withoutVar += Number(published.byReference && !byReference);
      counts.addedVar += Number(!published.byReference && byReference);
    } else if (!publisher.sendsItself || name !== 'sender') {
      counts.otherName++;
    }
  }
}

const parametersIn = (list: string): Parameter[] =>
  splitAtCommas(list).map((parameter) => ({
    name: /(\w+)\s*$/.exec(parameter)?.[1].toLowerCase() ?? '',
    byReference: /\bByRef<|NavByReference/.test(parameter),
  }));

/** Not at the commas inside of `<…>`, `(…)` and `[…]`. */
function splitAtCommas(list: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const sign of list) {
    depth += Number('<(['.includes(sign)) - Number('>)]'.includes(sign));
    if (sign === ',' && depth === 0) {
      parts.push('');
    } else {
      parts[parts.length - 1] += sign;
    }
  }
  return parts.filter((part) => part.trim());
}
