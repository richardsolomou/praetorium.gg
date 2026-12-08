import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { PriceInput } from '../src/contracts/schemas'
import { nameOf } from '../src/core/catalogue'
import { resolveCombatRequest } from '../src/core/combatMatchup'
import { rosterGrades } from '../src/core/rosterGrades'
import { namedCombatant } from '../src/server/combatTools'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { gradeReferences, measureRosterUnits, referenceUnit, type ReferenceUnit } from '../src/shared/rosterGradeMeasures'
import { textFactsOfVsData } from '../src/shared/vsDataEffects'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { snapshotCombatSource } from './lib/snapshotCombatSource'
import { NECRON_DESTROYER_LIST, NECRON_SKORPEKH_LIST } from './rosterGradeLists.fixtures'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

type Pick = { entryId: string; attachedTo?: number }

describe.skipIf(!fs.existsSync(directory))('roster grade facts read from the catalogue', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let catalogueId: string

  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
    catalogueId = snapshot.catalogue.factions.find((faction) => faction.name.endsWith('Tyranids'))!.id
  }, 180_000)

  const entry = (name: string) =>
    [...snapshot.catalogue.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(snapshot.catalogue.index.definitions.get(id)!, snapshot.catalogue.index.definitions) === name,
    )!
  // With no reference units there is nothing to simulate, which leaves the facts read from the units' own rules.
  const measured = (units: Pick[]) =>
    measureRosterUnits({
      loaded: snapshot.catalogue,
      rules: snapshot.rules,
      data: { catalogueId, detachmentIds: [], disposition: null, limit: 500, units },
      references: { targets: {}, attackers: [] },
      calculate: async () => [],
    })
  const primeLeading = () => [{ entryId: entry('Tyranid Prime with Lash Whip'), attachedTo: 1 }, { entryId: entry('Hormagaunts') }]

  it('reads Biovores’ Spore Mines as a shooting-triggered unit shared across the army', async () => {
    const [biovores] = await measured([{ entryId: entry('Biovores') }])
    expect(biovores?.unitGeneration).toEqual([{ unit: 'Spore Mines', trigger: 'shooting', shared: true }])
  })

  it('reads the Parasite of Mortrex’s Ripper Swarms as needing a kill', async () => {
    const [parasite] = await measured([{ entryId: entry('Parasite of Mortrex') }])
    expect(parasite?.unitGeneration).toEqual([{ unit: 'Ripper Swarms', trigger: 'kill', shared: false }])
  })

  it('gathers the movement tools of a leader and the unit it leads, counting its Advance and charge', async () => {
    const [unit] = await measured(primeLeading())
    expect([unit?.movementTools, unit?.advanceAndCharge]).toEqual([
      ['Advance and charge', 'Up to D6″ surge after enemy shooting destroys a model'],
      true,
    ])
  })

  it.each([
    { led: true, keywords: 'Sustained Hits 1' },
    { led: false, keywords: undefined },
  ])('gives Hormagaunt talons Sustained Hits 1 only while a Prime leads them: led $led', ({ led, keywords }) => {
    const picks = led ? primeLeading() : primeLeading().map(({ entryId }) => ({ entryId }))
    const projection = rosterCombatant(snapshot.catalogue, snapshot.rules, {
      catalogueId,
      detachmentIds: [],
      picks: picks.map((pick) => ({ catalogueId, ...pick })),
      pickIndex: 1,
    })!
    const talons = projection.selected.profiles.find((profile) => profile.name === 'Hormagaunt talons')!
    expect(talons.values.find((value) => value.name === 'Keywords')?.value).toBe(keywords)
  })
})

