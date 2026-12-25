/** Names compared by their letters and digits alone, without the "upgrade" BSData adds to some (Character upgrade). */
export const same = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\bupgrade$/, '')
    .replace(/[^a-z0-9]/g, '')
