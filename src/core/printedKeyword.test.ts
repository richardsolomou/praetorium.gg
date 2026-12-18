import { expect, it } from 'vitest'
import { printedKeyword } from './printedKeyword'

it('prints a linking word that opens a hyphenated word with a capital, and one inside it in lower case', () => {
  expect([printedKeyword('DA RED GOBBO A-BOMB-INABLE SNOWMAN'), printedKeyword('VOIDSMEN-AT-ARMS')]).toEqual([
    'Da Red Gobbo A-Bomb-Inable Snowman',
    'Voidsmen-at-Arms',
  ])
})