describe.skipIf(!fs.existsSync(directory))('the movement a bought Detachment allows', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let catalogueId: string
  let eldritchRaiders: string

  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
    catalogueId = snapshot.catalogue.factions.find((faction) => faction.name.endsWith('Aeldari'))!.id
    eldritchRaiders = snapshot.catalogue.detachments.get(catalogueId)!.options.find((option) => option.name === 'Eldritch Raiders')!.id
  }, 180_000)

  // A rule no datasheet of the list prints, so only its VS Data record, read by the Detachment's rule ID, can move them.
  const yrielsOwn = 'ability:aeldari.eldritch-raiders.yriels-own'
  const entry = (name: string) =>
    [...snapshot.catalogue.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(snapshot.catalogue.index.definitions.get(id)!, snapshot.catalogue.index.definitions) === name,
    )!
  // The snapshot's own facts for every other rule, with Yriel's Own as VS Data states it in `blocks`.
  const measured = (blocks: Record<string, unknown>) => {
    const vsRoster = snapshot.catalogue.vsRoster!
    return measureRosterUnits({
      loaded: { ...snapshot.catalogue, vsRoster: { ...vsRoster, facts: { ...vsRoster.facts, [yrielsOwn]: textFactsOfVsData(blocks) } } },
      rules: snapshot.rules,
      data: {
        catalogueId,
        detachmentIds: [eldritchRaiders],
        disposition: null,
        limit: 1000,
        units: [{ entryId: entry('Corsair Voidreavers') }, { entryId: entry('Guardian Defenders') }],
      },
      references: { targets: {}, attackers: [] },
      calculate: async () => [],
    })
  }
  const advancesAndCharges = (units: Awaited<ReturnType<typeof measured>>) =>
    units.map((unit) => [unit.name, (unit.movementTools ?? []).includes('Advance and charge'), unit.advanceAndCharge ?? false])

  // Scoped to keywords only one unit of the list holds, so the other stands for a unit the rule does not reach. A selector of
  // several keywords reaches only a unit holding every one, as `SHADOW LEGION KHORNE` does.
  it.each([
    { selector: 'ANHRATHE', reached: true },
    { selector: 'AELDARI ANHRATHE', reached: true },
    { selector: 'ANHRATHE GUARDIANS', reached: false },
  ])('gives Advance and charge by the rule ID only to the units $selector scopes it to', async ({ selector, reached }) => {
    // oxlint-disable-next-line unicorn/no-thenable -- VS Data names the field; the entry is never awaited.
    const allows = { kind: 'allows', to: 'friendly', move: 'advance', then: ['charge'], recipientKeywords: [selector] }
    expect(advancesAndCharges(await measured({ combat: null, movement: [allows] }))).toEqual([
      ['Corsair Voidreavers', reached, reached],
      ['Guardian Defenders', false, false],
    ])
  })

  // VS Data's unscoped `roster.movement` names no units, and a Detachment's rule may reach only some of its army.
  it('gives no unit the movement a rule leaves unscoped', async () => {
    expect(advancesAndCharges(await measured({ combat: null, roster: { movement: ['advance-and-charge'] } }))).toEqual([
      ['Corsair Voidreavers', false, false],
      ['Guardian Defenders', false, false],
    ])
  })
})

