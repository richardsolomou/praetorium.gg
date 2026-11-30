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
