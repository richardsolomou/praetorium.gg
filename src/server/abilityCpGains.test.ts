import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { claimAbilityCpGains, type Command, eventAbilityCpGains, reduceBattle, type Roster, validate } from '../core/battle'
import { ALICE, BOB, log, NAMES, PLAYERS } from '../core/battle.fixtures'
import { battleReport } from '../core/battleReport'
import { commandSchema } from '../core/commands'
import { withFrozenCpGains } from '../shared/abilityCpGains'
import { datasheetAbilitiesIn } from '../shared/catalogue'
import { rosterDatasheetContext, rosterDatasheetSelections } from '../shared/rosterDatasheetContext'
import { textFactsOfVsData, vsDataEffectsPath } from '../shared/vsDataEffects'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { bsdataRecordsIn } from './bsdataRecords'
import { ability, bookOf, onRoster } from './catalogue.fixtures'
import { vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { gladiusList, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'
import { compactVsDataRelease } from './vsDataRelease'

/** A `cpGain` block for every moment VS Data spells, as its release publishes them, by the profile that holds each. */
const blocks: Record<string, { name: string; cpGain: unknown }> = {
  strategist: {
    name: 'Grand Strategist',
    cpGain: { timing: { at: 'phase-start', phase: 'command', turn: 'own' }, condition: 'on-battlefield' },
  },
  volley: { name: 'Volley Command', cpGain: { timing: { at: 'phase-end', phase: 'shooting', turn: 'opponent' } } },
  vigil: { name: 'Vigil', cpGain: { timing: { at: 'turn-start', turn: 'any' } } },
  reckoning: { name: 'Reckoning', cpGain: { timing: { at: 'turn-end', turn: 'own' } } },
  transhuman: { name: 'Transhuman Strategist', cpGain: { timing: { at: 'round-start' }, condition: 'warlord' } },
  opening: { name: 'Opening Gambit', cpGain: { timing: { at: 'round-end', firstRoundOnly: true } } },
  rolled: { name: 'Rolled Fortune', cpGain: { unresolved: 'the CP needs a roll' } },
  // Exempt from the round's 1 CP, as Code Chivalric's, so its side records it as exempt rather than claim it.
  honour: { name: 'Code of Honour', cpGain: { unresolved: 'The CP is an exception to the limit of 1CP per battle round.' } },
  // Held by no typed link: the datasheet prints it, but no alias makes it a record.
  unproven: { name: 'Unproven Gain', cpGain: { timing: { at: 'round-start' } } },
  // A Detachment rule's gain on an event, which a pick holding its record still freezes no moment for.
  oath: { name: 'Heroes of Legend', cpGain: { event: 'oath-deed-completed', conditional: true } },
}

let parent: string
beforeEach(() => {
  parent = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-gain-release-'))
})
afterEach(() => fs.rmSync(parent, { recursive: true, force: true }))

const rule = (id: string, name: string, fields: Record<string, unknown>, aliases: string[] = []) => ({
  kind: 'ability',
  id,
  aliases,
  summary: `${name} does something.`,
  name,
  data: { facts: { format: 'vs-data-facts', version: '1', fields } },
})

/**
 * Each record's facts and the BSData profiles its aliases make it, as the snapshot keeps them: the release compacted as
 * production compacts it, then read as the catalogue reads it. A profile no alias names is held by no record.
 */
function compacted(
  records = Object.entries(blocks).map(([profile, { name, cpGain }]) =>
    rule(`host.test.${profile}`, name, { cpGain }, profile === 'unproven' ? [] : [`bsdata.${profile}`]),
  ),
) {
  const directory = path.join(parent, 'release')
  writeFiles(directory, vsDataReleaseFiles(records))
  const file = path.join(parent, 'release.json')
  compactVsDataRelease(directory, file)
  const { effects } = JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')) as { effects: Record<string, Record<string, unknown>> }
  const { entries } = JSON.parse(fs.readFileSync(file, 'utf8')) as { entries: Record<string, string[]> }
  return {
    facts: Object.fromEntries(Object.entries(effects).map(([key, held]) => [key, textFactsOfVsData(held)])),
    records: bsdataRecordsIn({ entries }, null),
  }
}

/**
 * A book whose Lord prints every block's profile, and whose Companions Detachment VS Data gives the event gain's rule and
 * one whose gain a choice decides.
 */
function loadedRelease() {
  const definition = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const { facts, records } = compacted([
    ...Object.entries(blocks).map(([profile, { name, cpGain }]) =>
      rule(`host.test.${profile}`, name, { cpGain }, profile === 'unproven' ? [] : [`bsdata.${profile}`]),
    ),
    rule('host.test.cunning', 'Labyrinthine Cunning', { cpGain: { unresolved: 'the player chooses the CP' } }),
  ])
  return onRoster(
    bookOf({
      selectionEntries: [
        { id: 'lord', name: 'Lord', type: 'model', profiles: Object.entries(blocks).map(([profile, { name }]) => ability(profile, name)) },
        { id: 'warrior', name: 'Warrior', type: 'model' },
      ],
    }),
    {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: definition('Host', {}) },
            unit: { 'host.warrior': definition('Warrior', { faction: 'host', keywords: [], sizes: [1] }) },
            model: { 'host.warrior.model': definition('Warrior', { unit: 'host.warrior', min: 1, max: 1, wargear: {} }) },
            detachment: {
              'host.companions': definition('Companions', { faction: 'host', rules: ['host.test.oath', 'host.test.cunning'] }),
            },
          },
        },
        // The Warrior's VS unit, which places the book in its faction.
        { books: { cat: 'host' }, detachments: { companions: 'host.companions' }, units: { warrior: 'host.warrior' }, enhancements: {} },
        null,
        () => undefined,
      ),
      facts,
      abilities: { records, names: { 'host.test.oath': 'Heroes of Legend', 'host.test.cunning': 'Labyrinthine Cunning' } },
    },
  )
}

