export const ROSTER_GROUPINGS = ['none', 'faction', 'detachment', 'size', 'play'] as const
export type RosterGrouping = (typeof ROSTER_GROUPINGS)[number]

/** Groups run in `rank` order, then by `label`. */
export type RosterGroup = { key: string; label: string; rank: number }

type Entry<T> = { roster: T; variant: boolean }

/** A variant goes in its head's group, so a variant set never splits. */
export function groupedEntries<T>(entries: readonly Entry<T>[], groupOf: (roster: T) => RosterGroup, locale?: string) {
  const groups = new Map<string, { group: RosterGroup; entries: Entry<T>[] }>()
  let current: { group: RosterGroup; entries: Entry<T>[] } | undefined
  for (const entry of entries) {
    if (!entry.variant || !current) {
      const group = groupOf(entry.roster)
      current = groups.get(group.key) ?? { group, entries: [] }
      groups.set(group.key, current)
    }
    current.entries.push(entry)
  }
  return [...groups.values()].toSorted(
    (left, right) => left.group.rank - right.group.rank || left.group.label.localeCompare(right.group.label, locale),
  )
}

/**
 * A collapsed group shows only its heading, and nothing follows the first group cut short, so no heading appears beyond
 * rosters still to load.
 */
export function groupsPage<T>(
  groups: readonly { group: RosterGroup; entries: Entry<T>[] }[],
  collapsed: (key: string) => boolean,
  budget: number,
) {
  const shown: { group: RosterGroup; entries: Entry<T>[]; total: number }[] = []
  let left = budget
  for (const { group, entries } of groups) {
    if (collapsed(group.key)) {
      shown.push({ group, entries: [], total: entries.length })
      continue
    }
    if (left <= 0) return { shown, more: true }
    const taken = entries.slice(0, left)
    left -= taken.length
    shown.push({ group, entries: taken, total: entries.length })
    if (taken.length < entries.length) return { shown, more: true }
  }
  return { shown, more: false }
}
