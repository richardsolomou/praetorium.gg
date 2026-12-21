import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { CombatPhase } from '../../../core/combat'
import type { CombatantSnapshot } from '../../../core/combatMatchup'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import { CombatDefences } from './CombatDefences'

/** A Commander whose invulnerable save comes only from a Shield Generator it holds, in the phases given. */
const commander = (shield: readonly CombatPhase[]): CombatantSnapshot => ({
  models: 1,
  sheet: datasheetFixture({
    profiles: [
      {
        id: 'commander',
        name: 'Commander',
        type: 'Unit',
        values: Object.entries({ T: '5', Sv: '2+', W: '6' }).map(([name, value]) => ({ name, value })),
      },
    ],
  }),
  carriers: [{ name: 'Commander', models: 1, modelProfileIds: ['commander'], abilities: { shield: 1 }, weapons: [] }],
  rules: shield.length
    ? [
        {
          name: 'Shield Generator',
          heldBy: 'shield',
          effects: [{ role: 'defender', phases: [...shield], bearerOnly: true, invulnerable: 4 }],
        },
      ]
    : [],
})

/** The invulnerable save the readout shows of a unit without an opponent's rules, as it shows the attacker's. */
const invulnerableShown = (unit: CombatantSnapshot) =>
  /data-characteristic="InSv"[^>]*><p[^>]*>InSv<\/p><p[^>]*>([^<]*)</.exec(
    renderToStaticMarkup(createElement(CombatDefences, { unit })),
  )?.[1]

it.each([
  ['the save its held wargear gives in both phases', ['ranged', 'melee'] as const, '4+'],
  ['no save without the wargear', [] as const, '—'],
  ['the printed save when the wargear protects in one phase alone', ['ranged'] as const, '—'],
])('shows %s', (_, shield, shown) => expect(invulnerableShown(commander(shield))).toBe(shown))
