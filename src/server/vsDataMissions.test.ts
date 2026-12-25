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

it('reads an award scored the moment it happens, and leaves out only an award at a moment it does not know', () => {
  const award = (id: string, window: unknown) => ({
    id,
    vp: 5,
    count: 'once',
    criterion: { summary: 'Something happens.' },
    windows: [window],
  })
  const parse = (...windows: unknown[]) =>
    vsDataMissionPackSchema.parse(
      missionPack({
        dispositions: [{ id: 'test-pack.hold', name: 'Hold', aliases: [] }],
        primaries: [
          {
            id: 'test-pack.beacons',
            name: 'Beacons',
            aliases: [],
            pairings: [],
            awards: windows.map((window, at) => award(`a${at}`, window)) as never,
          },
        ],
      }),
    )
  const read = vsDataMissions([parse({ at: 'when-met', rounds: { from: 2 } }, { at: 'deployment-end' }, { at: 'battle-end' })], [])
  expect(read.primaries[0]!.awards.map(({ id, trigger }) => [id, trigger.timing, trigger.roundMin])).toEqual([
    ['a0', 'when-met', 2],
    ['a2', 'end-of-battle', null],
  ])
  expect(() => parse({ at: 'turn-end' })).toThrow()
})

// Combat Patrol has no force dispositions: each side picks its Detachment's primary, held to the pack's caps (#3686).
it('lists a pack’s primaries by Detachment where it has no dispositions, with the caps its battles score to', () => {
  const patrol = vsDataMissionPackSchema.parse(
    missionPack({
      id: 'combat-patrol',
      name: 'Combat Patrol',
      caps: { primary: { perRound: 15, perBattle: 45 }, secondary: { perBattle: 40 }, fixedSecondaryPerCard: {} },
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
        roundCap: 15,
        gameCap: 45,
        secondaryGameCap: 40,
        deploymentIds: [],
        primaries: [
          { key: 'combat-patrol.strike', name: 'Strike', detachment: 'necrons.awakened-dynasty', awards: [], actions: [], whenDrawn: null },
        ],
      },
    ],
    [],
    0,
  ])
})