it('freezes every typed CP gain a pick holds through its attach-roster, and nothing an unresolved block or unproven holder gives', () => {
  const loaded = loadedRelease()
  const fielded: Roster = {
    name: 'Host',
    text: 'Lord\nWarrior',
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: null,
      disposition: null,
      detachmentIds: [],
      picks: [{ entryId: 'lord' }, { entryId: 'warrior' }],
      printedDefaults: true,
      units: [
        { key: '0-lord', entryId: 'lord', name: 'Lord', points: 100, models: 1 },
        { key: '1-warrior', entryId: 'warrior', name: 'Warrior', points: 100, models: 1 },
      ],
    },
  }
  // Stored and read back as the log keeps it.
  const command = commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster: withFrozenCpGains(fielded, loaded) })))
  const [lord, warrior] = reduceBattle(['alice'], [{ seq: 1, by: 'alice', at: 0, command }]).players[0]!.units

  expect(lord?.cpGains?.toSorted((left, right) => left.ability.localeCompare(right.ability))).toEqual([
    { ability: 'Grand Strategist', timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' }, condition: 'on-battlefield' },
    { ability: 'Opening Gambit', timing: { moment: 'round-end', phase: null, turn: 'either', firstRoundOnly: true } },
    { ability: 'Reckoning', timing: { moment: 'turn-end', phase: null, turn: 'your-turn' } },
    { ability: 'Transhuman Strategist', timing: { moment: 'round-start', phase: null, turn: 'either' }, condition: 'warlord' },
    { ability: 'Vigil', timing: { moment: 'turn-start', phase: null, turn: 'either' } },
    { ability: 'Volley Command', timing: { moment: 'phase-end', phase: 'shooting', turn: 'opponent-turn' } },
  ])
  expect(warrior?.cpGains).toBeUndefined()
})

// As a VS-only Space Marine Captain's datasheet prints Transhuman Strategist, an army rule VS Data lists among the unit's
// rules (`armyRules`) and not among its own abilities.
it('freezes the CP gain of an army rule a unit only VS Data defines prints, as its sheet shows it', () => {
  const captain = 'space-marines.test-captain'
  const strategist = 'space-marines.transhuman-strategist'
  const definition = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const loaded = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [captain]: definition('Test Captain', {
            faction: spaceMarines.faction,
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['CHARACTER', 'INFANTRY', 'ADEPTUS ASTARTES'],
            sizes: [1],
            armyRules: [strategist],
          }),
        },
        model: { [`${captain}.captain`]: definition('Test Captain', { unit: captain, min: 1, max: 1, wargear: {} }) },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [{ id: captain, name: 'Test Captain', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 80 }] }] }],
        },
      ],
      rules: [rule(strategist, 'Transhuman Strategist', { cpGain: blocks.transhuman!.cpGain })],
    }),
  )
  const entryId = `vs:${captain}`
  const vs = { ...vsFirstPickOf(loaded, gladiusList, entryId)!, warlord: `${captain}.captain` }
  const fielded: Roster = {
    name: 'Marines',
    text: 'Test Captain',
    built: {
      catalogueId: spaceMarines.catalogueId,
      revision: 'rev',
      limit: 2000,
      detachment: null,
      disposition: null,
      detachmentIds: [...gladiusList.detachmentIds],
      picks: [{ entryId, vs }],
      printedDefaults: true,
      units: [{ key: '0-captain', entryId, name: 'Test Captain', points: 80, models: 1 }],
    },
  }
  // Stored and read back as the log keeps it.
  const command = commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster: withFrozenCpGains(fielded, loaded) })))
  expect(reduceBattle(['alice'], [{ seq: 1, by: 'alice', at: 0, command }]).players[0]!.units[0]?.cpGains).toEqual([
    { ability: 'Transhuman Strategist', timing: { moment: 'round-start', phase: null, turn: 'either' }, condition: 'warlord' },
  ])
})

