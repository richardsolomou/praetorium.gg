import { expect, it } from 'vitest'
import { vsDataMissionPackSchema } from '../shared/vsData'
import { missionPack } from './vsData.fixtures'
import { vsDataMissions } from './vsDataMissions'

const pack = (actions: unknown[]) =>
  vsDataMissionPackSchema.parse({
    ...missionPack({
      dispositions: [{ id: 'test-pack.hold', name: 'Hold', aliases: [] }],
      primaries: [{ id: 'test-pack.beacons', name: 'Beacons', aliases: [], pairings: [], awards: [] }],
    }),
    actions,
  })
const beacon = { id: 'test-pack.beacons.signal', name: 'Signal' }
const signal = (starts: unknown) => ({ id: 'signal', name: 'Signal', card: 'test-pack.beacons', starts })

it('gives a card’s action the start its pack states, and none where the pack states one this reader cannot read', () => {
  const startsOf = (actions: unknown[]) => vsDataMissions([pack(actions)], [beacon]).primaries[0]!.actions[0]!.starts
  expect([
    startsOf([signal({ phase: 'shooting', turn: 'own', fromRound: 2 })]),
    startsOf([signal({ phase: 'deployment', turn: 'own' })]),
  ]).toEqual([{ phase: 'shooting', turn: 'own', fromRound: 2 }, undefined])
})

// Combat Patrol has no force dispositions: each army plays its Detachment's primary, which a battle does not record (#2351).
it('lists a pack’s primaries by Detachment where it has no dispositions, and offers none to a battle', () => {
  const patrol = vsDataMissionPackSchema.parse(
    missionPack({
      id: 'combat-patrol',
      name: 'Combat Patrol',
      primaries: [
        { id: 'combat-patrol.strike', name: 'Strike', aliases: [], detachment: 'necrons.awakened-dynasty', pairings: [], awards: [] },
      ],
    }),
  )
  const read = vsDataMissions([patrol], [])
  expect([read.detachmentPacks, read.primaries, read.missions.size]).toEqual([
    [
      {
        id: 'combat-patrol',
        name: 'Combat Patrol',
        primaries: [
          { key: 'combat-patrol.strike', name: 'Strike', detachment: 'necrons.awakened-dynasty', awards: [], actions: [], whenDrawn: null },
        ],
      },
    ],
    [],
    0,
  ])
})
