import { readFileSync } from 'node:fs';
import { type Detected, decode, detectEncoding } from '@cal/core';

export interface Source {
  text: string;
  encoding: Detected['encoding'];
}

/** A whole file, read as the workspace reads it. */
export function readSource(file: string, configured: string | undefined): Source {
  const bytes = readFileSync(file);
  const { encoding } = detectEncoding(bytes, configured);
  return { text: decode(bytes, encoding), encoding };
}
