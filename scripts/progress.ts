/**
 * Measures #2007's progress and writes it into two issues: how much of list building comes from VS Data, and how many code
 * paths still read BSData, Game Datacards or the MFM fork. Reads the outputs `scripts/vsDataChoiceParity.ts --json` and
 * `scripts/vsDataAttachmentParity.ts` leave in `--from` for each rules version, the catalogue snapshot and the code itself.
 * Names, IDs and counts only. With `--publish`, updates each issue found by its exact title, and comments the headline
 * numbers when they moved. `--corpus` adds the share of tournament lists `scripts/importCorpus.ts run --out` read cleanly,
 * which only a local run has.
 *
 *   pnpm exec tsx scripts/progress.ts [--catalogue catalogue-data] [--from data-dev/progress] [--corpus results.json] [--publish]
 *   pnpm exec tsx scripts/progress.ts editions
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { type Definition, type VsDataDefinitions, vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { idsIn } from '../src/shared/vsDataPoints'
import {
  builtAsVsPicks,
  type ChoiceParityResult,
  fitSections,
  headlineIn,
  headlineMarker,
  type Item,
  percent,
  reasonOf,
  renderTable,
  type Row,
  rowOf,
  type Section,
} from './lib/progress'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    catalogue: { type: 'string', default: 'catalogue-data' },
    from: { type: 'string', default: 'data-dev/progress' },
    corpus: { type: 'string' },
    publish: { type: 'boolean', default: false },
  },
})

const native = JSON.parse(fs.readFileSync('src/shared/vsNativeUnits.json', 'utf8')) as Record<string, string[]>

// The rules versions a parity run covers: those `vsDataChoiceParity.ts --write` keeps VS picks for.
if (positionals[0] === 'editions') {
  console.log(JSON.stringify(Object.keys(native)))
  process.exit(0)
}

const VS_ISSUE = 'Progress: building from VS Data'
const REMOVAL_ISSUE = 'Progress: removing BSData, Game Datacards and the MFM fork'
const directory = path.resolve(values.catalogue)
const from = path.resolve(values.from)
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
const optionalJson = (file: string) => (fs.existsSync(file) ? readJson(file) : undefined)

const legacyMap = (name: string) =>
  z.object({ ids: z.record(z.string(), z.string()) }).parse(readJson(path.join('catalogue', 'legacy-ids', `${name}.json`))).ids
const detachmentIds = legacyMap('detachments')
const enhancementIds = legacyMap('enhancements')

const summariesSchema = z.object({ stratagems: z.array(z.object({ id: z.string(), name: z.string(), detachment: z.string().nullable() })) })
const effectsSchema = z.object({ effects: z.record(z.string(), z.record(z.string(), z.unknown())) })
const attachmentSchema = z.object({
  pairCounts: z.record(z.string(), z.object({ same: z.number(), lost: z.number(), added: z.number(), conditional: z.number() })),
  transportCounts: z.object({ transports: z.number(), fromVsData: z.number() }),
  printedTransports: z.array(z.string()),
  attachments: z.record(
    z.string(),
    z.object({
      lost: z.array(z.string()),
      added: z.array(z.string()),
      conditional: z.array(z.string()),
      readerMissed: z.array(z.string()).default([]),
      unhosted: z.array(z.string()).default([]),
    }),
  ),
})
/** Attachment pairs VS Data drops that have been ruled corrections, each with its ruling; any other drop is still work. */
const rulings = z
  .array(z.object({ joiner: z.string(), host: z.string(), ruling: z.string() }))
  .parse(readJson(path.join('scripts', 'attachmentRulings.json')))
const ruled = new Set(rulings.map(({ joiner, host }) => `${joiner}\u0000${host}`))
const corpusSchema = z.array(z.object({ units: z.number(), unknown: z.array(z.unknown()), unplaced: z.array(z.unknown()) }))

type Release = {
  id: string
  name: string
  base: boolean
  definitions: VsDataDefinitions
  stratagems: z.infer<typeof summariesSchema>['stratagems']
  effects: Record<string, Record<string, unknown>>
  choice?: ChoiceParityResult
  attachments?: z.infer<typeof attachmentSchema>
}

