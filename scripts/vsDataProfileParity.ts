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
import { parseArgs } from 'node:util'
import { editionDirectory, readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { frozenNameIn, vsProfilesIn } from '../src/server/vsDataPoints'
import { vsDataJoinsOf, vsDataProfileParity } from './lib/vsDataProfileParity'
import { archivedSnapshot } from './lib/archivedSnapshot'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { version: { type: 'string', multiple: true }, list: { type: 'boolean', default: false } },
})
const directory = archivedSnapshot(positionals[0] ?? 'catalogue-data')
const composition = readCatalogueComposition(directory)
if (!composition) throw new Error(`${directory} has no rules versions`)

const report: Record<string, unknown> = {}
for (const entry of composition.editions) {
  if (values.version && !values.version.includes(entry.edition.id)) continue
  const target = editionDirectory(directory, entry)
  const read = loadCatalogue(target, entry.edition, { snapshotDirectory: directory })
  // Every rules version's lines, including those datasheets do not read yet.
  const vsProfiles = read && vsProfilesIn(target, frozenNameIn(entry.edition.id), read.keywords ?? [], entry.edition.id, () => true)
  if (!read || !vsProfiles) {
    console.log(`${entry.edition.id}: no VS Data stat lines`)
    continue
  }
  const parity = vsDataProfileParity({ loaded: { ...read, vsProfiles }, runtime: read, ...vsDataJoinsOf(directory, entry) })
  report[entry.edition.id] = parity
  const { counts, byCharacteristic, attachments, fallbacks, differences } = parity
  console.log(`${entry.edition.id}:`, JSON.stringify(counts), JSON.stringify(byCharacteristic), JSON.stringify(attachments))
  const reasons: Record<string, number> = {}
  for (const row of fallbacks ?? []) {
    const kind = row.reason.slice(0, row.reason.indexOf(':'))
    reasons[kind] = (reasons[kind] ?? 0) + 1
  }
  console.log(`${entry.edition.id} fallbacks:`, fallbacks ? JSON.stringify(reasons) : 'none listed: its datasheets read no VS Data lines')
  if (values.list) for (const difference of differences) console.log('  ', Object.values(difference).join(' | '))
}

fs.mkdirSync('data-dev', { recursive: true })
fs.writeFileSync('data-dev/vs-data-profile-parity.json', `${JSON.stringify(report, null, 2)}\n`)
