import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PriceInput } from '../src/contracts/schemas'
import type { RosterPick } from '../src/core/roster'
import { AgentTools } from '../src/server/agentTools'
import { combatCalculationPool } from '../src/server/combatCalculationPool'
import { compareEnhancements, optimizeCombatLoadout, simulateCombat } from '../src/server/combatTools'
import { registerRosterComparisonTools, type compareRosters } from '../src/server/rosterComparison'
import { rosterSummary, unitOptionsFor } from '../src/server/rosterTools'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { referenceEntryNamed } from './lib/bookDatasheets'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { served } from './lib/servedSnapshot.fixtures'
import { snapshotCombatSource } from './lib/snapshotCombatSource'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The agent tools read catalogues, saved rosters and reference units through the app; here the snapshot serves them all, loaded
// once for every tool since it takes longer than their answers.
vi.mock('../src/server/app', async () => ({ app: (await import('./lib/servedSnapshot.fixtures')).servedApp }))
vi.mock('../src/server/referenceApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/referenceApi')>()),
  ...(await import('./lib/servedSnapshot.fixtures')).servedReferences,
}))
vi.mock('../src/server/servedVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/servedVsData')>()),
  ...(await import('./lib/servedSnapshot.fixtures')).servedUnits,
}))

type Side = Parameters<typeof simulateCombat>[0]['attacker']

