import { expect, it } from 'vitest'
import { standingAttachments } from '../core/attachedUnits'
import type { CombatFacts } from '../core/combatReading'
import { commandSchema } from '../core/commands'
import { bookOf, categories, testVsRoster } from '../server/catalogue.fixtures'
import { preferenceBook } from '../server/combatPreferences.fixtures'
import { FreezeRefused, frozenCombatants, frozenCombatIn } from './frozenCombat'
import { rosterCombatants } from './rosterCombatants'
import type { LoadedRules } from './rules'
import { vsRosterData } from './vsDataLegality'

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
  expect(frozenCombatants(frozen!, roster.picks, [1, 2], [0])?.map((combatant) => combatant?.companions.length)).toEqual([0, 0])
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

// A Leader whose aura reaches the unit it leads as an attached rule and another unit as a nearby one.
const auraBook = () => {
  const profile = (id: string, name: string, typeName: string, values: Record<string, string>) => ({
    id,
    name,
    typeName,
    characteristics: Object.entries(values).map(([characteristic, $text]) => ({ name: characteristic, $text })),
  })
  const stats = (id: string, name: string) => profile(`${id}-stats`, name, 'Unit', { T: '4', Sv: '3+', W: '2' })
  const rifle = (id: string) => profile(`${id}-weapon`, 'Rifle', 'Ranged Weapons', { A: '1', BS: '3+', S: '4', AP: '0', D: '1' })
  return bookOf({
    selectionEntries: [
      { id: 'squad', name: 'Squad', type: 'model', profiles: [stats('squad', 'Squad'), rifle('squad')] },
      {
        id: 'leader',
        name: 'Leader',
        type: 'model',
        categoryLinks: categories('Character'),
        profiles: [
          stats('leader', 'Leader'),
          rifle('leader'),
          profile('leader-attachment', 'Leader', 'Abilities', {
            Description: 'This model can be attached to the following units:\n■ Squad',
          }),
          profile('leader-aura', 'Steady Aim', 'Abilities', {
            Description:
              'While a friendly unit is within 6" of this model, each time a model in that unit makes an attack, re-roll a Hit roll of 1.',
          }),
        ],
      },
    ],
  })
}

const auraList = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'leader' }],
}
const steadyAim = (combatants: readonly (Read | undefined)[] | null | undefined) =>
  combatants?.[0]?.rules.filter((rule) => rule.name === 'Steady Aim').map((rule) => [rule.scope, rule.reading?.compiled ?? null])

it.each([{ inactivePicks: [] }, { inactivePicks: [1] }, { inactivePicks: [2] }])(
  'keeps the copy of a rule a standing unit brings once another copy’s unit falls, with $inactivePicks gone',
  ({ inactivePicks }: { inactivePicks: number[] }) => {
    const book = auraBook()
    const frozen = logged(frozenCombatIn(book, null, auraList))
    const picks = standingAttachments(auraList.picks, (index) => !inactivePicks.includes(index))
    expect(frozenCombatants(frozen!, auraList.picks, [0], inactivePicks)?.map(combatRead)).toEqual(
      rosterCombatants(book, null, { ...auraList, picks, pickIndices: [0], inactivePicks }).map(combatRead),
    )
  },
)

it('keeps the leader’s copy of an aura once the nearby copy falls, and the nearby one once the leader falls', () => {
  const book = auraBook()
  const frozen = logged(frozenCombatIn(book, null, auraList))
  // Each copy on its own: the aura as the leader leading the squad brings it, and as a leader beside it does.
  const leading = rosterCombatants(book, null, { ...auraList, picks: auraList.picks.slice(0, 2), pickIndices: [0], inactivePicks: [] })
  const beside = rosterCombatants(book, null, {
    ...auraList,
    picks: [auraList.picks[0]!, auraList.picks[2]!],
    pickIndices: [0],
    inactivePicks: [],
  })
  expect([
    steadyAim(frozenCombatants(frozen!, auraList.picks, [0], [2])),
    steadyAim(frozenCombatants(frozen!, auraList.picks, [0], [1])),
  ]).toEqual([steadyAim(leading), steadyAim(beside)])
})

