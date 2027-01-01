import { describe, expect, it } from 'vitest'
import { reduceBattle, type Command } from '../../../../core/battle'
import { ALICE, BOB, builtRoster, log, NAMES } from '../../../../core/battle.fixtures'
import { battleView } from '../../../../core/battleView'
import { sides } from '../../../sides'
import { leftToSetUp, nextItem, setupItems } from './setupItems'

const configure = (over: Partial<Extract<Command, { kind: 'configure-battle' }>> = {}): Command => ({
  kind: 'configure-battle',
  limit: null,
  missionPackId: 'pack',
  terrainLayoutId: null,
  twistId: null,
  teamBattle: false,
  playerCount: 2,
  places: [1, 1],
  sizeFromSides: true,
  clockLimitMinutes: null,
  ...over,
})
const army = builtRoster('Death Guard', ['Plague Marines'])
const early: Command = { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }

/** What the page lists for Alice, over the battle these commands make. */
function items(players: string[], commands: [string, Command][], options: Parameters<typeof setupItems>[2] = {}) {
  const view = battleView(
    { token: 'test' },
    NAMES.filter(({ id }) => players.includes(id)),
    reduceBattle(players, log(...commands)),
    ALICE,
  )
  return setupItems(view, sides(view), options)
}
const summary = (list: ReturnType<typeof items>) => list.map((item) => `${item.kind}${item.done ? '' : ' missing'}`)

describe('what a battle still has to set up', () => {
  it('asks a new duel for its armies, opponent, missions, battlefield and attacker, starting with your army', () => {
    const list = items([ALICE], [[ALICE, configure()]])
    expect(summary(list)).toEqual([
      'army missing',
      'place missing',
      'army missing',
      'missions missing',
      'battlefield missing',
      'attacker missing',
    ])
    expect(leftToSetUp(list)).toBe(6)
    expect(nextItem(list)?.id).toBe(`army-${ALICE}`)
  })

  it('lists reserves and deployment from the start, waiting on an army, for a player who can tick them off', () => {
    const none: [string, Command][] = [[ALICE, configure()]]
    const one: [string, Command][] = [...none, [ALICE, army]]
    const steps = (list: ReturnType<typeof items>) =>
      list.map((item) => item.id).filter((id) => ['reserves', 'deploy', 'moves'].includes(id))
    const ticked = (step: string) => step === 'reserves'
    const ahead = items([ALICE, BOB], none, { ticked })
    expect(steps(ahead)).toEqual(['reserves', 'deploy', 'moves'])
    expect(ahead.find((item) => item.id === 'reserves')).toMatchObject({ done: false, waits: 'Once the armies are in' })
    // The army to come may have units that move before the battle; once neither has, there is nothing to tick off for that.
    expect(steps(items([ALICE, BOB], one, { ticked }))).toEqual(['reserves', 'deploy', 'moves'])
    expect(steps(items([ALICE, BOB], [...one, [BOB, army]], { ticked }))).toEqual(['reserves', 'deploy'])
    expect(items([ALICE, BOB], one, { ticked }).find((item) => item.id === 'reserves')?.done).toBe(true)
    expect(steps(items([ALICE, BOB], one))).toEqual([])
  })

  it('leaves the missions in their place until both armies are in', () => {
    const list = items([ALICE, BOB], [[ALICE, configure()]])
    expect(list.find((item) => item.kind === 'missions')).toMatchObject({ done: false, waits: 'Once both armies are in' })
  })

  it('leaves the battlefield until both armies are in, so it is never what comes next', () => {
    const list = items(
      [ALICE, BOB],
      [
        [ALICE, configure()],
        [ALICE, army],
        [ALICE, { kind: 'set-attacker', attackerId: BOB }],
      ],
    )
    expect(list.find((item) => item.kind === 'battlefield')?.waits).toBe('Once both armies are in')
    expect(nextItem(list)?.id).toBe(`army-${BOB}`)
  })

  it('asks a battle without a mission pack for its players and armies alone', () => {
    expect(summary(items([ALICE, BOB], [[ALICE, configure({ missionPackId: null })]]))).toEqual(['army missing', 'place', 'army missing'])
  })

  it('offers the missions of a battle under way once both armies are in, until the player keeps scoring by hand', () => {
    const commands: [string, Command][] = [
      [ALICE, configure()],
      [ALICE, early],
      [ALICE, army],
      [BOB, army],
    ]
    expect(summary(items([ALICE, BOB], commands))).toEqual(['missions missing', 'battlefield missing', 'attacker missing'])
    const kept = items([ALICE, BOB], commands, { handScoring: true })
    expect(summary(kept)).toEqual(['missions', 'battlefield missing', 'attacker missing'])
    expect(leftToSetUp(kept)).toBe(2)
  })

  it('lists only what is missing while a battle is played', () => {
    const list = items(
      [ALICE, BOB],
      [
        [ALICE, configure()],
        [ALICE, early],
        [ALICE, army],
      ],
    )
    expect(list.map((item) => item.id)).toEqual([`army-${BOB}`, 'battlefield', 'attacker'])
  })

  it('has nothing to say in a battle set to be tracked by hand for good, whichever way it began', () => {
    const manual = configure({ missionPackId: null, manual: true, limit: 2000 })
    const old = items(
      [ALICE, BOB],
      [
        [ALICE, manual],
        [ALICE, army],
        [BOB, army],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ],
    )
    const begunEarly = items(
      [ALICE, BOB],
      [
        [ALICE, manual],
        [ALICE, army],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }],
      ],
    )
    expect([old, begunEarly]).toEqual([[], []])
  })
})
