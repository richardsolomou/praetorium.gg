import { describe, expect, it } from 'vitest'
import { evenShare, mostSharedWords } from './optionShares'

describe('evenShare', () => {
  it('reads a whole group swap as one place’s', () => {
    expect(evenShare({ spear: { axe: 3 } }, 3)).toEqual({ spear: { axe: 1 } })
  })

  it('refuses a swap the places do not share evenly', () => {
    expect(evenShare({ spear: { axe: 3 }, wargear: { banner: 1 } }, 3)).toBeNull()
  })
})

describe('mostSharedWords', () => {
  const models = [
    { id: 'stalker', name: 'Deathwatch Veteran with Stalker Bolt Rifle, Bolt Pistol and Knives and Fists' },
    { id: 'gravis', name: 'Gravis Veteran' },
    { id: 'sergeant', name: 'Kill Team Sergeant' },
  ]

  it('narrows a tie to the model sharing the most words', () => {
    expect(mostSharedWords(models, 'Deathwatch Veteran w/ stalker bolt rifle', ['stalker', 'gravis'])).toEqual(['stalker'])
  })

  it('leaves a tie that shares as many words', () => {
    expect(mostSharedWords(models, 'Veteran Sergeant', ['gravis', 'sergeant'])).toBeUndefined()
  })
})