describe.skipIf(!fs.existsSync(directory))('what a roster grade says it graded', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>

  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
  }, 180_000)

  // With no reference units there is nothing to simulate, which leaves what the grade reads from the units' own rules.
  const grades = async (data: PriceInput) =>
    rosterGrades(
      await measureRosterUnits({
        loaded: snapshot.catalogue,
        rules: snapshot.rules,
        data,
        references: { targets: {}, attackers: [] },
        calculate: async () => [],
      }),
      data.limit,
      '',
    )
  const graded = async (data: PriceInput) => (await grades(data)).units
  const reachRows = async (data: PriceInput) =>
    (await grades(data)).categories.flatMap((category) => category.rows).find((row) => row.key === 'reach')?.units ?? []
  const unitNamed = async (data: PriceInput, name: string) => (await graded(data)).find((unit) => unit.name === name)!

  it('lists the detachment rule and the leader’s rule a Destroyer unit is measured with as applied', async () => {
    const { rules } = await unitNamed(NECRON_DESTROYER_LIST, 'Lokhust Destroyers + Lokhust Lord')
    expect(rules?.applied).toEqual(expect.arrayContaining(['Cold Fervour', 'Destroyer Cult']))
  })

  it('lists the Destroyer Ankh as applied to the Lychguard it joins', async () => {
    const { rules } = await unitNamed(NECRON_DESTROYER_LIST, 'Lychguard + Overlord with Translocation Shroud')
    expect(rules?.applied).toContain('Destroyer Ankh')
  })

  it('says why it leaves stratagems, other units’ abilities and conditional rules off', async () => {
    const { rules } = await unitNamed(NECRON_DESTROYER_LIST, 'Lokhust Destroyers + Lokhust Lord')
    expect(rules?.off).toEqual(
      expect.arrayContaining([
        'Methodical Murder (stratagem)',
        'Prophet of Destruction (from Nekrosor Ammentar)',
        'Driven by Hatred (conditional)',
      ]),
    )
  })

  it('gives the Lychguard’s Move as their printed 5″ changed by the Destroyer Ankh, and the Translocation Shroud’s 6″ Advance', async () => {
    const lychguard = (await reachRows(NECRON_DESTROYER_LIST)).find((row) =>
      row.startsWith('Lychguard + Overlord with Translocation Shroud:'),
    )
    expect(lychguard).toMatch(/% by round two; 7″ normal move \(Lychguard 5″, changed by Destroyer Ankh\); 6″ Advance$/)
  })

  it('gives Jain Zar’s fixed Advance to the Howling Banshees she leads, and none to her alone', async () => {
    const aeldari = [...snapshot.catalogue.index.datasheets].find(([, ids]) =>
      [...ids].some((id) => nameOf(snapshot.catalogue.index.definitions.get(id)!, snapshot.catalogue.index.definitions) === 'Jain Zar'),
    )!
    const named = (name: string) =>
      [...aeldari[1]].find((id) => nameOf(snapshot.catalogue.index.definitions.get(id)!, snapshot.catalogue.index.definitions) === name)!
    const measuredWith = (units: PriceInput['units']) =>
      measureRosterUnits({
        loaded: snapshot.catalogue,
        rules: snapshot.rules,
        data: { catalogueId: aeldari[0], detachmentIds: [], disposition: null, limit: 2000, units },
        references: { targets: {}, attackers: [] },
        calculate: async () => [],
      })
    const [alone] = await measuredWith([{ entryId: named('Jain Zar') }])
    const [leading] = await measuredWith([{ entryId: named('Jain Zar'), attachedTo: 1 }, { entryId: named('Howling Banshees') }])
    expect([alone?.name, alone?.fixedAdvance, leading?.name, leading?.fixedAdvance]).toEqual([
      'Jain Zar',
      undefined,
      'Howling Banshees + Jain Zar',
      6,
    ])
  })

  it('counts the Ophydians and the Hexmark Destroyer as screens at 100 points or less', async () => {
    const units = await graded(NECRON_SKORPEKH_LIST)
    const jobsOf = (name: string) => units.filter((unit) => unit.name === name).map((unit) => unit.jobs.includes('Screens and actions'))
    expect([...jobsOf('Ophydian Destroyers'), ...jobsOf('Hexmark Destroyer')]).toEqual([true, true, true])
  })

  it('notes the Shieldvanes the Tomb Blades leave off, with the Move and save they trade', async () => {
    const { wargearLeftOut } = await unitNamed(NECRON_DESTROYER_LIST, 'Tomb Blades')
    expect(wargearLeftOut).toEqual([{ wargear: 'Shieldvanes', changes: ['M 12" → 8"', 'Sv 4+ → 3+'] }])
  })

  // Shieldvanes' save is its bearers' alone, while the unit already moves at its slowest model's 8″, so taking them on the
  // rest changes only their save.
  it('notes only the save Shieldvanes would give the Tomb Blades not yet taking them', async () => {
    const tombBlades = NECRON_DESTROYER_LIST.units.find((pick) => pick.vs?.models['necrons.tomb-blades.tomb-blade'])!
    const partly = {
      ...tombBlades,
      vs: { ...tombBlades.vs!, options: { 'necrons.tomb-blades.tomb-blade-wargear-2': { 'necrons.tomb-blades.shieldvanes': 1 } } },
    }
    const [unit] = await graded({ ...NECRON_DESTROYER_LIST, units: [partly] })
    expect([unit?.entries?.[0]?.wargear.includes('Shieldvanes'), unit?.wargearLeftOut]).toEqual([
      true,
      [{ wargear: 'Shieldvanes', changes: ['Sv 3+ ×1/4+ ×2 → 3+'] }],
    ])
  })

  it('notes a Mistshield left off as a 4+ invulnerable save for the one Felarch who would carry it', async () => {
    const aeldari = snapshot.catalogue.factions.find((faction) => faction.name.endsWith('Aeldari'))!.id
    const voidreavers = [...snapshot.catalogue.index.datasheets.get(aeldari)!].find(
      (id) => nameOf(snapshot.catalogue.index.definitions.get(id)!, snapshot.catalogue.index.definitions) === 'Corsair Voidreavers',
    )!
    const models = { 'aeldari.corsair-voidreavers.voidreaver-felarch': 1, 'aeldari.corsair-voidreavers.corsair-voidreaver': 4 }
    const [unit] = await graded({
      catalogueId: aeldari,
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      units: [{ entryId: voidreavers, vs: { models, options: {} } }],
    })
    expect(unit?.wargearLeftOut).toEqual([{ wargear: 'Mistshield', changes: ['Invulnerable save – → – ×4/4+ ×1'] }])
  })

  it('reads the surge the Cursed Circlet gives the Skorpekh Lord who carries it', async () => {
    const skorpekhs = (await reachRows(NECRON_SKORPEKH_LIST)).filter((row) => row.startsWith('Skorpekh Destroyers + Skorpekh Lord:'))
    expect(skorpekhs.map((row) => /surge/i.test(row))).toEqual([true, false])
  })

  it('credits the Ophydians and the Hexmark Destroyer with deep striking', async () => {
    const units = await graded(NECRON_SKORPEKH_LIST)
    const jobsOf = (name: string) => units.filter((unit) => unit.name === name).map((unit) => unit.jobs.includes('Deep strike'))
    expect([...jobsOf('Ophydian Destroyers'), ...jobsOf('Hexmark Destroyer')]).toEqual([true, true, true])
  })

  it('flags an entry graded at its datasheet’s default loadout', async () => {
    const tombBlades = NECRON_DESTROYER_LIST.units.find((pick) => pick.vs?.models['necrons.tomb-blades.tomb-blade'])!
    // A legacy pick saved with `floor` builds its cheapest loadout, not the datasheet's default.
    const [bare, saved, floor] = await graded({
      ...NECRON_DESTROYER_LIST,
      units: [{ entryId: tombBlades.entryId }, tombBlades, { entryId: tombBlades.entryId, floor: true }],
    })
    expect([bare, saved, floor].map((unit) => unit?.entries?.[0] && { defaultLoadout: unit.entries[0].defaultLoadout })).toEqual([
      { defaultLoadout: true },
      { defaultLoadout: undefined },
      { defaultLoadout: undefined },
    ])
  })
})