const composition = readCatalogueComposition(directory)
if (!composition) throw new Error(`${directory} has no catalogue composition`)
const releases: Release[] = composition.editions
  .flatMap((entry) => {
    const id = entry.edition.id
    const file = (suffix: string) => path.join(directory, 'summaries', `${entry.base ? (entry.summaries ?? id) : id}${suffix}`)
    if (!(id in native) || !fs.existsSync(file('.construction.json'))) return []
    const attachments = optionalJson(path.join(from, `vs-data-attachment-parity-${id}.json`))
    return [
      {
        id,
        name: entry.edition.name,
        base: Boolean(entry.base),
        definitions: vsDataDefinitions(vsDataConstructionSchema.parse(readJson(file('.construction.json')))),
        stratagems: summariesSchema.parse(readJson(file('.json'))).stratagems,
        effects: fs.existsSync(file('.effects.json')) ? effectsSchema.parse(readJson(file('.effects.json'))).effects : {},
        choice: optionalJson(path.join(from, `${id}.choice.json`)) as ChoiceParityResult | undefined,
        attachments: attachments ? attachmentSchema.parse(attachments) : undefined,
      },
    ]
  })
  .toSorted((one, other) => Number(other.base) - Number(one.base) || one.name.localeCompare(other.name, undefined, { numeric: true }))
const current = releases[0]
if (!current?.base) throw new Error(`${directory} keeps no VS Data release for its current rules version`)

/** The datasheets a list may take: none VS Data marks unavailable, nor one that only enters with another (`perRoster: 0`). */
const takenUnits = (release: Release) =>
  release.definitions.all('unit').filter((unit) => !release.definitions.unavailable.has(unit.id) && unit.data.perRoster !== 0)
const unitName = (unit: Definition<'unit'>) => (unit.data.legends ? `${unit.name} (Legends)` : unit.name)
/** Whether matched-play lists may take the datasheet: VS Data flags neither Warhammer Legends nor a Crucible copy on it. */
const inMatchedPlay = (unit: Definition<'unit'>) => !unit.data.legends && !unit.data.crucible
/** The datasheets a matched-play list may take, by ID: a compared ID the release does not define is none of them. */
const matchedPlayIds = (release: Release) =>
  new Set(
    takenUnits(release)
      .filter(inMatchedPlay)
      .map((unit) => unit.id),
  )
const factionName = (release: Release, faction: string) => release.definitions.get('faction', faction)?.name ?? faction
const hasEffects = (release: Release, id: string) => Object.keys(release.effects[`ability:${id}`] ?? {}).length > 0
/** The kinds of effect block a rule's VS Data record carries, `references` being links to other records rather than an effect. */
const effectKinds = (release: Release, id: string) =>
  Object.keys(release.effects[`ability:${id}`] ?? {}).filter((kind) => kind !== 'references')
/** The kinds of effect block a rule's VS Data record leaves `{ unresolved }`, which a reader by its ID has nothing to act on. */
const unresolvedKinds = (release: Release, id: string) =>
  Object.entries(release.effects[`ability:${id}`] ?? {}).flatMap(([kind, block]) =>
    block && typeof block === 'object' && 'unresolved' in block ? [kind] : [],
  )
/**
 * The kinds of effect block players get from a Detachment's own `rules`, read by each rule's VS Data ID rather than its card's
 * text joined to facts: `weaponAbilities` by `weaponAbilitiesFromDetachments`, `combat` by `rosterCombatRules`,
 * `reminder` by `detachmentReference`, `invulnerableSave` by `invulnerableSavesWithDetachments`, `reserves` by
 * `calculateRoster`'s Strategic Reserves exemptions, `armyFaction` by `outsideArmyFaction`, which `vsDetachmentRules`
 * and `rosterCombatRules` leave a rule out by, `options` by `battleChoiceAllowancesFor`, which matches the group a rule
 * offers to the allowances that widen its battle choice, `movement` by `measureRosterUnits`, which grades the
 * keyword-scoped moves `scopedMovementTools` reads, and `grants`: abilities by `abilitiesFromDetachments`, the units
 * the player picks as the battle begins by `calculateRoster`, and keywords by `detachmentKeywordsOf`, and `cpGain` in
 * its event form by `detachmentEventCpGains`, which freezes it with a fielded list for its side to claim by the rule's
 * name; a gain at a fixed moment has no holder there, so `detachmentKinds` names that form apart and it stays unread. A PR that moves
 * another kind adds it here.
 */
