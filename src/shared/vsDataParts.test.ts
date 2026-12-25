import { expect, it } from 'vitest'
import { vsDataPart, vsDataPartOf } from './vsDataParts'

// A faction's part is read by every list of that faction, so a patrol's rules in it would grow them all.
it('keeps a Combat Patrol’s own rules in a part of their patrol’s, out of its faction’s', () => {
  const rule = (text: string) => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
  const whole = {
    units: {},
    aliases: {},
    abilities: {
      'orks.waaagh': rule('army'),
      'patrol-rule:orks.ardmob.waaagh': rule('patrol'),
      'patrol-rule:orks.ardmob.boss.krump': rule('unit'),
      'patrol-rule:orks.other.waaagh': rule('other'),
    },
  }
  const held = (part: string) => Object.keys(vsDataPart(whole, part).abilities)
  expect(held('orks')).toEqual(['orks.waaagh'])
  expect(held(vsDataPartOf('patrol-rule:orks.ardmob.waaagh'))).toEqual([
    'patrol-rule:orks.ardmob.waaagh',
    'patrol-rule:orks.ardmob.boss.krump',
  ])
})