describe.skipIf(!holdsVsData(directory))('what the agent tools answer from the installed snapshot', () => {
  let catalogue: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue, rules } = sharedSnapshot(directory))
    served.source = snapshotCombatSource(directory, catalogue, rules)
  }, 300_000)

  // Sanguinary Guard in a Blood Angels list, which takes Assault Brethren's Furious Assault upgrade, as the live run fielded them.
  describe('the Detachments and upgrades a simulated side fields', () => {
    const FURIOUS_ASSAULT = 'space-marines.assault-brethren.furious-assault-upgrade'
    type Answer = { refused?: string[]; attacker?: { rules: { name: string }[]; units: { name: string; upgrade?: string }[] } }
    const defender = { faction: 'Space Marines', unit: 'Intercessor Squad' }
    const answer = async (attacker: Side) => (await simulateCombat({ attacker, defender })).structuredContent as Answer
    type Compared = {
      without: object
      enhancements: { bearer: string; enhancement: string; choice: string; option: string; upgrade?: true }[]
    }
    type Optimized = {
      best: { units: { name: string; role: string; entry: number; vs?: RosterPick['vs'] }[]; outcome: object }
    }
    let angels: string
    let guard: RosterPick
    let detachmentIdOf: (name: string) => string
    let entryOf: (name: string) => string
    let vsPickOf: (name: string) => RosterPick
    const named = (side: Partial<Side>) => answer({ faction: 'Blood Angels', unit: 'Sanguinary Guard', ...side })
    const fieldedRules = async (detachments: string[]) => (await named({ detachments })).attacker!.rules.map((rule) => rule.name)
    /** A public roster of these picks that buys these Detachments, by its id: a Strike Force one unless `format` says otherwise. */
    const stored = (id: string, detachments: string[], picks: RosterPick[], format: { limit?: number; waivedRules?: string[] } = {}) => {
      served.rosters.set(id, {
        name: 'Saved',
        catalogueId: angels,
        detachmentIds: detachments.map(detachmentIdOf),
        disposition: null,
        limit: 2000,
        picks,
        prep: null,
        ...format,
      })
      return id
    }
    /** The Guard holding Furious Assault, fielded from a public roster that buys these Detachments in this `format`. */
    const saved = async (detachments: string[], format: Parameters<typeof stored>[3] = {}) =>
      answer({
        roster: stored(
          // A new id each, as a roster id holds at most 64 characters, too few to name every Detachment and format.
          `saved-guard-${served.rosters.size}`,
          detachments,
          [{ ...guard, vs: { ...guard.vs!, enhancement: FURIOUS_ASSAULT } }],
          format,
        ),
        entry: 1,
      })
    /** Assault Intercessors led by a Captain, saved by VS Data IDs, the squad holding `upgrade` if given. */
    const led = (upgrade?: { option: string }): RosterPick[] => {
      const [squad, captain] = ['Assault Intercessor Squad', 'Captain'].map(vsPickOf) as [RosterPick, RosterPick]
      const held = upgrade ? { ...squad, vs: { ...squad.vs!, enhancement: upgrade.option } } : squad
      return [held, { ...captain, attachedTo: 0 }]
    }
    const compared = async (picks: RosterPick[]) =>
      (await compareEnhancements({ attacker: { roster: stored('led', ['Assault Brethren'], picks), entry: 1 }, defender, mode: 'melee' }))
        .structuredContent as Compared

    beforeAll(() => {
      angels = bookNamed(catalogue, 'Imperium - Adeptus Astartes - Blood Angels')
      detachmentIdOf = (name) => catalogue.detachments.get(angels)!.options.find((option) => option.name === name)!.id
      const units = pickerUnitsFor(catalogue, rules, angels, '')
      entryOf = (name) => units.find((unit) => unit.name === name)!.id
      vsPickOf = (name) => ({
        entryId: entryOf(name),
        vs: vsFirstPickOf(catalogue, { catalogueId: angels, detachmentIds: [] }, entryOf(name))!,
      })
      guard = vsPickOf('Sanguinary Guard')
    })

    it('fields the rules of every Detachment the side names', { timeout: 60_000 }, async () => {
      expect(await fieldedRules(['Assault Brethren'])).not.toContain('Judgement of the Golden Host')
      expect(await fieldedRules(['Encarmine Speartip'])).not.toContain('Gene-wrought Might')
      expect(await fieldedRules(['Assault Brethren', 'Encarmine Speartip'])).toEqual(
        expect.arrayContaining(['Gene-wrought Might', 'Judgement of the Golden Host']),
      )
    })

    it('refuses two Detachments a list can take only one of, naming both, whether named or saved', { timeout: 60_000 }, async () => {
      const refusal = ["A list can't take both Assault Brethren and Tactical Brethren: it takes one Doctrines Detachment."]
      expect((await named({ detachments: ['Assault Brethren', 'Tactical Brethren'] })).refused).toEqual(refusal)
      expect((await saved(['Assault Brethren', 'Tactical Brethren'])).refused).toEqual(refusal)
    })

    it('refuses Detachments that cost more Detachment points than the side may spend', { timeout: 60_000 }, async () => {
      // Gladius Task Force costs 3 DP and Assault Brethren 1: no battle size allows 4, nor a Strike Force roster's own 3.
      const refusal = ['This combination costs 4 DP. Multiple detachments can cost up to 3 DP total.']
      expect((await named({ detachments: ['Gladius Task Force', 'Assault Brethren'] })).refused).toEqual(refusal)
      expect((await saved(['Gladius Task Force', 'Assault Brethren'])).refused).toEqual(refusal)
    })

    // Three Detachments of 1 DP each: within a Strike Force's 3 DP, over an Incursion's 2.
    const threeDetachments = ['Encarmine Speartip', 'Assault Brethren', 'Ironstorm Spearhead']

    it('holds a saved roster to the Detachment points of its own battle size', { timeout: 60_000 }, async () => {
      expect((await saved(threeDetachments, { limit: 1000 })).refused).toEqual([
        'This combination costs 3 DP. Multiple detachments can cost up to 2 DP total.',
      ])
    })

    it('simulates a saved roster over its Detachment points where its rules waive them', { timeout: 60_000 }, async () => {
      const result = await saved(['Gladius Task Force', 'Assault Brethren'], { waivedRules: ['detachment-points'] })
      expect(result).toMatchObject({ attacker: { units: [{ name: 'Sanguinary Guard', upgrade: 'Furious Assault' }] } })
      expect(result.refused).toBeUndefined()
    })

    it('names the upgrade a unit holds, and refuses one its Detachments do not offer', { timeout: 60_000 }, async () => {
      const vs = { ...guard.vs!, enhancement: FURIOUS_ASSAULT }
      expect((await named({ detachments: ['Encarmine Speartip', 'Assault Brethren'], vs })).attacker?.units[0]).toMatchObject({
        name: 'Sanguinary Guard',
        upgrade: 'Furious Assault',
      })
      expect((await named({ detachment: 'Encarmine Speartip', vs })).refused).toEqual([
        expect.stringMatching(/^Sanguinary Guard cannot take \S+ in this side's Detachments, so it would be left out\./),
      ])
    })

    it('names the upgrade a saved unit holds, and refuses one its roster no longer buys', { timeout: 60_000 }, async () => {
      expect((await saved(['Encarmine Speartip', 'Assault Brethren'])).attacker?.units[0]).toMatchObject({ upgrade: 'Furious Assault' })
      expect((await saved(['Encarmine Speartip'])).refused).toEqual([
        expect.stringMatching(
          /^Sanguinary Guard cannot take \S+ in this side's Detachments.* check_roster flags it in the saved roster\.$/,
        ),
      ])
    })

    // An upgrade is the unit's one Enhancement, so the squad's must come off before its Captain takes another.
    it(`compares a bodyguard's upgrade with its leader's enhancements, never fielding both`, { timeout: 120_000 }, async () => {
      const plain = await compared(led())
      const furious = plain.enhancements.find((row) => row.bearer === 'Assault Intercessor Squad' && row.enhancement === 'Furious Assault')
      expect(furious).toMatchObject({ upgrade: true, detachment: 'Assault Brethren' })
      // Marked by its own record, also where a catalogue choice offers it beside the Captain's Enhancements.
      const offeredFurious = plain.enhancements.filter((row) => row.enhancement.startsWith('Furious Assault'))
      expect(offeredFurious.map((row) => ({ bearer: row.bearer, upgrade: row.upgrade }))).toEqual(
        offeredFurious.map((row) => ({ bearer: row.bearer, upgrade: true })),
      )
      expect(await compared(led(furious))).toEqual(plain)
    })

    it(
      'searches a saved unit at a later entry with its leader, as simulate_combat then fields what it found',
      { timeout: 120_000 },
      async () => {
        const [squad, captain] = led() as [RosterPick, RosterPick]
        const picks = [vsPickOf('Intercessor Squad'), squad, { ...captain, attachedTo: 1 }]
        const found = (await optimizeCombatLoadout({ attacker: { roster: stored('later', [], picks), entry: 2 }, defender, mode: 'melee' }))
          .structuredContent as Optimized
        expect(found.best.units).toMatchObject([
          { name: 'Assault Intercessor Squad', role: 'unit', entry: 2 },
          { name: 'Captain', role: 'attached', entry: 3 },
        ])
        const fielded = picks.map((pick, index) => {
          const unit = found.best.units.find((candidate) => candidate.entry === index + 1)
          return unit?.vs ? { ...pick, vs: unit.vs } : pick
        })
        const result = await simulateCombat({ attacker: { roster: stored('later-found', [], fielded), entry: 2 }, defender })
        expect((result.structuredContent as { melee: object }).melee).toMatchObject(found.best.outcome)
      },
    )
  })

  describe('the enhancements the agent tools offer and take', () => {
    type Fielded = { refused?: string[]; attacker?: { rules: { name: string }[]; units: { enhancement?: string; upgrade?: string }[] } }
    const defender = { faction: 'Orks', unit: 'Boyz' }
    const fielded = async (attacker: Side) => (await simulateCombat({ attacker, defender })).structuredContent as Fielded
    const bookOf = (name: string) => bookNamed(catalogue, name)
    const detachmentOf = (book: string, name: string) => catalogue.detachments.get(book)!.options.find((option) => option.name === name)!.id
    const entryOf = (book: string, name: string) => pickerUnitsFor(catalogue, rules, book, '').find((unit) => unit.name === name)!.id

    // The catalogue printed Dread Majesty bare and VS Data prints Dread Majesty (Aura); each name finds it, on a unit named
    // at its default loadout and on a VS pick.
    it('takes an enhancement by the name any tool prints for it, on default and VS picks', { timeout: 120_000 }, async () => {
      const necrons = bookOf('Xenos - Necrons')
      const detachment = 'Starshatter Arsenal'
      const vs = vsFirstPickOf(
        catalogue,
        { catalogueId: necrons, detachmentIds: [detachmentOf(necrons, detachment)] },
        entryOf(necrons, 'Overlord'),
      )!
      for (const pick of [{}, { vs }])
        for (const enhancement of ['Dread Majesty', 'Dread Majesty (Aura)']) {
          const answer = await fielded({ faction: 'Necrons', unit: 'Overlord', detachment, enhancement, ...pick })
          expect(answer.refused).toBeUndefined()
          expect(answer.attacker!.units[0]!.enhancement).toMatch(/^Dread Majesty/)
        }
      // The catalogue spells it Autoclavic Denounciation and VS Data Autoclavic Denunciation; a VS pick takes the catalogue's.
      const mechanicus = bookOf('Imperium - Adeptus Mechanicus')
      const radZone = 'Rad-Zone Corps'
      const dominus = vsFirstPickOf(
        catalogue,
        { catalogueId: mechanicus, detachmentIds: [detachmentOf(mechanicus, radZone)] },
        entryOf(mechanicus, 'Tech-Priest Dominus'),
      )!
      const answer = await fielded({
        faction: 'Adeptus Mechanicus',
        unit: 'Tech-Priest Dominus',
        detachment: radZone,
        enhancement: 'Autoclavic Denounciation',
        vs: dominus,
      })
      expect(answer.refused).toBeUndefined()
      expect(answer.attacker!.units[0]!.enhancement).toBe('Autoclavic Denunciation')
    })

    it('never offers an enhancement the rules version retires, as get_unit_options leaves it out', { timeout: 120_000 }, async () => {
      const tyranids = bookOf('Xenos - Tyranids')
      const compared = (
        await compareEnhancements({
          attacker: { faction: 'Tyranids', unit: 'Tervigon', detachment: 'Crusher Stampede' },
          defender,
          mode: 'combined',
        })
      ).structuredContent as { enhancements: { enhancement: string }[] }
      expect(compared.enhancements.map((row) => row.enhancement)).not.toContain('Null Nodules')
      const list = { catalogueId: tyranids, detachmentIds: [detachmentOf(tyranids, 'Crusher Stampede')] }
      const price = calculateRosterPrice(
        { ...list, disposition: null, limit: 2000, units: [firstPick(catalogue, list, entryOf(tyranids, 'Tervigon'))] },
        catalogue,
        rules,
      )!
      const offered = price.units[0]!.choices.filter((choice) => choice.kind === 'enhancement').flatMap((choice) =>
        choice.options.map((option) => option.name),
      )
      expect(offered.length).toBeGreaterThan(0)
      expect(offered).not.toContain('Null Nodules')
    })

    // get_unit_options offers Carnifexes Enhanced Senses by VS Data IDs alone; the unit named at its default loadout takes it.
    it('fields a Detachment upgrade only the VS pick offers on a unit named at its default loadout', { timeout: 120_000 }, async () => {
      const answer = await fielded({
        faction: 'Tyranids',
        unit: 'Carnifexes',
        detachment: 'Crusher Stampede',
        enhancement: 'Enhanced Senses',
      })
      expect(answer.refused).toBeUndefined()
      expect(answer.attacker!.units[0]!.upgrade).toBe('Enhanced Senses')
      expect(answer.attacker!.rules.map((rule) => rule.name)).toContain('Enhanced Senses')
    })
  })

  // Cold Fervour reads Active on Destroyers and its stated condition on other Necrons, so no one number chooses it.
  describe('the keyword-dependent rules compare_rosters chooses', () => {
    type Input = Parameters<typeof compareRosters>[0]
    type Reach = { option?: string; units: number[]; noEffect?: number[] }
    type Answer = {
      isError?: boolean
      content: { text: string }[]
      structuredContent?: { chosenRules?: { attacker: Reach[] }; shootingThenMelee: { cells: (number[] | null)[][] } }
    }
    let input: (attackerRules: Input['attackerRules']) => Input
    let rule: string
    // Through the tool itself, so its published input schema takes each choice too.
    const tools = new AgentTools()
    registerRosterComparisonTools(tools)
    const comparedWith = async (attackerRules: Input['attackerRules']) =>
      (await tools.execute('compare_rosters', input(attackerRules))) as Answer
    const compared = (choice: NonNullable<Input['attackerRules']>[string]) => comparedWith({ [rule]: choice })

    beforeAll(() => {
      const necrons = bookNamed(catalogue, 'Xenos - Necrons')
      const cursed = catalogue.detachments.get(necrons)!.options.find((option) => option.name === 'Cursed Legion')!.id
      rule = `detachment:${cursed}:Cold Fervour`
      const roster = (names: string[]) => ({
        name: '',
        catalogueId: necrons,
        detachmentIds: [cursed],
        disposition: null,
        borrowedDetachmentId: null,
        limit: 2_000,
        pointsBudget: null,
        picks: names.map((name) =>
          firstPick(catalogue, { catalogueId: necrons, detachmentIds: [cursed] }, unitNamed(catalogue, necrons, name)),
        ),
        waivedRules: [],
        optionalRules: [],
        prep: null,
        visibility: 'private' as const,
        source: 'editable' as const,
      })
      input = (attackerRules) => ({
        attacker: roster(['Necron Warriors', 'Lokhust Destroyers']),
        defender: roster(['Necron Warriors']),
        attackerRules,
        rankBy: 'expectedWoundsLost',
      })
    })
    // The comparison runs in the worker pool it uses live.
    afterAll(() => combatCalculationPool.close())

    it('still refuses a number that names a different option on each unit', { timeout: 120_000 }, async () => {
      const answer = await compared(1)
      expect(answer.isError).toBe(true)
      expect(answer.content[0]!.text).toMatch(/lists different options on Necron Warriors and Lokhust Destroyers/)
    })

    it('switches the rule on for each unit by the first label it lists', { timeout: 120_000 }, async () => {
      const chosen = (await compared(['Active', 'Condition the rule states'])).structuredContent!
      const both = chosen.chosenRules!.attacker[0]!
      expect(both).toMatchObject({ option: 'Condition the rule states, Active' })
      expect(both.units.toSorted((left, right) => left - right)).toEqual([0, 1])
      // The Warriors' condition, switched on, adds to what they do; with the rule off they do less.
      const off = (await comparedWith(undefined)).structuredContent!
      expect(chosen.shootingThenMelee.cells[0]![0]![1]).toBeGreaterThan(off.shootingThenMelee.cells[0]![0]![1]!)
      const destroyers = (await compared('Active')).structuredContent!.chosenRules!.attacker[0]!
      expect(destroyers).toMatchObject({ option: 'Active', units: [1], noEffect: [0] })
    })

    it('refuses a label no unit lists, naming the ones they do', { timeout: 120_000 }, async () => {
      const answer = await compared('Nope')
      expect(answer.isError).toBe(true)
      expect(answer.content[0]!.text).toMatch(/has no option named Nope; its units list Condition the rule states, Active\./)
    })
  })

  describe('what the agent tools say of transport capacity', () => {
    type Options = { structuredContent: { units: { name: string; transport?: string }[] } }
    let embarked: (passenger: string) => Promise<string[]>

    beforeAll(() => {
      const sororitas = bookNamed(catalogue, 'Imperium - Adepta Sororitas')
      const list = { catalogueId: sororitas, detachmentIds: [] }
      const pick = (name: string) => firstPick(catalogue, list, unitNamed(catalogue, sororitas, name))
      embarked = async (passenger) => {
        const picks = [pick('Immolator'), { ...pick(passenger), embarkedIn: 0 }]
        const summary = await rosterSummary({
          name: 'Saved',
          catalogueId: sororitas,
          detachmentIds: [],
          disposition: null,
          limit: 2_000,
          picks,
        })
        return summary!.problems
      }
    })

    it('gives what each transport carries in get_unit_options', { timeout: 120_000 }, async () => {
      const carried = async (faction: string, unit: string) =>
        ((await unitOptionsFor({ faction, units: [{ unit }], battleSize: 2_000 })) as Options).structuredContent.units[0]!.transport
      expect(await carried('Space Marines', 'Rhino')).toMatch(/^Carries 12 ADEPTUS ASTARTES INFANTRY models\./)
      expect(await carried('Adepta Sororitas', 'Immolator')).toMatch(/^Carries 6 ADEPTA SORORITAS INFANTRY models\./)
      expect(await carried('Adepta Sororitas', 'Battle Sisters Squad')).toBeUndefined()
    })

    it('flags a unit that starts embarked in a transport too small for it in check_roster', { timeout: 120_000 }, async () => {
      expect(await embarked('Battle Sisters Squad')).toContain(
        "Battle Sisters Squad (entry 2) can't start embarked as saved: this transport can carry at most 6 models",
      )
      expect((await embarked('Canoness')).filter((problem) => problem.includes('embarked'))).toEqual([])
    })
  })

  describe('the wargear check_roster says a list leaves off', () => {
    /** A Necron Cursed Legion and Skyshroud Spearhead list at 2,000 points, as saved picks. */
    const NECRON_LIST: Omit<PriceInput, 'units'> = {
      catalogueId: 'b654-a18a-ea1-3bf2',
      detachmentIds: ['c4ee-83c7-812c-5ff0', '51c2-e233-ea51-14df'],
      disposition: 'purge-the-foe',
      limit: 2000,
    }

    /** Tomb Blades with Nebuloscopes and Particle Beamers, leaving the free Shieldvanes off. */
    const TOMB_BLADES: PriceInput['units'][number] = {
      entryId: '77cf-f4ac-7e36-6464',
      vs: {
        models: { 'necrons.tomb-blades.tomb-blade': 3 },
        options: {
          'necrons.tomb-blades.tomb-blade-wargear': { 'necrons.tomb-blades.nebuloscope': 3 },
          'necrons.tomb-blades.tomb-blade-twin-gauss-blaster': { 'necrons.tomb-blades.particle-beamer': 3 },
        },
      },
    }

    it('lists the Shieldvanes Tomb Blades leave off as a trade-off, with the Move and save they trade', async () => {
      const summary = await rosterSummary({ ...NECRON_LIST, name: 'Army', picks: [TOMB_BLADES] })
      expect({
        free: summary?.freeWargearLeftOut.map((item) => item.wargear),
        tradeOffs: summary?.wargearTradeOffs?.map(({ wargear, changes }) => ({ wargear, changes })),
      }).toEqual({
        free: expect.not.arrayContaining(['Shieldvanes']),
        tradeOffs: [{ wargear: 'Shieldvanes', changes: ['M 12" → 8"', 'Sv 4+ → 3+'] }],
      })
    })

    it('marks the Shieldvanes unmeasured where the Tomb Blades can’t be fielded to tell', async () => {
      const summary = await rosterSummary({ ...NECRON_LIST, name: 'Army', picks: [{ ...TOMB_BLADES, attachedTo: 5 }] })
      expect({
        free: summary?.freeWargearLeftOut.map(({ wargear, unmeasured }) => ({ wargear, unmeasured })),
        tradeOffs: summary?.wargearTradeOffs,
      }).toEqual({
        free: [{ wargear: 'Shieldvanes', unmeasured: true }],
        tradeOffs: [],
      })
    })

    /** An Aeldari list of Corsair Voidscarred as VS Data fields them, leaving their free Mistshield off, and these picks after. */
    const voidscarred = (...after: PriceInput['units']) => {
      const catalogueId = catalogue.factions.find((book) => book.name === 'Xenos - Aeldari')!.id
      const entryId = referenceEntryNamed(catalogue, catalogueId, 'Corsair Voidscarred')!
      const vs = vsFirstPickOf(catalogue, { catalogueId, detachmentIds: [] }, entryId)!
      return rosterSummary({
        catalogueId,
        detachmentIds: [],
        disposition: null,
        limit: 2000,
        name: 'Army',
        picks: [{ entryId, vs }, ...after],
      })
    }

    // A Mistshield gives its bearer a 4+ invulnerable save, which no model had, and makes nothing worse.
    it('lists the Mistshield Corsair Voidscarred leave off as free, as the save it adds leaves no model worse off', async () => {
      const summary = await voidscarred()
      expect({
        free: summary?.freeWargearLeftOut.filter((item) => item.wargear === 'Mistshield'),
        tradeOffs: summary?.wargearTradeOffs.filter((item) => item.wargear === 'Mistshield'),
      }).toEqual({ free: [{ unit: 'Corsair Voidscarred', entry: 1, wargear: 'Mistshield' }], tradeOffs: [] })
    })

    it('marks the Mistshield unmeasured where a unit attached to the Corsair Voidscarred has no datasheet to read', async () => {
      const summary = await voidscarred({ entryId: 'retired-datasheet', attachedTo: 0 })
      expect(summary?.freeWargearLeftOut.find((item) => item.wargear === 'Mistshield')).toMatchObject({ unmeasured: true })
    })
  })
})