const DETACHMENT_KINDS_READ_BY_ID = new Set([
  'weaponAbilities',
  'combat',
  'reminder',
  'invulnerableSave',
  'reserves',
  'armyFaction',
  'options',
  'movement',
  'grants',
  'cpGain',
])
/** The kinds a Detachment rule's record carries, its `cpGain` at a fixed moment named apart, since only the event form is read. */
const detachmentKinds = (release: Release, id: string) =>
  effectKinds(release, id).map((kind) => {
    const block = release.effects[`ability:${id}`]?.[kind]
    return kind === 'cpGain' && block && typeof block === 'object' && 'timing' in block ? 'cpGain (at a fixed moment)' : kind
  })

/**
 * Every datasheet VS Data defines and offers, or only those `only` keeps, done once the builder adds it as a VS pick, else why
 * the parity tool keeps it back. One that agrees on every check is kept back for being a Warhammer Legends or Crucible one
 * the picker doesn't offer, which `vsDataChoiceParity.ts --write` leaves to the catalogue, or else is waiting for that run
 * to promote it.
 */
function datasheets(release: Release, only: (unit: Definition<'unit'>) => boolean = () => true): Item[] {
  const verdicts = new Map(release.choice?.units.map((verdict) => [verdict.unit, verdict]))
  const built = builtAsVsPicks(native[release.id], release.choice)
  return takenUnits(release)
    .filter(only)
    .map((unit) => {
      const verdict = verdicts.get(unit.id)
      const reason = !release.choice
        ? undefined
        : !verdict
          ? 'no catalogue datasheet stands for it'
          : verdict.held
            ? `held back: ${verdict.held}`
            : (reasonOf(verdict.differences) ??
              (unit.data.legends
                ? 'Warhammer Legends, not offered by the picker'
                : unit.data.crucible
                  ? 'Crucible, not offered by the picker'
                  : 'agrees on every check, not promoted to a VS pick yet'))
      return { name: unitName(unit), done: built.has(unit.id), reason }
    })
}

/** The compared datasheets, or only those whose IDs `only` holds, that agree on one of the parity tool's checks. */
function agreeing(release: Release, check: string, only?: ReadonlySet<string>): Item[] | null {
  if (!release.choice) return null
  return release.choice.units.flatMap((verdict) => {
    if (only && !only.has(verdict.unit)) return []
    const unit = release.definitions.get('unit', verdict.unit)
    const details = verdict.differences[check]
    return [{ name: unit ? unitName(unit) : verdict.unit, done: !details, reason: details && reasonOf({ [check]: details }) }]
  })
}

/** Detachments a list reads from VS Data, done once each of their rules has effect blocks VS Data types. */
function detachments(release: Release): Item[] {
  const read = new Set(idsIn(detachmentIds, release.base ? null : release.id).values())
  return release.definitions.all('detachment').map((detachment) => {
    const rules = (detachment.data as { rules?: string[] }).rules ?? []
    const missing = rules.filter((rule) => !hasEffects(release, rule))
    const reason = !read.has(detachment.id)
      ? 'no catalogue Detachment reads it yet'
      : missing.length
        ? `no VS Data effect blocks for ${missing.join(', ')}`
        : undefined
    return { name: detachment.name, done: !reason, reason }
  })
}

/**
 * Detachments whose rules reach players through VS Data: each rule carries effect blocks, and every kind of them is read by
 * the rule's own ID through the Detachment's `rules`, not by its card's text with the catalogue's reading to fall back on.
 * A block VS Data leaves `{ unresolved }` states nothing for that reader, so its Detachment is not reached yet.
 */
