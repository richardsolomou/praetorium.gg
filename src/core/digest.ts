const DIGEST_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
export const DIGEST_LENGTH = 9

/** 54 bits over UTF-16 code units, to tell parts apart and never to guard anything. */
export function digestOf(text: string) {
  let one = 0xdeadbeef
  let two = 0x41c6ce57
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at)
    one = Math.imul(one ^ unit, 2654435761)
    two = Math.imul(two ^ unit, 1597334677)
  }
  one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909)
  two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909)
  let digest = ''
  for (let low = one >>> 0, at = 0; at < 5; at++, low >>>= 6) digest += DIGEST_LETTERS[low & 63]
  for (let high = two >>> 0, at = 0; at < 4; at++, high >>>= 6) digest += DIGEST_LETTERS[high & 63]
  return digest
}
