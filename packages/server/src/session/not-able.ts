import { NotAbleToCheck } from '@cal/workspace';
import type { NotAble } from '../protocol.ts';

export const notAble = (reason: string): NotAble => ({ outcome: 'notAble', reason });

export function notAbleBy(error: unknown): NotAble {
  if (error instanceof NotAbleToCheck) {
    return notAble(error.message);
  }
  throw error;
}
