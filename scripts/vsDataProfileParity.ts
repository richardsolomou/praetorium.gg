/**
 * Report-only: every datasheet's stat lines and attachment pairs as the catalogue reads them against VS Data's, per
 * rules version. For each datasheet the frozen units map joins to a VS Data unit, each unit and weapon profile is matched
 * to its VS Data stat line (`vsStatLinesOf`) or kept on the catalogue's, and each characteristic VS Data prints otherwise
 * is listed; and the units it may lead or support are compared with its VS Data `attachment` record, leaving out Warhammer
 * Legends and Crucible datasheets and targets. Writes `data-dev/vs-data-profile-parity.json` with datasheet and profile
 * names, and prints counts. Its `fallbacks` list every book's datasheet, profile, base size and transport that still
 * reads the catalogue's in place of VS Data's, each with the reason, so the gaps upstream closes can be checked off.
 *
 *   pnpm exec tsx scripts/vsDataProfileParity.ts [catalogue directory] [--version <id>]... [--list]
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { datasheetCharacteristicKind, datasheetProfileKind } from '../src/core/datasheetStructure'
import { editionDirectory, readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { frozenNameIn, vsProfilesIn } from '../src/server/vsDataPoints'
import { datasheetIn } from '../src/shared/catalogue'
import { datasheetsOf } from '../src/shared/catalogueIndex'
import { comparableValue as comparable, vsStatLinesOf } from '../src/shared/vsDataProfiles'
import rawUnits from '../catalogue/legacy-ids/units.json' with { type: 'json' }
import { referenceAttachmentOf } from '../src/core/attach'
import { legacyIdsSchema } from '../src/core/legacyIds'
import { matchedPlayName, nonMatchedPlayKind } from '../src/core/name'
import { vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { idsIn, inBook } from '../src/shared/vsDataPoints'
import { HELD_UNITS, readsVsUnit } from '../src/shared/vsDataProfiles'
import { baseSizeOf } from '../src/shared/vsDataBaseSizes'
import { vsTransport } from '../src/core/transport'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { version: { type: 'string', multiple: true }, list: { type: 'boolean', default: false } },
})
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const composition = readCatalogueComposition(directory)
if (!composition) throw new Error(`${directory} has no rules versions`)

type Difference = { datasheet: string; profile: string; characteristic: string; catalogue: string; vsData: string }
const report: Record<string, unknown> = {}
for (const entry of composition.editions) {
  if (values.version && !values.version.includes(entry.edition.id)) continue
  const target = editionDirectory(directory, entry)
  const read = loadCatalogue(target, entry.edition, { snapshotDirectory: directory })
  // Every rules version's lines, including those datasheets do not read yet.
  const vsProfiles = read && vsProfilesIn(target, frozenNameIn(entry.edition.id), read.keywords ?? [], entry.edition.id, () => true)
  const loaded = read && vsProfiles ? { ...read, vsProfiles } : null
  if (!loaded) {
    console.log(`${entry.edition.id}: no VS Data stat lines`)
    continue
  }
  const catalogueOnly = { ...loaded, vsProfiles: undefined }
  const counts = { datasheets: 0, joined: 0, unitProfiles: 0, unitMatched: 0, weaponProfiles: 0, weaponMatched: 0, same: 0, different: 0 }
  const unjoined = new Set<string>()
  const unmatched: { datasheet: string; profile: string; type: string }[] = []
  const differences: Difference[] = []
  const byCharacteristic: Record<string, number> = {}
  const seen = new Set<string>()
  /** What still reads the catalogue's, by book: a datasheet, one of its profiles, its base size or its transport capacity. */
  const fallbacks: { book: string; datasheet: string; vsUnit: string | null; profile?: string; type?: string; reason: string }[] = []
  // Only a rules version whose datasheets read VS Data's lines at runtime has a fallback list: on any other, such as a
  // retired one, every datasheet reads the catalogue's, whatever the forced index above joins.
  const listsFallbacks = Boolean(read?.vsProfiles)
  // Attachment pairs: who each datasheet may join, as the catalogue reads it and as VS Data's attachment records say.
  const construction = vsDataDefinitions(
    vsDataConstructionSchema.parse(
      JSON.parse(
        fs.readFileSync(
          path.join(directory, 'summaries', `${entry.base ? (entry.summaries ?? entry.edition.id) : entry.edition.id}.construction.json`),
          'utf8',
        ),
      ),
    ),
  )
  const vsUnitOf = idsIn(legacyIdsSchema.parse(rawUnits).ids, entry.base ? null : entry.edition.id)
  const attachmentsOf = new Map(construction.all('attachment').map((record) => [record.data.unit, record.data]))
  const pair = (role: string, name: string) => `${role}:${matchedPlayName(name).trim().toLowerCase()}`
  const attachments = { datasheets: 0, same: 0, different: 0, catalogueOnly: 0, vsDataOnly: 0, legendsTargets: 0 }
  const attachmentDifferences: { datasheet: string; catalogueOnly: string[]; vsDataOnly: string[] }[] = []
  for (const catalogue of loaded.index.catalogues.values())
    for (const entryId of datasheetsOf(loaded.index, catalogue.id)) {
      // Counts and attachments are per datasheet; fallbacks per book, as a book can join a datasheet to its own unit.
      const first = !seen.has(entryId)
      seen.add(entryId)
      const sheet = datasheetIn(catalogueOnly, catalogue.id, entryId)
      if (!sheet) continue
      if (first) counts.datasheets++
      const vsUnit = inBook(vsUnitOf, catalogue.id, entryId)
      const fallback = (reason: string, profile?: { name: string; type: string }) =>
        listsFallbacks &&
        fallbacks.push({
          book: catalogue.name,
          datasheet: sheet.name,
          vsUnit: vsUnit ?? null,
          ...(profile ? { profile: profile.name, type: profile.type } : {}),
          reason,
        })
      const unitRecord = vsUnit ? construction.get('unit', vsUnit) : undefined
      // As the datasheet reads it: a Legends datasheet takes only its own Legends unit's base.
      if (!unitRecord) fallback('no base size: no VS Data unit')
      else if (!readsVsUnit(sheet.name, unitRecord)) fallback('no base size: a Legends datasheet reads no current unit')
      else if (baseSizeOf(loaded, entryId) === null) fallback('no base size: VS Data gives its unit none')
      if (unitRecord?.data.keywords?.includes('TRANSPORT')) {
        const capacity = construction.get('transport-profile', vsUnit!)?.data.capacity
        const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
          wargear ? construction.get('wargear', wargear)?.name : construction.get('model', model!)?.name
        if (!capacity) fallback('transport capacity: VS Data has no transport profile, the printed rule stands')
        else if (!vsTransport(capacity, named))
          fallback('transport capacity: VS Data records a gap or more than two loads, the printed rule stands')
      }
      if (first && vsUnit && !construction.unavailable.has(vsUnit) && !nonMatchedPlayKind(sheet.name)) {
        const claimed = referenceAttachmentOf(loaded.index.definitions.get(entryId)!, loaded.index)
        const record = attachmentsOf.get(vsUnit)
        const named = (id: string) => construction.get('unit', id)?.name ?? id
        const legends = (claimed?.targets ?? []).filter((name) => nonMatchedPlayKind(name))
        attachments.legendsTargets += legends.length
        const today = new Set([
          ...(claimed?.targets ?? [])
            .filter((name) => !nonMatchedPlayKind(name))
            .map((name) => pair(claimed!.kind === 'leader' ? 'leads' : 'supports', name)),
        ])
        const vs = new Set([
          ...(record?.leads ?? []).map((id) => pair('leads', named(id))),
          ...(record?.supports ?? []).map((id) => pair('supports', named(id))),
          ...(record?.conditional ?? []).flatMap((when) =>
            [...(when.units ?? []).map(named), ...(when.keywords ?? [])].map((name) => pair(when.role, name)),
          ),
        ])
        if (today.size || vs.size) {
          attachments.datasheets++
          const onlyToday = [...today].filter((key) => !vs.has(key))
          const vsDataOnly = [...vs].filter((key) => !today.has(key))
          attachments.catalogueOnly += onlyToday.length
          attachments.vsDataOnly += vsDataOnly.length
          if (onlyToday.length || vsDataOnly.length) {
            attachments.different++
            attachmentDifferences.push({ datasheet: sheet.name, catalogueOnly: onlyToday, vsDataOnly })
          } else attachments.same++
        }
      }
      // The catalogue's profiles as printed, which is what the datasheet weighs its VS Data lines against.
      const lines = vsStatLinesOf(
        loaded.vsProfiles,
        catalogue.id,
        entryId,
        sheet.name,
        sheet.profiles.map((profile) => ({
          name: profile.name,
          type: profile.type,
          values: Object.fromEntries(profile.values.map((value) => [datasheetCharacteristicKind(value.name), value.value])),
        })),
      )
      // A datasheet whose lines stand only where they agree with it reads as unjoined where they do not.
      const disagreeing = inBook(loaded.vsProfiles.agreeing, catalogue.id, entryId) && lines.every((line) => !line)
      if (!inBook(loaded.vsProfiles.units, catalogue.id, entryId) || disagreeing) {
        if (first) unjoined.add(sheet.name)
        fallback(
          !vsUnit
            ? 'datasheet: no VS Data unit'
            : construction.unavailable.has(vsUnit)
              ? 'datasheet: VS Data marks its unit unavailable'
              : HELD_UNITS.has(vsUnit)
                ? 'datasheet: VS Data collapses its per-god weapons to one allegiance'
                : unitRecord && !readsVsUnit(sheet.name, unitRecord)
                  ? 'datasheet: a Legends datasheet reads no current unit'
                  : 'datasheet: VS Data prints no lines for its unit',
        )
        continue
      }
      if (first) counts.joined++
      const unwired = construction.weaponProfilesOf(vsUnit ?? '').some((record) => !record.data.wargear)
      const unplaced = construction.unitProfilesOf(vsUnit ?? '').some((record) => record.data.gaps?.some((gap) => gap.field === 'models'))
      for (const [at, profile] of sheet.profiles.entries()) {
        const kind = datasheetProfileKind(profile.type)
        if (kind !== 'unit' && kind !== 'ranged-weapon' && kind !== 'melee-weapon') continue
        const weapon = kind !== 'unit'
        if (first) counts[weapon ? 'weaponProfiles' : 'unitProfiles']++
        const line = lines[at]
        if (!line) {
          if (first) unmatched.push({ datasheet: sheet.name, profile: profile.name, type: profile.type })
          fallback(
            weapon
              ? `weapon: no single VS Data line in its phase by its name${unwired ? '; its unit has weapon profiles VS Data ties to no wargear' : ''}`
              : `unit: no single VS Data line for its models${unplaced ? '; its unit has a line VS Data names no models for' : ''}`,
            profile,
          )
          continue
        }
        // A characteristic the matched line leaves out still reads the catalogue's, as a skill of 7 or keywords holding rules
        // words. Base sizes and invulnerable saves have their own VS Data reads, the base listed above.
        for (const value of profile.values) {
          const characteristic = datasheetCharacteristicKind(value.name)
          if (characteristic === 'base-size' || characteristic === 'invulnerable-save') continue
          if (value.value && line[characteristic] === undefined)
            fallback(`${weapon ? 'weapon' : 'unit'}: its VS Data line leaves out ${characteristic}`, profile)
        }
        if (!first) continue
        counts[weapon ? 'weaponMatched' : 'unitMatched']++
        let same = true
        for (const value of profile.values) {
          const characteristic = datasheetCharacteristicKind(value.name)
          const vsData = line[characteristic]
          if (vsData === undefined || comparable(vsData) === comparable(value.value)) continue
          same = false
          byCharacteristic[characteristic] = (byCharacteristic[characteristic] ?? 0) + 1
          differences.push({ datasheet: sheet.name, profile: profile.name, characteristic, catalogue: value.value, vsData })
        }
        // A characteristic VS Data prints that the catalogue's profile has none of.
        for (const [characteristic, vsData] of Object.entries(line))
          if (
            vsData &&
            !profile.values.some((value) => datasheetCharacteristicKind(value.name) === characteristic) &&
            (characteristic === 'keywords' || (weapon ? characteristic !== 'ballistic-skill' && characteristic !== 'weapon-skill' : true))
          ) {
            same = false
            byCharacteristic[characteristic] = (byCharacteristic[characteristic] ?? 0) + 1
            differences.push({ datasheet: sheet.name, profile: profile.name, characteristic, catalogue: '', vsData })
          }
        counts[same ? 'same' : 'different']++
      }
    }
  report[entry.edition.id] = {
    counts,
    byCharacteristic,
    unjoined: [...unjoined].toSorted(),
    unmatched,
    fallbacks: listsFallbacks ? fallbacks : null,
    differences,
    attachments,
    attachmentDifferences,
  }
  console.log(`${entry.edition.id}:`, JSON.stringify(counts), JSON.stringify(byCharacteristic), JSON.stringify(attachments))
  const reasons: Record<string, number> = {}
  for (const row of fallbacks) {
    const kind = row.reason.slice(0, row.reason.indexOf(':'))
    reasons[kind] = (reasons[kind] ?? 0) + 1
  }
  console.log(
    `${entry.edition.id} fallbacks:`,
    listsFallbacks ? JSON.stringify(reasons) : 'none listed: its datasheets read no VS Data lines',
  )
  if (values.list) for (const difference of differences) console.log('  ', Object.values(difference).join(' | '))
}

fs.mkdirSync('data-dev', { recursive: true })
fs.writeFileSync('data-dev/vs-data-profile-parity.json', `${JSON.stringify(report, null, 2)}\n`)
