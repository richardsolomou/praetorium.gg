import { loadSnapshot } from '../lib/catalogueSnapshotLoad'
import { nameOf } from '../../src/core/catalogue'
import { vsDataBook, vsRosterDefinitions } from '../../src/shared/vsDataLegality'
import { inBook } from '../../src/shared/vsDataPoints'
const { catalogue: loaded } = loadSnapshot('catalogue-data')
const data = loaded!.vsRoster!
const defs = vsRosterDefinitions(data)
let onlyCat = 0, onlyVs = 0
for (const f of loaded!.factions) {
  const book = vsDataBook(data, f.id)
  if (!book) { console.log('no vs book', f.name); continue }
  const own = new Set([book.faction, defs.get('faction', book.faction)?.data.parent].filter(Boolean))
  const cat = new Set(loaded!.index.datasheets.get(f.id) ?? [])
  const vs = new Set(Object.keys(data.units).flatMap((key) => {
    const [b, id] = key.includes('/') ? key.split('/') : [undefined, key]
    if (b && b !== f.id) return []
    const unit = inBook(data.units, f.id, id!)
    return unit && own.has(defs.get('unit', unit)?.data.faction) ? [id!] : []
  }))
  const lost = [...cat].filter((id) => !vs.has(id)), gained = [...vs].filter((id) => !cat.has(id))
  const name = (id: string) => { const d = loaded!.index.definitions.get(id); return d ? nameOf(d, loaded!.index.definitions) : id }
  const legends = (id: string) => /\[Legends\]|Crucible/i.test(name(id))
  onlyCat += lost.length; onlyVs += gained.length
  console.log(f.name.padEnd(48), 'cat', cat.size, 'vs', vs.size, 'lost(matched)', lost.filter((i) => !legends(i)).length, 'lost(legends)', lost.filter(legends).length, 'gained', gained.length, lost.filter((i) => !legends(i)).slice(0, 4).map(name).join('; '))
}
console.log('total lost', onlyCat, 'gained', onlyVs)
