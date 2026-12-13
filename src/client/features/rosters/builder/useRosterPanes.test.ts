import { describe, expect, it } from 'vitest'
import { paneUnitIndex } from './useRosterPanes'

describe('the unit a loadout entry names', () => {
  it('is the one at its position once the roster mounts again and numbers its units afresh', () => {
    // A, B and C held keys 0 to 2; A was removed and B's loadout entry kept key 1. A new mount numbers B and C 0 and 1.
    expect(paneUnitIndex({ selectedKey: 1, mount: 'before', position: 0 }, [{ key: 0 }, { key: 1 }], 'after')).toBe(0)
  })
})
