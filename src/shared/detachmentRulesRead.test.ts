import { expect, it } from 'vitest'
import type { TextFacts } from '../core/textFacts'
import { detachmentRulesRead } from './detachmentRulesRead'

const combat = (bonus: number) =>
  ({
    judging: { target: null },
    readings: {},
    leaves: [{ compiled: { choices: [{ label: 'Within 6"', effects: [{ role: 'attacker', bonus }] }], defaultChoice: 0 }, legacy: [] }],
  }) as unknown as TextFacts['combat']
const grantsOf = (...written: string[]): TextFacts => ({
  abilityGrants: { matched: true, grants: written.map((name) => ({ written: name, recipient: 'unit' as const })) },
})
const pact = { id: 'host.court.pact', name: 'Pact', facts: { ...grantsOf('Illusions'), combat: null } }
const aura = { id: 'host.court.illusions-aura', name: 'Illusions (Aura)', facts: { ...grantsOf('Illusions'), combat: combat(1) } }
const pactCard = { name: 'Pact', vsDataId: 'host.court.pact' }

it('reads an aura a card’s rule grants under that card', () =>
  expect(detachmentRulesRead([pactCard], [pact, aura]).read.map(({ rule, card }) => [rule.name, card?.name])).toEqual([
    ['Illusions (Aura)', 'Pact'],
  ]))

it('leaves no card to its words once an aura it grants is read under it', () =>
  expect(detachmentRulesRead([pactCard], [pact, aura]).unread).toEqual([]))

it('reads an aura once where the rule granting it calculates it too', () =>
  expect(
    detachmentRulesRead([pactCard], [{ ...pact, facts: { ...pact.facts, combat: combat(1) } }, aura]).read.map(({ rule }) => rule.name),
  ).toEqual(['Pact']))

it('reads a rule no card names or grants under its own name', () =>
  expect(detachmentRulesRead([], [aura]).read.map(({ card }) => card)).toEqual([undefined]))
