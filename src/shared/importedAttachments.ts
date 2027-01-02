import { groupBy } from '../core/collections'
import { vsLetsJoin } from './vsAttachmentView'
import type { TextRosterUnit } from '../core/textRoster'
import { normalized, type UnplacedChoice } from './importMismatch'
import type { LoadedCatalogue } from './catalogueIndex'
import { rosterAttachmentErrors } from './pricing'
import type { RosterPick } from '../core/roster'

/** The earliest links win among sets of one size, so an import keeps the same links each time. */
function largestAdmitted<T>(links: readonly T[], admitted: (chosen: readonly T[]) => boolean): readonly T[] {
  if (links.length > 6) {
    if (admitted(links)) return links
    // The second pass takes a link that needs a later one.
    const kept: T[] = []
    const skipped: T[] = []
    for (const candidate of links) (admitted([...kept, candidate]) ? kept : skipped).push(candidate)
    for (const candidate of skipped) if (admitted([...kept, candidate])) kept.push(candidate)
    return links.filter((candidate) => kept.includes(candidate))
  }
  const choose = (from: number, size: number): T[][] =>
    size === 0 ? [[]] : links.slice(from).flatMap((first, at) => choose(from + at + 1, size - 1).map((rest) => [first, ...rest]))
  for (let size = links.length; size > 0; size -= 1) {
    const found = choose(0, size).find(admitted)
    if (found) return found
  }
  return []
}

/**
 * Narrowed to the hosts nothing else can join where there are several, else all of them for the
 * list's own check to pick between, as a Champion of Titan beside a Strike Squad and a Paladin
 * Squad; a unit that can join none takes the group's one bodyguard.
 */
export function groupHostCandidates<T>(members: readonly T[], joins: (member: T, host: T) => boolean): Map<T, readonly T[]> {
  const candidates = new Map(members.map((member) => [member, members.filter((host) => host !== member && joins(member, host))]))
  const roots = members.filter((member) => !candidates.get(member)!.length)
  const hosts = new Map<T, readonly T[]>()
  for (const [member, found] of candidates) {
    if (!found.length) continue
    const amongRoots = found.filter((candidate) => roots.includes(candidate))
    hosts.set(member, found.length === 1 ? found : amongRoots.length ? amongRoots : found)
  }
  const single = (member: T) => {
    const found = hosts.get(member)
    return found?.length === 1 ? found[0] : undefined
  }
  const rootOf = (member: T) => {
    const seen = new Set<T>()
    let at = member
    for (let next = single(at); next !== undefined; next = single(at)) {
      if (seen.has(at)) return undefined
      seen.add(at)
      at = next
    }
    return at
  }
  const reached = new Set([...hosts.keys()].filter((member) => single(member) !== undefined).map(rootOf))
  // Two units that each join only the other leave the group as it was written.
  if (reached.has(undefined)) return new Map()
  const bodyguard = reached.size === 1 ? [...reached][0] : undefined
  if (bodyguard !== undefined) for (const root of roots) if (root !== bodyguard) hosts.set(root, [bodyguard])
  return hosts
}

