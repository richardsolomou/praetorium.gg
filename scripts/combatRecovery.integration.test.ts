import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import type { RosterPick } from '../src/core/roster'
import { addedPick, bookUnitNamed } from './lib/bookDatasheets'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(directory))('recovery read from the catalogue', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let catalogueId: string

  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
    catalogueId = snapshot.catalogue.factions.find((faction) => faction.name.endsWith('Necrons'))!.id
  }, 180_000)

  const entry = (name: string) => bookUnitNamed(snapshot.catalogue, catalogueId, name).id
  // Each unit as the builder adds it to the list, or attached to the pick at `attachedTo`.
  const added = (name: string, attachedTo?: number) => ({
    ...addedPick(snapshot.catalogue, { catalogueId, detachmentIds: [] }, name),
    ...(attachedTo === undefined ? {} : { attachedTo }),
  })
  const projected = (picks: RosterPick[], pickIndex = 0) =>
    rosterCombatant(snapshot.catalogue, snapshot.rules, {
      catalogueId,
      detachmentIds: [],
      picks: picks.map((pick) => ({ catalogueId, ...pick })),
      pickIndex,
    })!.recovery
  const recoveryOf = (picks: RosterPick[], pickIndex = 0) =>
    projected(picks, pickIndex).rules.map(({ name, scope, active, recovery }) => ({ name, scope, active, recovery }))
  const d3 = { dice: 1, sides: 3, bonus: 0 }

  it('heals Necron Warriors through Reanimation Protocols and a Technomancer leading them', () => {
    const rules = recoveryOf([added('Necron Warriors'), added('Technomancer', 0)])
    expect(rules).toEqual([
      {
        name: 'Reanimation Protocols',
        scope: 'unit',
        active: true,
        recovery: [
          {
            heals: 'unit',
            wounds: d3,
            moment: { at: 'phase-end', phase: 'command', turn: 'own' },
            reach: { to: 'own' },
            activates: 'Reanimation Protocols',
          },
        ],
      },
      {
        name: 'Technomancer',
        scope: 'attached',
        active: true,
        recovery: [
          {
            heals: 'model',
            wounds: d3,
            moment: { at: 'phase-end', phase: 'movement', turn: 'own' },
            reach: expect.objectContaining({ to: 'selected', withinInches: 6 }),
            source: 'Technomancer',
          },
        ],
      },
    ])
  })

  it('keeps a leading Technomancer’s repair on whatever is listed first, and offers one aura from other units', () => {
    const picks = [
      added('Technomancer'),
      added('Necron Warriors'),
      added('Technomancer', 1),
      added('Canoptek Reanimator'),
      added('Canoptek Reanimator'),
    ]
    expect(recoveryOf(picks, 1).map(({ name, scope, active }) => ({ name, scope, active }))).toEqual([
      { name: 'Reanimation Protocols', scope: 'unit', active: true },
      { name: 'Technomancer', scope: 'attached', active: true },
      // By VS Data's name for it, which the catalogue printed with "(Aura)".
      { name: 'Nanoscarab Reanimation Beam', scope: 'nearby', active: false },
    ])
  })

  it('lists a rule that changes the Reanimation Protocols roll as unread', () => {
    expect(projected([added('Necron Warriors')]).unread.map((rule) => rule.name)).toContain('Their Number is Legion')
  })

  it('heals a Lokhust Lord’s unit once per battle through its Resurrection Orb', () => {
    const rules = recoveryOf([
      { entryId: entry('Lokhust Destroyers'), vs: { models: { 'necrons.lokhust-destroyers.lokhust-destroyer': 3 }, options: {} } },
      {
        entryId: entry('Lokhust Lord'),
        attachedTo: 0,
        vs: {
          models: { 'necrons.lokhust-lord.lokhust-lord': 1 },
          options: { 'necrons.lokhust-lord.lokhust-lord-wargear': { 'necrons.lokhust-lord.resurrection-orb': 1 } },
        },
      },
    ])
    expect(rules.find((rule) => rule.scope === 'attached')).toMatchObject({
      active: true,
      recovery: [{ heals: 'unit', wounds: { dice: 1, sides: 6 }, oncePerBattle: true, activates: 'Reanimation Protocols' }],
    })
  })

  it('offers a Canoptek Reanimator’s beam off for the units near it, and no other unit’s own heal', () => {
    const rules = recoveryOf([added('Immortals'), added('Canoptek Reanimator'), added('Technomancer')])
    expect(rules.filter((rule) => rule.scope === 'nearby')).toMatchObject([
      { active: false, recovery: [{ extra: 'Reanimation Protocols', wounds: d3, reach: { to: 'aura', withinInches: 3 } }] },
    ])
  })
})
