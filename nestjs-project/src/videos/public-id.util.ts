import { randomBytes } from 'node:crypto';

/** 8 random bytes encode to 11 base64url characters. */
export function generatePublicId(): string {
  return randomBytes(8).toString('base64url');
}
