/**
 * A terrain layout's geometry, a mission pack's missions or a large datasheet outgrows what many assistants read in one
 * tool result.
 */

import type { ReferenceDocument } from '../contracts/reference'

type ReferenceRecord = { document: ReferenceDocument; data: unknown }

export type ReferenceRecordFilter = { sections?: readonly string[]; layout?: string }

/**
 * Measured records run from about 11,000 characters (a deployment) through 53,000 (a Knight datasheet) to 141,000 (a
 * mission pack).
 */
export const LARGE_RECORD_CHARACTERS = 25_000

const ALWAYS_KEPT = [
  'id',
  'kind',
  'name',
  'title',
  'url',
  'source',
  'objectiveSource',
  'publisherObjectiveUrl',
  'publisherTerrainUrl',
  'publisherUrl',
  'provenance',
  'revisions',
  'attribution',
  'citations',
]

/** The fields whose entries each name terrain layouts, and how to match one entry against a layout id. */
const LAYOUT_FIELDS = {
  objectiveSets: (entry: Entry, layout: string) => (entry.terrainId === layout ? entry : null),
  setups: (entry: Entry, layout: string) => {
    const terrain = entries(entry.terrain).filter((candidate) => candidate.id === layout)
    if (!terrain.length) return null
    const deploymentIds = new Set(terrain.map((candidate) => candidate.deploymentId))
    return { ...entry, terrain, deployments: entries(entry.deployments).filter((deployment) => deploymentIds.has(deployment.id)) }
  },
} as const
const LAYOUT_FIELD_NAMES = Object.keys(LAYOUT_FIELDS) as (keyof typeof LAYOUT_FIELDS)[]

type Entry = Record<string, unknown>
const isEntry = (value: unknown): value is Entry => typeof value === 'object' && value !== null && !Array.isArray(value)
const entries = (value: unknown) => (Array.isArray(value) ? value.filter(isEntry) : [])

const layoutIds = (field: keyof typeof LAYOUT_FIELDS, value: unknown) =>
  field === 'objectiveSets'
    ? entries(value).map((entry) => entry.terrainId)
    : entries(value).flatMap((setup) => entries(setup.terrain).map((terrain) => terrain.id))

/**
 * Names assistants ask for that one field of a datasheet answers, used only where the record has no field of the asked
 * name and has this one. A datasheet's profiles hold its models' and its weapons' characteristics.
 */
const SECTION_SYNONYMS: Record<string, string> = {
  weapons: 'profiles',
  rangedWeapons: 'profiles',
  weaponProfiles: 'profiles',
  modelProfiles: 'profiles',
  profile: 'profiles',
  stats: 'profiles',
  options: 'wargearOptions',
  loadouts: 'loadout',
  unitComposition: 'composition',
  unitCosts: 'costs',
  leader: 'leaders',
}

/** Asked names the record lacks are answered by what it has; a refusal, when it has none of them, names the valid options. */
export function filterReferenceRecord(record: ReferenceRecord, { sections, layout }: ReferenceRecordFilter) {
  const { document } = record
  const data = isEntry(record.data) ? record.data : {}
  const names = Object.keys(data)
  const has = (name: string | undefined): name is string => name !== undefined && Object.hasOwn(data, name)
  // The field of data that answers an asked name, if any.
  const read = (name: string) => [name, Object.hasOwn(SECTION_SYNONYMS, name) ? SECTION_SYNONYMS[name] : undefined].find(has)
  const renamed = sections?.filter((name) => !has(name) && read(name)) ?? []
  const missing = sections?.filter((name) => !read(name)) ?? []
  const lacking = `${document.id} has no section named ${missing.join(', ')}. Its sections are: ${names.join(', ')}.`
  if (sections && missing.length === sections.length) return { error: lacking }
  const note = [...renamed.map((name) => `${name} is read from ${read(name) ?? name}.`), ...(missing.length ? [lacking] : [])].join(' ')
  let picked: Entry = data
  let layoutField: keyof typeof LAYOUT_FIELDS | null = null
  if (layout !== undefined) {
    layoutField = LAYOUT_FIELD_NAMES.find((field) => Array.isArray(data[field])) ?? null
    if (!layoutField)
      return {
        error: `${document.id} does not hold several terrain layouts. layout picks one of a deployment’s objectiveSets or a mission’s setups; read a terrain layout’s own record, and pass sections such as objectives to leave out its geometry.`,
      }
    const id = layout.startsWith('terrain:') ? layout.slice('terrain:'.length) : layout
    const match = LAYOUT_FIELDS[layoutField]
    const matched = entries(data[layoutField]).flatMap((entry) => match(entry, id) ?? [])
    if (!matched.length)
      return {
        error: `${document.id} has no terrain layout ${layout}. Its layouts are: ${[...new Set(layoutIds(layoutField, data[layoutField]))].join(', ') || 'none'}.`,
      }
    picked = { ...data, [layoutField]: matched }
  }
  const asked = sections ? sections.flatMap((name) => read(name) ?? []) : names
  const wanted = new Set([...ALWAYS_KEPT, ...asked, ...(layoutField ? [layoutField] : [])])
  const kept = names.filter((name) => wanted.has(name))
  return {
    record: {
      document: { ...document, sections: [] },
      data: Object.fromEntries(kept.map((name) => [name, picked[name]])),
      filter: {
        sections: kept,
        omitted: names.filter((name) => !wanted.has(name)),
        layout: layout ?? null,
        ...(missing.length ? { missing } : {}),
        ...(note ? { note } : {}),
      },
    },
  }
}

export function largeRecordNote(record: ReferenceRecord, characters: number) {
  if (characters <= LARGE_RECORD_CHARACTERS) return null
  const data = isEntry(record.data) ? record.data : {}
  const sizes = Object.entries(data)
    .map(([name, value]) => [name, JSON.stringify(value)?.length ?? 0] as const)
    .toSorted(([, left], [, right]) => right - left)
  // Fields of a few hundred characters are not worth naming; the largest one always is.
  const largest = sizes.filter(([, size], index) => index === 0 || size >= 1_000).slice(0, 4)
  const documentSections = JSON.stringify(record.document.sections).length
  const layouts = LAYOUT_FIELD_NAMES.find((field) => layoutIds(field, data[field]).length > 1)
  return [
    `This record is ${characters.toLocaleString('en')} characters, more than some assistants read in one tool result.`,
    `Its largest sections are ${largest.map(([name, size]) => `${name} (${size.toLocaleString('en')})`).join(', ')}.`,
    `Call get_reference_record again with sections naming only the ones you need, out of ${Object.keys(data).join(', ')}; a filtered answer also leaves out document.sections (${documentSections.toLocaleString('en')}).`,
    ...(layouts ? [`Pass layout with one terrain layout id from ${layouts} to read that layout alone.`] : []),
    ...(record.document.id.startsWith('mission-pack:')
      ? ['Each of its missions is also its own record, mission:<pack id>:<mission id>.']
      : []),
  ].join(' ')
}
