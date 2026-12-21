const PRIME = 0x100000001b3n
const MASK = (1n << 64n) - 1n

/** FNV-1a, 64 bits, over UTF-8, as 16 hex digits: part of stored and published formats, so it never changes. */
export function fnv1a64(text: string) {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(text)) hash = ((hash ^ BigInt(byte)) * PRIME) & MASK
  return hash.toString(16).padStart(16, '0')
}
