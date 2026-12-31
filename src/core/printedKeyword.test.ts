import { expect, it } from 'vitest'
import { keywordCapitals, printedKeyword } from './printedKeyword'

it('prints a linking word that opens a hyphenated word with a capital, and one inside it in lower case', () => {
  expect([printedKeyword('DA RED GOBBO A-BOMB-INABLE SNOWMAN'), printedKeyword('VOIDSMEN-AT-ARMS')]).toEqual([
    'Da Red Gobbo A-Bomb-Inable Snowman',
    'Voidsmen-at-Arms',
  ])
})

it('capitalises a keyword as rules print it, keeping what excludes a target in lower case', () => {
  expect(
    ['Faction: Emperor’s Children', 'Centaur RSV', 'Anti-non-Monster/Vehicle 2+', 'Lethal Hits: non-Vehicle'].map(keywordCapitals),
  ).toEqual(['EMPEROR’S CHILDREN', 'CENTAUR RSV', 'ANTI-non-MONSTER/VEHICLE 2+', 'LETHAL HITS: non-VEHICLE'])
})
