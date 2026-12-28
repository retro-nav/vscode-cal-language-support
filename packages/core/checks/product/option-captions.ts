// The options of the table fields of CRONUS and their captions, from the metadata.
import { readFileSync, readdirSync } from 'node:fs';
import { NOTE } from '../../src/index.ts';
import { PRODUCT, attributesOf } from './product-xml.ts';

export interface OptionCaption {
  place: string;
  options: string;
  caption: string;
}

const NEXT_LANGUAGE = /;(?=(?:[A-Z]{3}|@@@)=)/;
const LANGUAGE = /^(?<code>[A-Z]{3}|@@@)=/;

export function* tableCaptions(): Generator<OptionCaption> {
  for (const file of readdirSync(`${PRODUCT}/objects`).filter((name) => /^table-\d+\.xml$/.test(name))) {
    const xml = readFileSync(`${PRODUCT}/objects/${file}`, 'utf8');
    for (const [field] of xml.matchAll(/<Field [^>]*>/g)) {
      const { Name = '', OptionString, OptionCaptionML } = attributesOf(field);
      for (const written of OptionString && OptionCaptionML ? OptionCaptionML.split(NEXT_LANGUAGE) : []) {
        if (LANGUAGE.exec(written)?.groups?.code !== NOTE) {
          yield { place: `${file} ${Name}`, options: OptionString, caption: written.replace(LANGUAGE, '') };
        }
      }
    }
  }
}
