import { describe, expect, it } from 'vitest'
import { ownUnitInBook } from './bookUnits'

const deathwatch = { faction: 'deathwatch', parent: 'space-marines' }
const units = [
  { id: 'imperial-agents.watch-master', name: 'Watch Master' },
  { id: 'deathwatch.watch-master', name: 'Watch Master' },
  { id: 'imperial-agents.deathwatch-kill-team', name: 'Deathwatch Kill Team' },
  { id: 'imperial-agents.indomitor-kill-team', name: 'Indomitor Kill Team' },
  { id: 'deathwatch.indomitor-kill-team', name: 'Indomitor Kill Team' },
  { id: 'space-marines.captain', name: 'Captain' },
  { id: 'deathwatch.captain', name: 'Captain' },
]

describe('ownUnitInBook', () => {
  it("reads a datasheet a book reaches from another faction's catalogue as the book faction's own unit of that name", () => {
    expect(ownUnitInBook(deathwatch, units[0]!, units)).toBe('deathwatch.watch-master')
  })

  it("leaves a datasheet unscoped where the book's faction has no unit of that name", () => {
    expect(ownUnitInBook(deathwatch, units[2]!, units)).toBeUndefined()
  })

  it("leaves the book's own and parent faction's datasheets unscoped", () => {
    expect(ownUnitInBook(deathwatch, units[5]!, units)).toBeUndefined()
  })

  it('leaves a datasheet unscoped whose unit is a Legends unit, though the book faction has a current one of its name', () => {
    expect(ownUnitInBook(deathwatch, { ...units[3]!, legends: true }, units)).toBeUndefined()
  })
})