/** Attaches the units a list groups without saying which leads which, noting each link it can't make. */
export function attachGroups(
  sources: readonly TextRosterUnit[],
  units: RosterPick[],
  sourceToImported: ReadonlyMap<number, number>,
  list: { catalogueId: string; detachmentIds: string[] },
  loaded: LoadedCatalogue,
  datasheetNameOf: (entryId: string) => string,
  unplaced: Map<number, Map<string, string>>,
) {
  // VS Data decides a joiner's hosts, as in the builder; a unit it records no hosts for joins none.
  const joins = (member: { entryId: string }, host: { entryId: string }) => {
    const joiner = loaded.vs?.saved.unit(list.catalogueId, member.entryId)
    const bodyguardUnit = loaded.vs?.saved.unit(list.catalogueId, host.entryId)
    return Boolean(loaded.vs && joiner && bodyguardUnit && vsLetsJoin(loaded.vs.definitions, joiner, bodyguardUnit))
  }
  // Judged in the whole list with each unit's loadout, since a Leader's wargear gives or takes away
  // hosts, and read at each unit's place, before pricing says each message once.
  const refusalsOf = (linked: readonly RosterPick[]) => {
    if (!linked.length) return []
    const places = new Set(linked.map((member) => units.indexOf(member)))
    return rosterAttachmentErrors({ ...list, disposition: null, waivedRules: ['warlord'], limit: 2000, units }, loaded).filter(
      (error) => error.kind === 'link' && places.has(error.position),
    )
  }
  const hostNameOf = (host: RosterPick) => datasheetNameOf(host.entryId)
  const grouped = [...sourceToImported].filter(([source]) => sources[source]!.group !== undefined)
  const candidates = [...groupBy(grouped, ([source]) => sources[source]!.group).values()].map((members) => {
    const picks = members.map(([, imported]) => units[imported]!)
    return [...groupHostCandidates(picks, joins)]
      .filter(([member]) => member.attachedTo === undefined)
      .map(([member, hosts]) => ({ member, hosts, source: members[picks.indexOf(member)]![0] }))
      .toSorted((left, right) => units.indexOf(left.member) - units.indexOf(right.member))
  })
  type Link = { member: RosterPick; host: RosterPick; source: number }
  const link = (links: readonly Link[], attach: boolean) => {
    for (const { member, host } of links) member.attachedTo = attach ? units.indexOf(host) : undefined
  }
  const single = candidates.map((group) =>
    group.flatMap(({ member, hosts, source }) => (hosts.length === 1 ? [{ member, host: hosts[0]!, source }] : [])),
  )
  // The host the list admits beside every other unit's one host, as a Champion of Titan's armour
  // lets it lead the Paladin Squad; where it admits none or several, the unit stays unattached with
  // a reason.
  link(single.flat(), true)
  const groups = candidates.map((group, at) =>
    [
      ...single[at]!,
      ...group.flatMap(({ member, hosts, source }) => {
        if (hosts.length === 1) return []
        const admitted = hosts.filter((host) => {
          link([{ member, host, source }], true)
          const refused = refusalsOf([member]).length > 0
          link([{ member, host, source }], false)
          return !refused
        })
        if (admitted.length === 1) return [{ member, host: admitted[0]!, source }]
        note(unplaced, source, [
          {
            name: `Attached to ${hosts.map(hostNameOf).join(' or ')}`,
            reason: admitted.length
              ? "as the list fields it, it can join more than one of them, and the list doesn't say which"
              : 'as the list fields it, it can join none of them',
          },
        ])
        return []
      }),
    ].toSorted((left, right) => units.indexOf(left.member) - units.indexOf(right.member)),
  )
  link(single.flat(), false)
  // Groups are judged together, as a Technomancer's Cryptothralls join only beside it; where the
  // list refuses one, each group keeps the most links pricing admits together.
  link(groups.flat(), true)
  const refused = refusalsOf(groups.flat().map(({ member }) => member))
  link(groups.flat(), false)
  for (const links of groups) {
    const kept = refused.length
      ? largestAdmitted(links, (chosen) => {
          link(chosen, true)
          const refusals = refusalsOf(chosen.map(({ member }) => member))
          link(chosen, false)
          return !refusals.length
        })
      : links
    link(kept, true)
    for (const left of links.filter((candidate) => !kept.includes(candidate))) {
      link([left], true)
      const reason = refusalsOf([left.member])[0]?.message
      link([left], false)
      note(unplaced, left.source, [
        {
          name: `Attached to ${hostNameOf(left.host)}`,
          reason: reason ? `as the list fields it, it ${reason}` : 'as the list fields it, it can join no unit in its group',
        },
      ])
    }
  }
}

export function note(found: Map<number, Map<string, string>>, unit: number, choices: readonly UnplacedChoice[]) {
  const named = found.get(unit) ?? new Map<string, string>()
  for (const choice of choices) named.set(choice.name, choice.reason)
  found.set(unit, named)
}

export function attachTextUnits(units: readonly TextRosterUnit[], picks: { attachedTo?: number }[], imported: ReadonlyMap<number, number>) {
  const importedSources = units.flatMap((_, source) => (imported.has(source) ? [source] : []))
  for (const source of importedSources) {
    const unit = units[source]!
    if (unit.attachedToEntry === undefined) continue
    const targets = importedSources.filter((candidate) => units[candidate]!.entry === unit.attachedToEntry)
    const pick = picks[imported.get(source)!]
    if (targets.length === 1 && targets[0] !== source && pick) pick.attachedTo = imported.get(targets[0]!)
  }
  const sourceOccurrences = new Map<string, number>()
  for (const source of importedSources) {
    const unit = units[source]!
    if (!unit.leading || unit.attachedToEntry !== undefined) continue
    const sourceName = normalized(unit.name)
    const targetName = normalized(unit.leading)
    const key = `${sourceName}\0${targetName}`
    const occurrence = sourceOccurrences.get(key) ?? 0
    sourceOccurrences.set(key, occurrence + 1)
    const named = importedSources.filter((candidate) => normalized(units[candidate]!.name) === targetName)
    const confirmed = named.filter((candidate) => normalized(units[candidate]!.leader ?? '') === sourceName)
    const target = imported.get(confirmed[occurrence] ?? named[occurrence] ?? -1)
    const pick = picks[imported.get(source) ?? -1]
    if (pick && target !== undefined) pick.attachedTo = target
  }

  const targetOccurrences = new Map<string, number>()
  for (const target of importedSources) {
    const unit = units[target]!
    if (!unit.leader) continue
    const targetName = normalized(unit.name)
    const sourceName = normalized(unit.leader)
    const key = `${targetName}\0${sourceName}`
    const occurrence = targetOccurrences.get(key) ?? 0
    targetOccurrences.set(key, occurrence + 1)
    const named = importedSources.filter((candidate) => normalized(units[candidate]!.name) === sourceName)
    const confirmed = named.filter((candidate) => normalized(units[candidate]!.leading ?? '') === targetName)
    const sourceAt = confirmed[occurrence] ?? named[occurrence] ?? -1
    const source = imported.get(sourceAt)
    const pick = picks[source ?? -1]
    const host = imported.get(target)
    if (pick && units[sourceAt]?.attachedToEntry === undefined && pick.attachedTo === undefined && host !== undefined)
      pick.attachedTo = host
  }
}