describe.skipIf(!fs.existsSync(directory))('durability over two turns, with recovery between them', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let attackers: readonly ReferenceUnit[]

  beforeAll(async () => {
    snapshot = sharedSnapshot(directory)
    const source = snapshotCombatSource(directory, snapshot.catalogue, snapshot.rules)
    // The attackers as grading assembles them for a battle size.
    const references = await gradeReferences(2000, (_, unit) =>
      referenceUnit(unit, (faction, name, models) => namedCombatant(faction, name, models, source)),
    )
    attackers = references.attackers
  }, 300_000)

  // Only the reference attackers, so the units are measured on what they survive and not on what they remove.
  const graded = async (data: PriceInput) =>
    rosterGrades(
      await measureRosterUnits({
        loaded: snapshot.catalogue,
        rules: snapshot.rules,
        data,
        references: { targets: {}, attackers },
        calculate: async (requests) => requests.map((request) => resolveCombatRequest(request)),
        attachedShares: true,
      }),
      data.limit,
      '',
    ).units
  const unitNamed = async (data: PriceInput, name: string) => (await graded(data)).find((unit) => unit.name === name)!
  // The swap from the report: the Wraiths and their Technomancer out, six more Lokhust Destroyers and a Reanimator in.
  const swapped: PriceInput = {
    ...NECRON_DESTROYER_LIST,
    units: [
      ...NECRON_DESTROYER_LIST.units.filter(
        (pick) => !pick.vs?.models['necrons.canoptek-wraiths.canoptek-wraith'] && !pick.vs?.models['necrons.technomancer.technomancer'],
      ),
      { entryId: 'd8f0-1727-fcdd-7ee9', vs: { models: { 'necrons.lokhust-destroyers.lokhust-destroyer': 6 }, options: {} } },
      { entryId: '2bf6-b47f-ed31-3280' },
    ],
  }

  it('has the melee reference attacker shoot, charge and fight each turn, taking more than its pistols or its fighting alone', async () => {
    const fighting = attackers.find((attacker) => attacker.turn?.includes('melee'))!
    const lost = async (attacker: ReferenceUnit) =>
      (
        await measureRosterUnits({
          loaded: snapshot.catalogue,
          rules: snapshot.rules,
          data: NECRON_DESTROYER_LIST,
          references: { targets: {}, attackers: [attacker] },
          calculate: async (requests) => requests.map((request) => resolveCombatRequest(request)),
        })
      )
        // A unit the Berzerkers can't wipe, so shooting and fighting each show in what it loses.
        .find((unit) => unit.name === 'Lychguard + Overlord with Translocation Shroud')!.sustainedLoss!
    expect(fighting.snapshot.sheet.name).toBe('Khorne Berzerkers')
    expect(await lost(fighting)).toBeGreaterThan(await lost({ ...fighting, turn: ['ranged'] }))
    expect(await lost(fighting)).toBeGreaterThan(await lost({ ...fighting, turn: ['melee'] }))
  })

  it('has every unit with Reanimation Protocols lose a smaller share over two turns than with recovery off', async () => {
    const units = (await graded(NECRON_DESTROYER_LIST)).filter((unit) => unit.sustained?.recovery?.includes('Reanimation Protocols'))
    expect(units.length).toBeGreaterThan(5)
    for (const { name, sustained } of units) expect([name, sustained!.lost < sustained!.withoutRecovery!]).toEqual([name, true])
  })

  it('lists the Technomancer’s repairs and the Resurrection Orb as applied', async () => {
    const wraiths = await unitNamed(NECRON_DESTROYER_LIST, 'Canoptek Wraiths + Technomancer')
    const destroyers = await unitNamed(NECRON_DESTROYER_LIST, 'Lokhust Destroyers + Lokhust Lord')
    expect([wraiths.rules?.applied, wraiths.rules?.unsupported]).toEqual([
      expect.arrayContaining(['Technomancer']),
      expect.not.arrayContaining(['Technomancer']),
    ])
    expect(destroyers.sustained?.recovery).toContain('Resurrection orb')
  })

  it('has the Technomancer and the Lokhust Lord’s Orb lower the share of their unit’s wounds two turns take', async () => {
    const units = await graded(NECRON_DESTROYER_LIST)
    const attached = (unit: string, member: string) =>
      units.find((candidate) => candidate.name === unit)?.attached?.find((share) => share.name === member)?.sustained
    for (const [unit, member] of [
      ['Canoptek Wraiths + Technomancer', 'Technomancer'],
      ['Lokhust Destroyers + Lokhust Lord', 'Lokhust Lord'],
    ] as const) {
      const share = attached(unit, member)
      expect([member, share!.lostWith < share!.lostWithout]).toEqual([member, true])
    }
  })

  it('credits the Reanimator in the swap to the unit its beam saves most, which loses less with it', async () => {
    const units = await graded(swapped)
    const reanimator = units.find((unit) => unit.name === 'Canoptek Reanimator')!
    const served = units.filter((unit) => unit.supportedBy?.some((support) => support.name === 'Canoptek Reanimator'))
    expect(served).toHaveLength(1)
    expect(reanimator.jobs).toContain(`Adds to the recovery of ${served[0]!.name}`)
    const [beam] = served[0]!.supportedBy!
    expect(beam!.lostWith).toBeLessThan(beam!.lostWithout)
  })

  it('credits each of two Reanimators to a different unit, one apiece', async () => {
    const pickOf = (model: string) => NECRON_DESTROYER_LIST.units.find((pick) => pick.vs?.models[model])!
    const reanimator = { entryId: '2bf6-b47f-ed31-3280' }
    const units = await measureRosterUnits({
      loaded: snapshot.catalogue,
      rules: snapshot.rules,
      data: {
        ...NECRON_DESTROYER_LIST,
        units: [reanimator, reanimator, pickOf('necrons.immortals.immortal'), pickOf('necrons.lychguard.lychguard')],
      },
      references: { targets: {}, attackers },
      calculate: async (requests) => requests.map((request) => resolveCombatRequest(request)),
    })
    // Two copies of the beam apply to a unit once each, so two different units are served, and each copy serves one.
    const served = units.filter((unit) => unit.supportedBy?.some((support) => support.name === 'Canoptek Reanimator'))
    const supports = units.filter((unit) => unit.name === 'Canoptek Reanimator').map((unit) => unit.supports ?? [])
    // A Reanimator can be served by the other's beam, so the units are told apart as units, not by name.
    expect([served.length, supports.map((names) => names.length)]).toEqual([2, [1, 1]])
    expect(supports.flat().toSorted()).toEqual(served.map((unit) => unit.name).toSorted())
  })

  it('credits the Reanimator to whichever of two units its beam saves more points of, each measured beside it alone', async () => {
    const pickOf = (model: string) => NECRON_DESTROYER_LIST.units.find((pick) => pick.vs?.models[model])!
    const candidates = [pickOf('necrons.immortals.immortal'), pickOf('necrons.lychguard.lychguard')]
    const reanimator = { entryId: '2bf6-b47f-ed31-3280' }
    const measured = (units: PriceInput['units']) =>
      measureRosterUnits({
        loaded: snapshot.catalogue,
        rules: snapshot.rules,
        data: { ...NECRON_DESTROYER_LIST, units },
        references: { targets: {}, attackers },
        calculate: async (requests) => requests.map((request) => resolveCombatRequest(request)),
      })
    // What the beam saves each candidate standing beside the Reanimator alone, in points.
    const saved = await Promise.all(
      candidates.map(async (pick) => {
        const unit = (await measured([reanimator, pick]))[1]!
        const [beam] = unit.supportedBy ?? []
        return { name: unit.name, points: beam ? unit.points * (beam.sustainedLoss - unit.sustainedLoss!) : 0 }
      }),
    )
    const best = saved.toSorted((left, right) => right.points - left.points)[0]!
    const both = await measured([reanimator, ...candidates])
    expect([best.points > 0, both.filter((unit) => unit.supportedBy?.length).map((unit) => unit.name)]).toEqual([true, [best.name]])
  })
})
