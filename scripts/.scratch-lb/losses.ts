// Matched-play datasheets the catalogue gives a book whose VS Data unit is neither the book's faction nor its parent, and
// that VS Data offers no ally entry for. Output: TSV of book, stored ID, catalogue name, VS unit, VS unit faction.
import fs from 'node:fs'
import { loadSnapshot } from '../lib/catalogueSnapshotLoad'
import { nameOf } from '../../src/core/catalogue'
import { vsDataBook, vsRosterDefinitions } from '../../src/shared/vsDataLegality'
import { vsDataOffer } from '../../src/shared/vsDataOffers'
import { inBook } from '../../src/shared/vsDataPoints'
const { catalogue: loaded } = loadSnapshot('catalogue-data')
const data = loaded!.vsRoster!
const defs = vsRosterDefinitions(data)
const rows: string[] = ['book\tstored ID\tcatalogue name\tVS unit\tVS unit faction\trefused by VS Data']
for (const f of loaded!.factions) {
  const book = vsDataBook(data, f.id)
  const faction = data.books[f.id]
  const own = new Set([faction, faction ? defs.get('faction', faction)?.data.parent : undefined].filter(Boolean))
  const offer = vsDataOffer(loaded!, f.id)
  for (const id of loaded!.index.datasheets.get(f.id) ?? []) {
    const d = loaded!.index.definitions.get(id)
    const name = d ? nameOf(d, loaded!.index.definitions) : id
    if (/\[Legends\]|\[Crucible\]/i.test(name)) continue
    const unit = inBook(data.units, f.id, id)
    const unitFaction = unit ? defs.get('unit', unit)?.data.faction : undefined
    if (unit && unitFaction && own.has(unitFaction)) continue
    // VS Data places it, as the army's own or allied from another book.
    if (offer?.allies.has(id)) continue
    rows.push([f.name, id, name, unit ?? 'no VS unit', unitFaction ?? '', offer?.refused.has(id) ? 'refused' : offer ? '' : 'VS Data cannot place the book'].join('\t'))
  }
  void book
}
fs.writeFileSync(process.argv[2]!, rows.join('\n') + '\n')
console.log(rows.length - 1, 'rows')
