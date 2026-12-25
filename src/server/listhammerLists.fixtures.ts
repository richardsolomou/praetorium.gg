/** A Listhammer faction page holding these lists, written as Nuxt writes one: a flat array whose values are indexes into it. */
export function factionPage(rows: readonly object[], names: object = {}) {
  const values: unknown[] = []
  const write = (value: unknown): number => {
    const at = values.push(null) - 1
    if (Array.isArray(value)) values[at] = value.map(write)
    else if (value && typeof value === 'object')
      values[at] = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, write(entry)]))
    else values[at] = value
    return at
  }
  values.push(['ShallowReactive', 1])
  write({ data: { 'recentLists-40k-Orks': { result: rows, totalCount: rows.length }, stats: names } })
  return `<html><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(values)}</script></html>`
}
