import { hash, timingSafeEqual } from 'node:crypto'

/** Compares a shared secret in constant time, whatever either length. */
export const sameSecret = (given: string, expected: string) =>
  timingSafeEqual(hash('sha256', given, 'buffer'), hash('sha256', expected, 'buffer'))