it('freezes a Detachment rule’s CP gain on an event by its ID, which its side claims by name within the round’s 1 CP', () => {
  const fielded: Roster = {
    name: 'Companions',
    text: 'Warrior',
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: 'Companions',
      disposition: null,
      detachmentIds: ['companions'],
      picks: [{ entryId: 'warrior' }],
      printedDefaults: true,
      units: [{ key: '0-warrior', entryId: 'warrior', name: 'Warrior', points: 100, models: 1 }],
    },
  }
  // Stored and read back as the log keeps it.
  const attach = commandSchema.parse(
    JSON.parse(JSON.stringify({ kind: 'attach-roster', roster: withFrozenCpGains(fielded, loadedRelease()) })),
  )
  const claim: Command = { kind: 'adjust-cp', delta: 1, ability: 'Heroes of Legend' }
  const battle = (...after: [string, Command][]) =>
    log(
      [ALICE, attach],
      [BOB, { kind: 'attach-roster', roster: { name: 'Marines', text: 'Marines' } }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ...after,
    )
  const before = reduceBattle(PLAYERS, battle())
  const claimed = reduceBattle(PLAYERS, battle([ALICE, claim]))

  expect([eventAbilityCpGains(before, 0), eventAbilityCpGains(before, 1)]).toEqual([
    [{ ability: 'Heroes of Legend', conditional: true }],
    [],
  ])
  expect([validate(before, ALICE, claim), validate(before, BOB, claim)]).toEqual([null, 'that ability gains no command point now'])
  expect([claimed.players[0]!.cp - before.players[0]!.cp, validate(claimed, ALICE, claim)]).toEqual([
    1,
    'a side can gain at most 1 additional command point per battle round',
  ])
  expect(battleReport(NAMES, battle([ALICE, claim])).at(-1)?.text).toBe('Alice gains 1 CP from Heroes of Legend')
})

/** The Companions list with the Lord, whose Rolled Fortune a roll decides, stored and read back as the log keeps it. */
function companionsAttach(freeze: boolean): Command {
  const fielded: Roster = {
    name: 'Companions',
    text: 'Lord\nWarrior',
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: 'Companions',
      disposition: null,
      detachmentIds: ['companions'],
      picks: [{ entryId: 'lord' }, { entryId: 'warrior' }],
      printedDefaults: true,
      units: [
        { key: '0-lord', entryId: 'lord', name: 'Lord', points: 100, models: 1 },
        { key: '1-warrior', entryId: 'warrior', name: 'Warrior', points: 100, models: 1 },
      ],
    },
  }
  const roster = freeze ? withFrozenCpGains(fielded, loadedRelease()) : fielded
  return commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster })))
}

const companionsBattle = (attach: Command, ...after: [string, Command][]) =>
  log(
    [ALICE, attach],
    [BOB, { kind: 'attach-roster', roster: { name: 'Marines', text: 'Marines' } }],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ...after,
  )

