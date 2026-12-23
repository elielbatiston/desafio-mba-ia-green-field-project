import { QueryFailedError } from 'typeorm';

/** The error shape `pg` produces for a unique constraint violation. */
export function uniqueViolation(column: string): QueryFailedError {
  return Object.assign(new QueryFailedError('INSERT', [], new Error()), {
    code: '23505',
    detail: `Key (${column})=(x) already exists.`,
  });
}
