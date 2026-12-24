import fs from 'node:fs'
import path from 'node:path'
import { abilityKey } from '../shared/vsDataAbilities'
import type { VsDataSummariesFile } from '../shared/vsData'
import { readCatalogueComposition } from './catalogueComposition'

/** A datasheet and an ability profile on it, by BSData ids, that a rules version does not print. */
export type AbsentAbility = readonly [datasheet: string, profile: string]
/** A datasheet, by BSData id, and the `abilityKey` of an ability on it that a rules version does not print. */
export type AbsentAbilityName = readonly [datasheet: string, key: string]

/** A rules version's compacted release, read from the snapshot `directory` is, or is under for a rules version. */
export function compactReleaseIn(directory: string, editionId?: string) {
  // The base rules version is read from the snapshot's root even when named.
  const root = editionId && path.basename(path.dirname(directory)) === 'editions' ? path.resolve(directory, '..', '..') : directory
  const editions = readCatalogueComposition(root)?.editions ?? []
  const entry = editions.find((candidate) => (editionId ? candidate.edition.id === editionId : candidate.base))
  const id = entry?.summaries ?? entry?.edition.id ?? editionId
  const file = id ? path.join(root, 'summaries', `${id}.json`) : null
  if (!file || !fs.existsSync(file)) return null
  return JSON.parse(fs.readFileSync(file, 'utf8')) as {
    entries: Record<string, string[]>
    absentAbilities?: AbsentAbility[]
    absentAbilityNames?: AbsentAbilityName[]
    retiredAbilities?: string[]
    absentDetachmentRules?: [string, string][]
    keywords?: Record<string, string>
    units?: VsDataSummariesFile['units']
  }
}

type ReleaseAbsences = {
  entries: Readonly<Record<string, readonly string[]>>
  absentDetachmentRules?: readonly (readonly [string, string])[]
} | null

/**
 * The `abilityKey`s of the rules a rules version marks absent under a Detachment, by the Praetorium faction and Detachment
 * slugs that print it: its own Detachment's, and, where another faction prints it, as a Chapter prints a Space Marines
 * Detachment, those of the one faction VS Data holds that Detachment under.
 */
export function absentDetachmentRuleKeys(release: ReleaseAbsences): (faction: string, detachment: string) => ReadonlySet<string> {
  const none: ReadonlySet<string> = new Set()
  const pairs = release?.absentDetachmentRules ?? []
  if (!pairs.length) return () => none
  const units = new Set(Object.keys(release!.entries).flatMap((key) => (key.startsWith('unit:') ? [key.slice('unit:'.length)] : [])))
  const marked = new Map<string, Set<string>>()
  const holders = new Map<string, Set<string>>()
  const hold = (owner: string) => {
    const [faction, detachment, ...rest] = owner.split('.')
    if (!faction || !detachment || rest.length || units.has(owner)) return
    holders.set(detachment, (holders.get(detachment) ?? new Set()).add(faction))
  }
  for (const key of Object.keys(release!.entries)) if (key.startsWith('ability:')) hold(key.slice('ability:'.length, key.lastIndexOf('.')))
  for (const [detachment, key] of pairs) {
    marked.set(detachment, (marked.get(detachment) ?? new Set()).add(key))
    hold(detachment)
  }
  return (faction, detachment) => {
    const owners = holders.get(detachment)
    const held = owners?.size === 1 ? marked.get(`${[...owners][0]}.${detachment}`) : undefined
    const own = marked.get(`${faction}.${detachment}`)
    return own && held ? new Set([...own, ...held]) : (own ?? held ?? none)
  }
}

/** Whether a rules version marks a Detachment's rule absent, as `absentDetachmentRuleKeys` reads its releases. */
export function absentDetachmentRule(release: ReleaseAbsences): (faction: string, detachment: string, rule: string) => boolean {
  const keys = absentDetachmentRuleKeys(release)
  return (faction, detachment, rule) => keys(faction, detachment).has(abilityKey(rule))
}