it('freezes the CP gains a roll, an event or a choice decides, which its side claims by name within the round’s 1 CP', () => {
  const attach = companionsAttach(true)
  const rolled: Command = { kind: 'adjust-cp', delta: 1, claim: 'Rolled Fortune' }
  const chosen: Command = { kind: 'adjust-cp', delta: 1, claim: 'Labyrinthine Cunning' }
  const before = reduceBattle(PLAYERS, companionsBattle(attach))
  const claimed = reduceBattle(PLAYERS, companionsBattle(attach, [ALICE, rolled]))

  // The Detachment's rule, then the Lord's ability; the typed event gain stays its own list.
  expect([claimAbilityCpGains(before, 0), claimAbilityCpGains(before, 1)]).toEqual([
    [{ ability: 'Labyrinthine Cunning' }, { ability: 'Rolled Fortune' }],
    [],
  ])
  expect(eventAbilityCpGains(before, 0)).toEqual([{ ability: 'Heroes of Legend', conditional: true }])
  // Claimed by its own field, which an older server's schema strips to the plain 1 CP, never as a due ability.
  expect([
    validate(before, ALICE, rolled),
    validate(before, ALICE, chosen),
    validate(before, BOB, rolled),
    validate(before, ALICE, { kind: 'adjust-cp', delta: 1, ability: 'Rolled Fortune' }),
  ]).toEqual([null, null, 'that ability gains no command point now', 'that ability gains no command point now'])
  expect(validate(before, ALICE, { ...rolled, delta: 2 })).toBe('an ability gains 1 command point')
  expect([claimed.players[0]!.cp - before.players[0]!.cp, validate(claimed, ALICE, chosen)]).toEqual([
    1,
    'a side can gain at most 1 additional command point per battle round',
  ])
  expect(battleReport(NAMES, companionsBattle(attach, [ALICE, rolled])).at(-1)?.text).toBe('Alice gains 1 CP from Rolled Fortune')
})

// As an older server stores the list, and an older client reads a newer log, with no claims frozen.
it('folds a log without frozen claims as before, a claim logged against one still crediting its 1 CP', () => {
  const attach = companionsAttach(false)
  const rolled: Command = { kind: 'adjust-cp', delta: 1, claim: 'Rolled Fortune' }
  const before = reduceBattle(PLAYERS, companionsBattle(attach))
  const claimed = reduceBattle(PLAYERS, companionsBattle(attach, [ALICE, rolled]))
  const plain = reduceBattle(PLAYERS, companionsBattle(attach, [ALICE, { kind: 'adjust-cp', delta: 1 }]))

  expect([claimAbilityCpGains(before, 0), validate(before, ALICE, rolled)]).toEqual([[], 'that ability gains no command point now'])
  expect([claimed.players[0]!.cp - before.players[0]!.cp, plain.players[0]!.cp - before.players[0]!.cp]).toEqual([1, 1])
  expect(battleReport(NAMES, companionsBattle(attach, [ALICE, rolled])).at(-1)?.text).toBe('Alice gains 1 CP from Rolled Fortune')
})

