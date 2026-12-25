import fs from 'node:fs'
import path from 'node:path'
import type { VsDataSummariesFile } from '../shared/vsData'
import { readCatalogueComposition } from './catalogueComposition'

/** By BSData ids. */
export type AbsentAbility = readonly [datasheet: string, profile: string]
/** By BSData id and `abilityKey`. */
export type AbsentAbilityName = readonly [datasheet: string, key: string]

/** `directory` is the snapshot, or is under it for a rules version. */
export function compactReleaseIn(directory: string, editionId?: string) {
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
 * A Detachment another faction prints, as a Chapter prints a Space Marines one, takes the absences of the one faction
 * VS Data holds it under.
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
