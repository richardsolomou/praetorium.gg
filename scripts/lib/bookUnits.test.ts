import { describe, expect, it } from 'vitest'
import { ownUnitInBook } from './bookUnits'

const deathwatch = { faction: 'deathwatch', parent: 'space-marines' }

describe('ownUnitInBook', () => {
  it("reads a datasheet a book reaches from another faction's catalogue as the book faction's own unit of that name", () => {
    expect(ownUnitInBook(deathwatch, 'imperial-agents.watch-master', ['imperial-agents.watch-master', 'deathwatch.watch-master'])).toBe(
      'deathwatch.watch-master',
    )
  })

  it("leaves a datasheet unscoped where the book's faction has no unit of that name", () => {
    expect(ownUnitInBook(deathwatch, 'imperial-agents.deathwatch-kill-team', ['imperial-agents.deathwatch-kill-team'])).toBeUndefined()
  })

  it("leaves the book's own and parent faction's datasheets unscoped", () => {
    expect(ownUnitInBook(deathwatch, 'space-marines.captain', ['space-marines.captain', 'deathwatch.captain'])).toBeUndefined()
  })
})