function detachmentsReached(release: Release): Item[] {
  const read = new Set(idsIn(detachmentIds, release.base ? null : release.id).values())
  return release.definitions.all('detachment').map((detachment) => {
    const rules = (detachment.data as { rules?: string[] }).rules ?? []
    const empty = rules.filter((rule) => !effectKinds(release, rule).length)
    const unread = [...new Set(rules.flatMap((rule) => detachmentKinds(release, rule)))].filter(
      (kind) => !DETACHMENT_KINDS_READ_BY_ID.has(kind),
    )
    const unresolved = [...new Set(rules.flatMap((rule) => unresolvedKinds(release, rule)))]
    const reason = !read.has(detachment.id)
      ? 'no catalogue Detachment reads it yet'
      : !rules.length
        ? 'VS Data names no rules for it'
        : empty.length
          ? `no VS Data effect blocks for ${empty.join(', ')}`
          : unread.length
            ? `its ${unread.toSorted().join(', ')} still read from card text`
            : unresolved.length
              ? `VS Data leaves its ${unresolved.toSorted().join(', ')} unresolved`
              : undefined
    return { name: detachment.name, done: !reason, reason }
  })
}

/** Enhancements the builder offers by VS Data ID, done once VS Data prices them and states who may take them. */
function enhancements(release: Release): Item[] {
  const offered = new Set(idsIn(enhancementIds, release.base ? null : release.id).values())
  return release.definitions.all('enhancement').map((enhancement) => {
    const data = enhancement.data as { points?: unknown; eligibility?: unknown }
    const reason = !offered.has(enhancement.id)
      ? 'no catalogue Enhancement offers it yet'
      : typeof data.points !== 'number'
        ? 'VS Data has no price for it'
        : !data.eligibility
          ? 'VS Data does not say who may take it'
          : undefined
    return { name: enhancement.name, done: !reason, reason }
  })
}

/** Stratagems the app plays from VS Data's effect blocks. */
const stratagems = (release: Release): Item[] =>
  release.stratagems.map((stratagem) => {
    const done = hasEffects(release, stratagem.id)
    return {
      name: `${stratagem.name} (${stratagem.detachment ?? 'core'})`,
      done,
      reason: done ? undefined : 'VS Data publishes no effect blocks for it',
    }
  })

const pairs = (release: Release): Row | null => {
  if (!release.attachments) return null
  const counts = Object.values(release.attachments.pairCounts)
  return {
    kind: '',
    done: counts.reduce((total, count) => total + count.same, 0),
    total: counts.reduce((total, count) => total + count.same + count.lost + count.added + count.conditional, 0),
  }
}
// A pair's host after its role, as the parity lists it ("leads Intercessor Squad").
const hostOf = (pair: string) => pair.slice(pair.indexOf(' ') + 1)
const settledPairs = (release: Release): Row | null => {
  const measured = pairs(release)
  if (!measured || !release.attachments) return null
  const open = Object.entries(release.attachments.attachments).reduce((total, [key, found]) => {
    const joiner = key.slice(key.indexOf(' / ') + ' / '.length)
    const unsettledAdded = new Set([...found.readerMissed, ...found.unhosted]).size
    const unruledLost = found.lost.filter((pair) => !ruled.has(`${joiner}\u0000${hostOf(pair)}`)).length
    return total + unsettledAdded + unruledLost
  }, 0)
  return { kind: '', done: measured.total - open, total: measured.total }
}
const transports = (release: Release): Row | null =>
  release.attachments
    ? { kind: '', done: release.attachments.transportCounts.fromVsData, total: release.attachments.transportCounts.transports }
    : null

const corpus = values.corpus ? corpusSchema.parse(readJson(values.corpus)) : null
const measures: { kind: string; of: (release: Release) => Row | null }[] = [
  { kind: 'Datasheets built as VS picks', of: (release) => rowOf('', datasheets(release)) },
  { kind: 'Matched-play datasheets built as VS picks', of: (release) => rowOf('', datasheets(release, inMatchedPlay)) },
  { kind: 'Datasheets whose sheet matches', of: (release) => nullableRow(agreeing(release, 'datasheet')) },
  {
    kind: 'Matched-play datasheets whose sheet matches',
    of: (release) => nullableRow(agreeing(release, 'datasheet', matchedPlayIds(release))),
  },
  { kind: 'Datasheets the simulator fights alike', of: (release) => nullableRow(agreeing(release, 'simulator')) },
  {
    kind: 'Matched-play datasheets the simulator fights alike',
    of: (release) => nullableRow(agreeing(release, 'simulator', matchedPlayIds(release))),
  },
  { kind: 'Detachments whose rules VS Data types', of: (release) => rowOf('', detachments(release)) },
  { kind: 'Detachments whose rules reach players through VS Data', of: (release) => rowOf('', detachmentsReached(release)) },
  { kind: 'Enhancements priced and checked by VS Data', of: (release) => rowOf('', enhancements(release)) },
  { kind: 'Stratagems with VS Data effects', of: (release) => rowOf('', stratagems(release)) },
  { kind: 'Attachment pairs settled', of: settledPairs },
  { kind: 'Attachment pairs that agree with the legacy catalogue', of: pairs },
  { kind: 'Transports read from VS Data', of: transports },
  ...(corpus
    ? [
        {
          kind: 'Tournament lists imported cleanly (local run)',
          of: (release: Release) =>
            release === current
              ? {
                  kind: '',
                  done: corpus.filter((list) => list.units > 0 && !list.unknown.length && !list.unplaced.length).length,
                  total: corpus.length,
                }
              : null,
        },
      ]
    : []),
]
function nullableRow(items: Item[] | null) {
  return items && rowOf('', items)
}