// Two datasheets print one shared profile, which VS Data froze as its own record on one of them alone; the other's is
// only the profile's alias, which every book shares.
const houndsBook = () => {
  const stats = (id: string, name: string) => ({
    id: `${id}-stats`,
    name,
    typeName: 'Unit',
    characteristics: Object.entries({ T: '4', Sv: '3+', W: '2' }).map(([characteristic, $text]) => ({ name: characteristic, $text })),
  })
  const hounds = {
    id: 'hounds',
    name: 'Hunting Hounds',
    typeName: 'Abilities',
    characteristics: [
      {
        name: 'Description',
        $text: 'While a friendly unit is within 6" of this model, each time a model in that unit makes an attack, re-roll a Hit roll of 1.',
      },
    ],
  }
  const book = bookOf({
    selectionEntries: [
      { id: 'squad', name: 'Squad', type: 'model', profiles: [stats('squad', 'Squad')] },
      {
        id: 'scouts',
        name: 'Scouts',
        type: 'model',
        categoryLinks: categories('Character'),
        profiles: [stats('scouts', 'Scouts'), hounds],
      },
      { id: 'guard', name: 'Guard', type: 'model', categoryLinks: categories('Character'), profiles: [stats('guard', 'Guard'), hounds] },
    ],
  })
  const vsRoster = vsRosterData(
    { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
    { books: {}, detachments: {}, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  return {
    ...book,
    vsRoster: {
      ...vsRoster,
      abilities: {
        records: { byId: { hounds: 'ability:host.global.hounds' }, bySheet: { 'scouts/hounds': 'ability:host.scouts.hounds' } },
        names: {},
      },
    },
  }
}
const houndsList = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad' }, { entryId: 'scouts' }, { entryId: 'guard' }] }
const houndsSummary = (combatants: readonly (Read | undefined)[] | null | undefined) =>
  combatants?.[0]?.rules.filter((rule) => rule.name === 'Hunting Hounds').map((rule) => rule.summaryVsDataId ?? null)

it.each([
  { inactivePicks: [], summary: null },
  { inactivePicks: [1], summary: null },
  { inactivePicks: [2], summary: 'host.scouts.hounds' },
])(
  'shows the shared ability of the unit still bringing it, never its alias, with $inactivePicks gone',
  ({ inactivePicks, summary }: { inactivePicks: number[]; summary: string | null }) => {
    const book = houndsBook()
    const frozen = logged(frozenCombatIn(book, null, houndsList))
    expect(houndsSummary(frozenCombatants(frozen!, houndsList.picks, [0], inactivePicks))).toEqual([summary])
    expect(houndsSummary(rosterCombatants(book, null, { ...houndsList, pickIndices: [0], inactivePicks }))).toEqual([summary])
  },
)

// A Stratagem whose target is a CRYPTEK model and whose effect reaches every friendly NECRONS unit: Immortals take it only
// while a Plasmancer stands in the list, and a Plasmancer takes it as its own target.
const pulseBook = () => {
  const stats = (id: string, name: string) => ({
    id: `${id}-stats`,
    name,
    typeName: 'Unit',
    characteristics: Object.entries({ T: '4', Sv: '3+', W: '2' }).map(([characteristic, $text]) => ({ name: characteristic, $text })),
  })
  const book = bookOf({
    selectionEntries: [
      {
        id: 'immortals',
        name: 'Immortals',
        type: 'model',
        categoryLinks: categories('Necrons', 'Infantry'),
        profiles: [stats('immortals', 'Immortals')],
      },
      {
        id: 'plasmancer',
        name: 'Plasmancer',
        type: 'model',
        categoryLinks: categories('Necrons', 'Character', 'Cryptek'),
        profiles: [stats('plasmancer', 'Plasmancer')],
      },
    ],
  })
  const pulse = {
    combat: {
      judging: {
        target: { excluded: [], allowed: [['Cryptek']] },
        recipient: true,
        recipientTarget: { excluded: [], allowed: [['Necrons']] },
      },
      readings: {},
      leaves: [
        {
          compiled: { choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'] }] }], defaultChoice: 1 },
          legacy: [],
          legacyDefault: 0,
          roles: ['attacker'],
        },
      ],
    } as unknown as CombatFacts,
  }
  const vsRoster = testVsRoster({ definitions: {} })
  const rules = {
    factionKeys: new Map(),
    byDetachment: new Map(),
    detachmentDetails: new Map(),
    core: [{ key: 'core.solar-pulse', name: 'Solar Pulse', cp: 1, limit: 'phase', phases: ['shooting'] }],
    coreDetails: [],
  } as Partial<LoadedRules> as LoadedRules
  return { book: { ...book, vsRoster: { ...vsRoster, facts: { 'ability:core.solar-pulse': pulse } } } as typeof book, rules }
}
const pulseList = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'immortals' }, { entryId: 'plasmancer' }, { entryId: 'plasmancer' }],
}
const takesPulse = (combatant: Read | undefined | null) => Boolean(combatant?.rules.some((rule) => rule.name === 'Solar Pulse'))

it.each([
  { pickIndex: 0, inactivePicks: [], takes: true },
  { pickIndex: 0, inactivePicks: [1], takes: true },
  { pickIndex: 0, inactivePicks: [2], takes: true },
  { pickIndex: 0, inactivePicks: [1, 2], takes: false },
  { pickIndex: 1, inactivePicks: [2], takes: true },
])(
  'keeps a Stratagem pick $pickIndex takes through other units while one of them stands, with $inactivePicks gone',
  ({ pickIndex, inactivePicks, takes }: { pickIndex: number; inactivePicks: number[]; takes: boolean }) => {
    const { book, rules } = pulseBook()
    const frozen = logged(frozenCombatIn(book, rules, pulseList))
    const live = rosterCombatants(book, rules, { ...pulseList, pickIndices: [pickIndex], inactivePicks })
    expect(live.map(takesPulse)).toEqual([takes])
    expect(frozenCombatants(frozen!, pulseList.picks, [pickIndex], inactivePicks)?.map(combatRead)).toEqual(live.map(combatRead))
  },
)
