export const routeSlug = (name: string) =>
  name
    .split(' - ')
    .at(-1)!
    .toLowerCase()
    .replaceAll(/['’]/g, '')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/**
 * An accented name's address as if written without its accents, as `kharn-the-betrayer` for Khârn the Betrayer, whose
 * address `kh-rn-the-betrayer` keeps no letter to guess. Only a lookup's last fallback: no address is printed in it.
 */
export const plainSlug = (name: string) => routeSlug(name.normalize('NFKD').replaceAll(/\p{M}/gu, ''))