describe('an ability a bought Detachment rule gives some models', () => {
  const definition = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  // As Cold Fervour gives NEKROSOR AMMENTAR models Strategic Commander, the shared record whose CP it gains.
  const legion = (grant: Record<string, unknown>, shared: Record<string, string[]> = {}, unitRules: Record<string, string[]> = {}) => {
    const { facts, records } = compacted([
      rule('host.legion.fervour', 'Cold Fervour', { grants: { abilities: [grant] } }),
      rule('shared.strategic-commander', 'Strategic Commander', {
        cpGain: { timing: { at: 'phase-start', phase: 'command', turn: 'own' }, condition: 'warlord' },
      }),
    ])
    return {
      ...bookOf({
        categoryEntries: [{ id: 'ammentar-keyword', name: 'Nekrosor Ammentar' }],
        sharedSelectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'legion', name: 'Legion', type: 'upgrade' }] },
            ],
          },
        ],
        selectionEntries: [
          {
            id: 'ammentar',
            name: 'Ammentar',
            type: 'model',
            categoryLinks: [{ id: 'ammentar-link', targetId: 'ammentar-keyword', name: 'Nekrosor Ammentar', primary: true }],
          },
          { id: 'warrior', name: 'Warrior', type: 'model' },
        ],
      }),
      vsRoster: {
        ...vsRosterData(
          {
            release: 'test',
            rulesVersion: { edition: '11th', update: 'test' },
            unavailable: [],
            points: [],
            definitions: {
              faction: { host: definition('Host', {}) },
              detachment: { 'host.legion': definition('Legion', { faction: 'host', rules: ['host.legion.fervour'] }) },
            },
          },
          { books: { cat: 'host' }, detachments: { legion: 'host.legion' }, units: {}, enhancements: {} },
          null,
          () => undefined,
        ),
        // The VS unit the Warrior's datasheet is, which VS Data names in the shared records the test gives it.
        units: { warrior: 'host.warrior' },
        facts,
        abilities: {
          records,
          names: { 'host.legion.fervour': 'Cold Fervour', 'shared.strategic-commander': 'Strategic Commander' },
          shared,
          unitRules,
        },
      },
    }
  }
  const fielded: Roster = {
    name: 'Legion',
    text: 'Ammentar\nWarrior',
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: 'Legion',
      disposition: null,
      detachmentIds: ['legion'],
      picks: [{ entryId: 'ammentar' }, { entryId: 'warrior' }],
      printedDefaults: true,
      units: [
        { key: '0-ammentar', entryId: 'ammentar', name: 'Ammentar', points: 100, models: 1 },
        { key: '1-warrior', entryId: 'warrior', name: 'Warrior', points: 100, models: 1 },
      ],
    },
  }
  const grant = {
    ability: 'Strategic Commander',
    to: 'models',
    models: 'NEKROSOR AMMENTAR',
    named: true,
    record: 'shared.strategic-commander',
  }
  // Stored and read back as the log keeps it.
  const gainsOf = (loaded: ReturnType<typeof legion>) => {
    const command = commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster: withFrozenCpGains(fielded, loaded) })))
    return reduceBattle(['alice'], [{ seq: 1, by: 'alice', at: 0, command }]).players[0]!.units.map((unit) => unit.cpGains)
  }

  it('freezes its CP gain onto the models holding the keyword, by the record the grant links', () =>
    expect(gainsOf(legion(grant))).toEqual([
      [{ ability: 'Strategic Commander', timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' }, condition: 'warlord' }],
      undefined,
    ]))

  it('freezes none where the grant holds only under a further condition', () =>
    expect(gainsOf(legion({ ...grant, conditional: true }))).toEqual([undefined, undefined]))

  // The chip reads its rule by the record the grant links, and shows where a unit holding it as its own faction ability does.
  it('links the granted chip to its record, a faction ability where a unit holds the record as one', () => {
    const chip = (loaded: ReturnType<typeof legion>) => {
      const data = { catalogueId: 'cat', detachmentIds: ['legion'], picks: [{ entryId: 'ammentar' }, { entryId: 'warrior' }] }
      const context = rosterDatasheetContext(loaded, { ...data, pickIndex: 0 }, rosterDatasheetSelections(loaded, data))
      const sheet = context && datasheetAbilitiesIn(loaded, 'cat', 'ammentar', context)
      return sheet?.abilities.flatMap(({ name, kind, grantRecord, factionAbility }) =>
        grantRecord ? [{ name, kind, grantRecord, factionAbility }] : [],
      )
    }
    const linked = { name: 'Strategic Commander', kind: 'core', grantRecord: 'shared.strategic-commander' }
    expect(chip(legion(grant))).toEqual([{ ...linked, factionAbility: undefined }])
    expect(chip(legion(grant, {}, { 'host.warrior': ['shared.strategic-commander'] }))).toEqual([{ ...linked, factionAbility: true }])
  })

  // A grant whose ability has no record of its own names the rule stating it, whose facts are that rule's, never the chip's.
  it('reads the record that states a granted ability for its text alone, never its CP gain', () => {
    const { record: _record, ...unlinked } = grant
    const stated = legion({ ...unlinked, statedIn: 'shared.strategic-commander' })
    const data = { catalogueId: 'cat', detachmentIds: ['legion'], picks: [{ entryId: 'ammentar' }, { entryId: 'warrior' }] }
    const context = rosterDatasheetContext(stated, { ...data, pickIndex: 0 }, rosterDatasheetSelections(stated, data))
    const sheet = context && datasheetAbilitiesIn(stated, 'cat', 'ammentar', context)
    const chip = sheet?.abilities.find((held) => held.name === 'Strategic Commander')
    expect(chip?.grantStatedIn).toBe('shared.strategic-commander')
    expect(chip?.grantRecord).toBeUndefined()
    expect(gainsOf(stated)).toEqual([undefined, undefined])
  })

  // As Imotekh holds Strategic Commander as his own faction ability: VS Data names his unit in the shared record alone.
  it('freezes a shared record’s CP gain onto a unit VS Data names in it, which its datasheet holds by no alias', () =>
    expect(gainsOf(legion({ ...grant, conditional: true }, { 'host.warrior': ['shared.strategic-commander'] }))).toEqual([
      undefined,
      [{ ability: 'Strategic Commander', timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' }, condition: 'warlord' }],
    ]))
})