const commit = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
})()
const today = new Date().toISOString().slice(0, 10)
const footer = `Updated by \`scripts/progress.ts\` at ${commit} on ${today}. Edits by hand are overwritten on the next run.`

// Issue 1: what list building takes from VS Data.
const table = renderTable(
  releases.map((release) => (release === current ? `${release.name} (current)` : release.name)),
  measures.map((measure) => ({ kind: measure.kind, cells: releases.map((release) => measure.of(release)) })),
)
const vsHeadline = Object.fromEntries(
  measures.flatMap((measure) => {
    const row = measure.of(current)
    return row ? [[measure.kind, Number(((100 * row.done) / Math.max(row.total, 1)).toFixed(1))]] : []
  }),
)
const factions = new Map<string, Section>()
const sectionOf = (faction: string) => {
  const found = factions.get(faction) ?? {
    title: factionName(current, faction),
    groups: [
      { label: 'Datasheets', items: [] },
      { label: 'Detachments', items: [] },
      { label: 'Stratagems', items: [] },
    ],
  }
  factions.set(faction, found)
  return found
}
const units = takenUnits(current)
datasheets(current).forEach((item, at) => sectionOf(units[at]!.data.faction).groups[0]!.items.push(item))
const allDetachments = current.definitions.all('detachment')
detachments(current).forEach((item, at) => sectionOf(allDetachments[at]!.data.faction).groups[1]!.items.push(item))
const detachmentFaction = new Map(allDetachments.map((detachment) => [detachment.name, detachment.data.faction]))
stratagems(current).forEach((item, at) => {
  const faction = detachmentFaction.get(current.stratagems[at]!.detachment ?? '')
  if (faction) sectionOf(faction).groups[2]!.items.push(item)
})
const differingPairs: Section = {
  title: 'Leaders, supports and transports that differ',
  groups: [
    {
      label: 'Attachments',
      items: Object.entries(current.attachments?.attachments ?? {}).map(([name, found]) => ({
        name,
        done: false,
        reason: [
          found.lost.length ? `lost ${found.lost.join(', ')}` : '',
          found.added.length ? `added ${found.added.join(', ')}` : '',
          found.conditional.length ? `now conditional ${found.conditional.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join('; '),
      })),
    },
    {
      label: 'Transports',
      items: (current.attachments?.printedTransports ?? []).map((name) => ({ name, done: false, reason: 'read from the printed text' })),
    },
  ],
}
const vsBody = fitSections(
  [
    `How much of list building reads VS Data alone, toward #2007. Each row is measured from the parity tools on each rules version that keeps a VS Data release; the checklists below are ${current.name}.`,
    headlineMarker(vsHeadline),
    table,
    'Matched-play datasheets: those a matched-play list may take, leaving out the Warhammer Legends and Crucible datasheets VS Data flags. The datasheet rows above them count both, each unit once whether the picker offers it by a catalogue datasheet or by a unit only VS Data defines.',
    'Attachment pairs settled: a pair the catalogue alone and VS Data agree on, one only VS Data admits by its own reading, one VS Data admits only in some armies (the builder checks every condition it keeps), or one VS Data drops that is a ruled correction (`scripts/attachmentRulings.json`). What is left is work: hosts the catalogue reader misses, hosts with no VS Data unit, and drops not yet ruled. Attachment pairs that agree with the legacy catalogue: a pair the catalogue alone and VS Data agree on.',
    corpus ? '' : 'The tournament-list row is measured only on a local run, as the list corpus is not public.',
    footer,
    '## By faction',
  ]
    .filter(Boolean)
    .join('\n\n'),
  [...[...factions.values()].toSorted((one, other) => one.title.localeCompare(other.title)), differingPairs],
)

// Issue 2: the code that still reads BSData, Game Datacards or the MFM fork.
const SOURCES = { bsdata: 'BSData', gdc: 'Game Datacards', mfm: 'MFM fork' } as const
type Source = keyof typeof SOURCES
const PIPELINE = [
  'src/server/sync.ts',
  'src/server/catalogueSources.ts',
  'scripts/lib/catalogueMaterialize.ts',
  'scripts/lib/cataloguePatches.ts',
  'scripts/lib/catalogueUpstream.ts',
]
const CANONICAL = ['src/server/canonicalCatalogue.ts', 'src/server/canonicalCatalogueSources.ts', 'src/core/sourceText.ts']
/**
 * The modules that read each source's files or hold its IDs; a code path is one of them or a file importing one directly.
 * The permanent bridges for the IDs stored lists, links and battles hold do not count: `catalogue/legacy-ids` (BSData →
 * VS), the frozen retired-ID map and roster migrations (`src/core/retiredCatalogueIds.ts`, which no new entry reaches) and
 * the rules-version folds (`src/core/editionMigrations.ts`).
 */
const ROOTS: Record<Source, string[]> = {
  bsdata: [
    'src/core/catalogue.ts',
    'src/core/evaluate.ts',
    'src/core/expand.ts',
    'src/shared/catalogueIndex.ts',
    'src/shared/catalogue.ts',
    'src/server/bsdataRecords.ts',
    'src/server/definitionTexts.ts',
    ...CANONICAL,
    ...PIPELINE,
  ],
  gdc: [
    'src/shared/datacards.ts',
    'src/shared/datasheetJoin.ts',
    'src/server/datacards.ts',
    'src/server/datacardFactions.ts',
    ...CANONICAL,
    ...PIPELINE,
  ],
  mfm: ['src/shared/mfm.ts', 'src/server/mfm.ts', 'src/shared/unitPoints.ts', ...PIPELINE],
}
/**
 * What #2007 names that is VS Data's side and stays, so the cross-check leaves it out: the pins and checks VS Data's own
 * releases use, and the private bucket's store client, which goes or stays with the stored snapshots, not with a reader.
 */
const VS_DATA_SIDE = new Set([
  'scripts/updateVsDataPins.ts',
  'scripts/vsDataParity.ts',
  'scripts/freezeLegacyIds.ts',
  'src/server/vsDataRelease.ts',
  'src/shared/vsDataAbilities.ts',
  'src/server/catalogueStore.ts',
  'src/server/r2Client.ts',
])

const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean)
const code = tracked.filter(
  (file) => /^(src|scripts|mobile\/src|e2e)\//.test(file) && /\.(ts|tsx|mts)$/.test(file) && !/\.(test|fixtures)\.|\.d\.ts$/.test(file),
)
const resolveImport = (importer: string, specifier: string) => {
  if (!specifier.startsWith('.')) return null
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier))
  return (
    [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
      (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
    ) ?? null
  )
}
const importsOf = (file: string) =>
  [...fs.readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].flatMap(
    (match) => resolveImport(file, match[1]!) ?? [],
  )
const reads = new Map<string, Source[]>()
for (const file of code) {
  const imported = new Set(importsOf(file))
  const found = (Object.keys(ROOTS) as Source[]).filter((source) => ROOTS[source].some((root) => root === file || imported.has(root)))
  if (found.length) reads.set(file, found)
}
const areaOf = (file: string) => (file.startsWith('src/') ? file.split('/').slice(0, 2).join('/') : file.split('/')[0]!)

const sourcesPins = readJson('catalogue/sources.json') as Record<string, unknown>
const PIN_NAMES: Record<Source, string> = { bsdata: 'definitions', gdc: 'datacards', mfm: 'points' }
const pinned = (Object.keys(PIN_NAMES) as Source[]).filter((source) => PIN_NAMES[source] in sourcesPins)
const editionPins = composition.editions.filter((entry) =>
  Object.keys((entry as { sources?: Record<string, unknown> }).sources ?? {}).some((name) => Object.values(PIN_NAMES).includes(name)),
).length
const PATCH_FOLDERS: Record<Source, string> = { bsdata: 'definitions', gdc: 'datacards', mfm: 'points' }
const patches = Object.fromEntries(
  (Object.keys(PATCH_FOLDERS) as Source[]).map((source) => {
    const folder = path.join('catalogue', 'patches', PATCH_FOLDERS[source])
    return [source, fs.existsSync(folder) ? fs.readdirSync(folder).length : 0]
  }),
) as Record<Source, number>
const runsCaught = (text: string) => [...text.matchAll(/scripts\/[\w/.-]+\.ts/g)].some((match) => reads.has(match[0]))
const workflows = fs
  .readdirSync('.github/workflows')
  .filter((file) => /\.ya?ml$/.test(file) && runsCaught(fs.readFileSync(path.join('.github/workflows', file), 'utf8')))
const recipes = fs
  .readFileSync('justfile', 'utf8')
  .split(/\n(?=[a-z][\w-]*[^\n]*:)/)
  .filter(runsCaught)
  .map((recipe) => recipe.split(/[\s:]/)[0]!)

/**
 * The files #2007's open last-step items name that this rule does not catch, by the slice naming them, so a gap in the rule
 * shows rather than hides.
 */
function uncaughtIn2007(): Map<string, string[]> | null {
  let body: string
  try {
    body = execFileSync('gh', ['issue', 'view', '2007', '--json', 'body', '--jq', '.body'], { encoding: 'utf8' })
  } catch {
    return null
  }
  const listed = new Set<string>()
  const bySlice = new Map<string, string[]>()
  // #2007's own slices of its last step; the others there belong to #2008 to #2010.
  for (const slice of body.slice(body.indexOf('## Last step')).split(/\n(?=### )/)) {
    const heading = /^### (.*\(#2007\))/.exec(slice)?.[1]
    if (!heading) continue
    const named = slice
      .split('\n')
      .filter((line) => line.trimStart().startsWith('- [ ]'))
      .flatMap((line) => [...line.matchAll(/`([\w./-]+\.tsx?)`/g)].map((match) => match[1]!))
      .flatMap((name) => (tracked.includes(name) ? [name] : tracked.filter((file) => file.endsWith(`/${name}`))))
    const files = [...new Set(named)]
      .filter((file) => !/\.(test|fixtures)\./.test(file) && !reads.has(file) && !VS_DATA_SIDE.has(file) && !listed.has(file))
      .toSorted()
    files.forEach((file) => listed.add(file))
    if (files.length) bySlice.set(heading, files)
  }
  return bySlice
}
const uncaught = uncaughtIn2007()
const uncaughtCount = uncaught && [...uncaught.values()].reduce((total, files) => total + files.length, 0)

const bySource = (source: Source) => [...reads.values()].filter((found) => found.includes(source)).length
const removalHeadline = {
  total: reads.size,
  ...Object.fromEntries((Object.keys(SOURCES) as Source[]).map((source) => [source, bySource(source)])),
}
const areas = new Map<string, string[]>()
for (const file of [...reads.keys()].toSorted()) areas.set(areaOf(file), [...(areas.get(areaOf(file)) ?? []), file])
const removalSections: Section[] = [...areas].map(([area, files]) => ({
  title: area,
  groups: [
    {
      label: 'Files',
      items: files.map((file) => ({
        name: `\`${file}\``,
        done: false,
        reason: reads
          .get(file)!
          .map((source) => SOURCES[source])
          .join(', '),
      })),
    },
  ],
}))
const removalBody = fitSections(
  [
    `**${reads.size} code paths left** that read BSData, Game Datacards or the MFM fork: ${(Object.keys(SOURCES) as Source[]).map((source) => `${SOURCES[source]} ${bySource(source)}`).join(', ')}. A code path is a source file that is one of the readers below or imports one directly; files that only reach them through another file are not counted. A file reading several sources counts once in the total. Toward #2007.`,
    headlineMarker(removalHeadline),
    '### Named in #2007, not caught by the rule',
    uncaught === null
      ? 'Not checked on this run: #2007 could not be read.'
      : uncaughtCount
        ? [
            `Open items in #2007's last step name ${uncaughtCount} files that import no reader directly: they read data shaped by one, read rules text through its tokens, or run the pipeline without importing it.`,
            ...[...uncaught].map(([slice, files]) => `**${slice}**\n${files.map((file) => `- [ ] \`${file}\``).join('\n')}`),
          ].join('\n\n')
        : 'Every file the open items name is caught.',
    '### Outside the code',
    [
      `- Source pins in \`catalogue/sources.json\`: ${pinned.map((source) => SOURCES[source]).join(', ') || 'none'}; rules versions pinning one in \`catalogue/composition.json\`: ${editionPins}.`,
      `- Patches in \`catalogue/patches/\`: ${(Object.keys(SOURCES) as Source[]).map((source) => `${SOURCES[source]} ${patches[source]}`).join(', ')}.`,
      `- Workflows running a counted script: ${workflows.map((file) => `\`${file}\``).join(', ') || 'none'}.`,
      `- \`just\` recipes running one: ${recipes.map((recipe) => `\`${recipe}\``).join(', ') || 'none'}.`,
    ].join('\n'),
    '### The readers',
    (Object.keys(SOURCES) as Source[])
      .map((source) => `- ${SOURCES[source]}: ${ROOTS[source].map((root) => `\`${root}\``).join(', ')}`)
      .join('\n'),
    footer,
    '### By area',
  ].join('\n\n'),
  removalSections,
)

const out = path.join(from, 'issues')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'vs-data.md'), `${vsBody}\n`)
fs.writeFileSync(path.join(out, 'removal.md'), `${removalBody}\n`)
console.log(
  `${current.name}: ${measures
    .map((measure) => {
      const row = measure.of(current)
      return row ? `${measure.kind} ${row.done}/${row.total} (${percent(row)})` : `${measure.kind} not measured`
    })
    .join('; ')}`,
)
console.log(`code paths: ${JSON.stringify(removalHeadline)}; not caught: ${uncaughtCount ?? 'unchecked'}`)
console.log(`bodies: ${vsBody.length} and ${removalBody.length} characters, in ${path.relative(process.cwd(), out)}`)

if (values.publish) {
  publish(VS_ISSUE, vsBody, vsHeadline, (headline) =>
    Object.entries(headline)
      .map(([kind, share]) => `${kind} ${share}%`)
      .join(', '),
  )
  publish(
    REMOVAL_ISSUE,
    removalBody,
    removalHeadline,
    (headline) =>
      `${headline.total} code paths left (${(Object.keys(SOURCES) as Source[]).map((source) => `${SOURCES[source]} ${headline[source]}`).join(', ')})`,
  )
}

/** Writes an issue's body, and comments the headline when it moved since the last run, for a trend. */
function publish(title: string, body: string, headline: Record<string, number>, summary: (headline: Record<string, number>) => string) {
  const found = (
    JSON.parse(
      execFileSync('gh', ['issue', 'list', '--state', 'open', '--search', `"${title}" in:title`, '--json', 'number,title,body'], {
        encoding: 'utf8',
      }),
    ) as { number: number; title: string; body: string }[]
  ).find((issue) => issue.title === title)
  if (!found) {
    console.log(`no open issue titled "${title}"; nothing published`)
    return
  }
  const before = headlineIn(found.body)
  const file = path.join(out, `${found.number}.md`)
  fs.writeFileSync(file, body)
  execFileSync('gh', ['issue', 'edit', String(found.number), '--body-file', file], { stdio: 'inherit' })
  if (!before || JSON.stringify(before) === JSON.stringify(headline)) return
  // A measure added or renamed since the last comment would read as a jump, so the comment says so.
  const added = Object.keys(headline).filter((kind) => !(kind in before))
  const dropped = Object.keys(before).filter((kind) => !(kind in headline))
  const changes = [
    added.length ? ` New measure: ${added.join(', ')}.` : '',
    dropped.length ? ` No longer measured under that name: ${dropped.join(', ')}.` : '',
  ].join('')
  execFileSync('gh', ['issue', 'comment', String(found.number), '--body', `${today}: ${summary(headline)}.${changes}`], {
    stdio: 'inherit',
  })
}
