/** In UTF-8 bytes. */
export const jsonByteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength
