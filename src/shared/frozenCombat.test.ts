import { expect, it } from 'vitest'
import { standingAttachments } from '../core/attachedUnits'
import { commandSchema } from '../core/commands'
import { preferenceBook } from '../server/combatPreferences.fixtures'
import { FreezeRefused, frozenCombatants, frozenCombatIn } from './frozenCombat'
import { rosterCombatants } from './rosterCombatants'

const roster = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
}

/** The freeze as a battle's log holds it, read back through the command that fields the army. */
const logged = (frozen: ReturnType<typeof frozenCombatIn>) => {
  const command = commandSchema.parse({ kind: 'attach-roster', roster: { name: 'Army', text: 'Squad', frozenCombat: frozen } })
  return command.kind === 'attach-roster' ? command.roster.frozenCombat : undefined
}

type Read = ReturnType<typeof rosterCombatants>[number]
/** What combat reads of a unit and the units standing with it. */
const combatRead = (combatant: Read | undefined) =>
  combatant &&
  [combatant, ...combatant.companions].map((member) => ({
    name: member.selected.name,
    profiles: member.selected.profiles.map((profile) => [profile.name, profile.values]),
    abilities: member.selected.abilities.map((ability) => ability.name),
    keywords: member.selected.keywords,
    models: member.models,
    carriers: member.carriers,
    rules: member.rules.map((rule) => [rule.name, rule.reading ?? null]),
  }))

// As a battle's simulator reads the army live: each attachment cut once either end is gone (`standingAttachments`).
it.each([{ inactivePicks: [] }, { inactivePicks: [1] }, { inactivePicks: [2] }, { inactivePicks: [1, 2] }, { inactivePicks: [0] }])(
  'reads an attached group as fielded with picks $inactivePicks gone',
  ({ inactivePicks }: { inactivePicks: number[] }) => {
    const book = preferenceBook(true)
    const frozen = logged(frozenCombatIn(book, null, roster))
    const standing = [0, 1, 2].filter((index) => !inactivePicks.includes(index))
    const picks = standingAttachments(roster.picks, (index) => !inactivePicks.includes(index))
    expect(frozenCombatants(frozen!, roster.picks, standing, inactivePicks)?.map(combatRead)).toEqual(
      rosterCombatants(book, null, { ...roster, picks, pickIndices: standing, inactivePicks }).map(combatRead),
    )
  },
)

it('fields the characters left once their bodyguard falls as units of their own', () => {
  const frozen = logged(frozenCombatIn(preferenceBook(true), null, roster))
  expect(frozenCombatants(frozen!, roster.picks, [1, 2], [0])?.map((combatant) => combatant.companions.length)).toEqual([0, 0])
})

it('freezes nothing of a list it can’t project whole', () => {
  expect(() => frozenCombatIn(preferenceBook(true), null, { ...roster, picks: [...roster.picks, { entryId: 'missing' }] })).toThrow(
    FreezeRefused,
  )
})

it('keeps reading what it froze once the catalogue changes', () => {
  // The support character carries a Staff by default here, and plasma where the book no longer offers the choice.
  const frozen = logged(frozenCombatIn(preferenceBook(true), null, roster))
  const fielded = rosterCombatants(preferenceBook(true), null, { ...roster, pickIndices: [2], inactivePicks: [] }).map(combatRead)
  const changed = rosterCombatants(preferenceBook(false), null, { ...roster, pickIndices: [2], inactivePicks: [] }).map(combatRead)
  expect(changed).not.toEqual(fielded)
  expect(frozenCombatants(frozen!, roster.picks, [2], [])?.map(combatRead)).toEqual(fielded)
})
