import { describe, expect, it } from 'vitest'
import { type BattleState, type Command, commandRefusal, type LoggedCommand, reduceBattle, type SetupTick, validate } from './battle'
import { sideDisposition, sideWarlord, sideDispositionChoices } from './battleSides'
import {
  borrowedDispositionError,
  optionalRules,
  pickedOptionalRules,
  isKotcLimit,
  detachmentLimit,
  detachmentPointBudget,
  detachmentPointsError,
  formatDatasheetLimit,
  formatRules,
  kotcUnitExclusions,
  pointsBudgetError,
  waivedFormatRules,
} from './battleFormat'
import { actingSeat } from './battleSeats'
import { battleView } from './battleView'
import { guestSeatId } from './newBattle'
import {
  advance,
  ALICE,
  append,
  BOB,
  builtRoster,
  CAROL,
  configureBattle,
  factionOnly,
  fold,
  log,
  NAMES,
  PLAYERS,
  roster,
  setPrep,
  started,
} from './battle.fixtures'

type Built = NonNullable<Extract<Command, { kind: 'attach-roster' }>['roster']['built']>

const BEGIN: Command = { kind: 'begin-battle', firstPlayerId: ALICE }
/** A saved list, which a team battle needs: a faction-only army has no saved ID. */
const savedList = (name: string, built: Partial<Built> = {}): Command => ({
  kind: 'attach-roster',
  roster: {
    id: `${name}-list`,
    name,
    text: name,
    built: { catalogueId: 'cat', revision: 'rev', limit: 2_000, detachment: null, disposition: null, units: [], ...built },
  },
})
/** Alice alone against Bob and Carol. */
const twoOnOne = (history: LoggedCommand[]) => reduceBattle([ALICE, BOB, CAROL], history, [0, 1, 1])
const teamLog = (...entries: [string, Command][]) => log([ALICE, configureBattle({ teamBattle: true })], ...entries)

describe('setup', () => {
  const fourSeatState = (sides: number[], rosterLimits: number[] = [1_000, 1_000, 1_000, 1_000], nextLimit?: number) => {
    const ids = [ALICE, BOB, CAROL, 'dave']
    const configured: Command = configureBattle({ limit: 2_000, teamBattle: true, playerCount: 4 })
    return reduceBattle(
      ids,
      log(
        [ALICE, configured],
        ...ids.map((id, index) => [id, savedList(id, { limit: rosterLimits[index]! })] as [string, Command]),
        ...(nextLimit === undefined ? [] : ([[ALICE, { ...configured, limit: nextLimit }]] as [string, Command][])),
      ),
      sides,
    )
  }

  it('requires two armies on each side of a four-seat battle and half-size rosters', () => {
    const state = fourSeatState([0, 0, 1, 1])

    expect(validate(state, ALICE, BEGIN)).toBeNull()
  })

  it('keeps selected rosters when the shared battle size stays the same', () => {
    const state = fourSeatState([0, 0, 1, 1], undefined, 2_000)

    expect(state.players.filter((player) => player.roster).length).toBe(4)
  })

  it('unselects allied rosters built bigger than a smaller battle size', () => {
    const state = fourSeatState([0, 0, 1, 1], [2_000, 2_000, 2_000, 2_000], 1_000)

    expect(state.players.filter((player) => player.roster).length).toBe(0)
  })

  it('unselects a built roster whose size no longer matches while keeping an unpriced import', () => {
    const configured: Command = configureBattle({ limit: 2_000 })
    const state = fold(
      [ALICE, configured],
      [ALICE, builtRoster('Strike Force', ['Intercessors'])],
      [BOB, roster('Imported army')],
      [ALICE, { ...configured, limit: 1_000 }],
    )

    expect(state.players.map((player) => player.roster?.name ?? null)).toEqual([null, 'Imported army'])
  })

  it('refuses a four-seat battle seated three against one', () => {
    const state = fourSeatState([0, 0, 0, 1])

    expect(validate(state, ALICE, BEGIN)).toBe('players must be seated on two valid sides')
  })

  it('refuses to configure fewer seats than are already occupied', () => {
    const state = reduceBattle([ALICE, BOB, CAROL, 'dave'], log(), [0, 0, 1, 1])

    expect(validate(state, ALICE, configureBattle({ limit: 2_000, teamBattle: true, playerCount: 3 }))).toBe(
      'choose enough seats for every player',
    )
  })

  it('refuses to begin when four occupied seats are configured for three players', () => {
    const state = fourSeatState([0, 0, 1, 1])
    state.settings.playerCount = 3

    expect(validate(state, ALICE, BEGIN)).toBe('too many players are seated')
  })

  it('refuses a three-seat battle unless its sides contain one and two players', () => {
    const state = reduceBattle([ALICE, BOB, CAROL], log(), [0, 1, 2])
    state.settings = { ...state.settings, teamBattle: true, playerCount: 3 }

    expect(validate(state, ALICE, BEGIN)).toBe('players must be seated on two valid sides')
  })

  it('refuses allies whose lists are saved to different points totals', () => {
    const state = fourSeatState([0, 0, 1, 1], [1_000, 1_000, 1_000, 2_000])

    expect(validate(state, ALICE, BEGIN)).toBe('allies bring lists saved to the same points total')
  })

  it('keeps a legacy team-battle command at three seats', () => {
    const state = reduceBattle([ALICE, BOB, CAROL], log([ALICE, configureBattle({ limit: 2_000, teamBattle: true })]), [0, 1, 1])

    expect(state.settings.playerCount).toBe(3)
  })
  const sealedEventBattle = () =>
    fold(
      [ALICE, configureBattle()],
      [ALICE, builtRoster('Alice army', ['Intercessors'])],
      [BOB, builtRoster('Bob army', ['Plague Marines'])],
      [ALICE, { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' }],
    )

  it('shares the sealed event that sealed the battle rosters', () => {
    expect(battleView({ token: 'sealed-event-battle' }, NAMES, sealedEventBattle(), ALICE).sealedEventToken).toBe('tournament')
  })

  it.each<[string, Command, string]>([
    ['replace a sealed roster', builtRoster('Replacement', ['Terminators']), 'these rosters are sealed'],
    ['remove a sealed roster', { kind: 'detach-roster' }, 'these rosters are sealed'],
    ['reset sealed rosters', { kind: 'reset-setup' }, 'these rosters are sealed'],
    ['change a sealed battle size', configureBattle({ limit: 1000 }), 'this battle’s size is sealed'],
    ['add another side to a sealed battle', configureBattle({ teamBattle: true }), 'this battle’s sides are sealed'],
  ])('refuses to %s', (_action, command, message) => {
    expect(validate(sealedEventBattle(), ALICE, command)).toBe(message)
  })

  it('shares the current setup section with every player', () => {
    const state = fold([BOB, { kind: 'set-setup-step', step: 2 }])

    expect(battleView({ token: 'shared-step' }, NAMES, state, ALICE).setupStep).toBe(2)
  })

  it('ticks setup sections independently and clears one without the others', () => {
    const state = fold(
      [BOB, { kind: 'set-setup-checked', step: 6, checked: true }],
      [ALICE, { kind: 'set-setup-checked', step: 2, checked: true }],
      [BOB, { kind: 'set-setup-checked', step: 6, checked: false }],
    )

    expect(battleView({ token: 'shared-checks' }, NAMES, state, ALICE).setupChecked).toEqual([2])
  })

  describe('ticking off what the table does with the models', () => {
    const tick = (ticked: SetupTick, checked = true): Command => ({ kind: 'set-setup-checked', step: 9, checked, tick: ticked })
    const placed = (state: BattleState, playerId: string, at = 0) =>
      tick({ part: 'deploy', unit: { playerId, key: state.players.find((player) => player.id === playerId)!.units[at]!.key } })
    const armies: [string, Command][] = [
      [ALICE, builtRoster('Death Guard', ['Plague Marines'])],
      [BOB, builtRoster('Necrons', ['Immortals'])],
    ]
    const seenBy = (viewer: string, ...entries: [string, Command][]) =>
      battleView({ token: 'shared-ticks' }, NAMES, fold(...armies, ...entries), viewer)

    it('shows each player what the other ticked, and drops the ticks once a list changes', () => {
      const entries: [string, Command][] = [
        [BOB, tick({ part: 'reserves' })],
        [BOB, placed(fold(...armies), BOB)],
      ]
      const seen = seenBy(ALICE, ...entries)
      expect(seen.deployTicked).toEqual({ reserves: true, deploy: false, moves: false })
      expect(seen.players.map((player) => Boolean(player.units[0]!.placed))).toEqual([false, true])

      const changed = seenBy(ALICE, ...entries, [ALICE, builtRoster('Orks', ['Boyz'])])
      expect(changed.deployTicked?.reserves).toBe(false)
      expect(changed.players.map((player) => Boolean(player.units[0]!.placed))).toEqual([false, true])
    })

    it('leaves deployment for a player to tick off with every unit placed, and takes that back as one comes up', () => {
      const all: [string, Command][] = [
        [ALICE, placed(fold(...armies), ALICE)],
        [ALICE, placed(fold(...armies), BOB)],
      ]
      const done: [string, Command][] = [...all, [BOB, tick({ part: 'deploy' })]]
      expect(seenBy(BOB, ...all).deployTicked?.deploy).toBe(false)
      expect(seenBy(BOB, ...done).deployTicked?.deploy).toBe(true)
      expect(seenBy(BOB, ...done, [BOB, { ...placed(fold(...armies), BOB), checked: false } as Command]).deployTicked?.deploy).toBe(false)
    })

    it('keeps the missions ticked off for both players until a list changes', () => {
      const missions: [string, Command] = [BOB, { kind: 'set-setup-checked', step: 9, checked: true, missions: true }]
      expect(seenBy(ALICE).missionsTicked).toBe(false)
      expect(seenBy(ALICE, missions).missionsTicked).toBe(true)
      expect(seenBy(ALICE, missions, [ALICE, builtRoster('Orks', ['Boyz'])]).missionsTicked).toBe(false)
    })

    it('refuses a unit no army fields', () => {
      expect(commandRefusal(fold(...armies), ALICE, tick({ part: 'deploy', unit: { playerId: BOB, key: 'none' } }))?.code).toBe(
        'unknown-unit',
      )
    })
  })

  it('records deployment order before the first-turn roll-off', () => {
    const state = fold(
      [ALICE, roster('Alice army')],
      [BOB, roster('Bob army')],
      [BOB, { kind: 'set-attacker', attackerId: BOB }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    )

    expect(state).toMatchObject({ attackerId: BOB, firstPlayerId: ALICE, activePlayerId: ALICE })
  })

  it('clears deployment order when setup is reset', () => {
    const state = fold([ALICE, { kind: 'set-attacker', attackerId: BOB }], [ALICE, { kind: 'reset-setup' }])
    expect(state.attackerId).toBeNull()
  })

  it('shares the first-turn roll-off with every device before the battle begins', () => {
    const state = fold([BOB, { kind: 'set-first-turn', firstPlayerId: BOB }])

    // Recorded a section before the battle starts, so the seat that presses start is
    // not necessarily the seat that watched the dice.
    expect(battleView({ token: 'roll-off' }, NAMES, state, ALICE).firstPlayerId).toBe(BOB)
    expect(state.status).toBe('setup')
  })

  it('clears the first-turn roll-off when setup is reset', () => {
    const state = fold([ALICE, { kind: 'set-first-turn', firstPlayerId: BOB }], [ALICE, { kind: 'reset-setup' }])
    expect(state.firstPlayerId).toBeNull()
  })

  it('rejects a first turn for someone who is not seated', () => {
    expect(validate(fold(), ALICE, { kind: 'set-first-turn', firstPlayerId: CAROL })).toBe('that player is not in this battle')
  })

  it('takes an army back off the table', () => {
    const state = fold([ALICE, builtRoster('Alice army', ['Bloat-drone'])], [ALICE, { kind: 'detach-roster' }])

    expect(state.players[0]).toMatchObject({ roster: null, units: [] })
    // Nothing may be started without it, which is the point of being able to take it back.
    expect(validate(state, ALICE, BEGIN)).toBe('both armies need a list')
  })

  // The creator fielded a faction-only army while the other place was one they played; then the table grew into a team
  // battle, or the place went back to the link and an account joined, each newcomer bringing a saved list.
  it('refuses to begin a team battle while the creator still holds a faction-only army', () => {
    const ids = [ALICE, BOB, CAROL, 'dave']
    const team = reduceBattle(
      ids,
      log(
        [ALICE, factionOnly('Orks')],
        [ALICE, configureBattle({ limit: 2_000, teamBattle: true, playerCount: 4 })],
        ...[BOB, CAROL, 'dave'].map((id) => [id, savedList(id)] as [string, Command]),
      ),
      [0, 0, 1, 1],
    )
    expect(validate(team, ALICE, BEGIN)).toBe('every army in a team battle needs a list')
  })

  it('refuses to begin a duel between accounts while the creator still holds a faction-only army', () => {
    const accounts = fold([ALICE, factionOnly('Orks')], [BOB, savedList(BOB)])
    expect(validate(accounts, ALICE, BEGIN)).toBe('choose a saved list for this battle')
  })

  it('takes a faction-only army for a practice duel', () => {
    const practice = reduceBattle(PLAYERS, log(), undefined, [BOB])
    expect(validate(practice, ALICE, factionOnly('Orks'))).toBeNull()
  })

  it('refuses to take back a seat that has no army', () => {
    expect(validate(fold(), ALICE, { kind: 'detach-roster' })).toBe('that seat has no army')
  })

  it('rejects an attacker who is not seated', () => {
    expect(validate(fold(), ALICE, { kind: 'set-attacker', attackerId: CAROL })).toBe('that attacker is not in this battle')
  })

  it('lets allies share one turn in a 2v1 battle', () => {
    const state = twoOnOne(
      teamLog(
        [ALICE, roster('Knights')],
        [BOB, roster('Marines')],
        [CAROL, roster('Guard')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: BOB }],
      ),
    )

    expect(validate(state, CAROL, advance())).toBeNull()
  })

  /**
   * A side of allies fields one army between them, so the pack's 10 VP is the side's
   * and not each list's — and an unpainted half costs the side all of it.
   */
  it('pays an allied side one battle-ready bonus, and only when both armies earn it', () => {
    const both = teamLog(
      [ALICE, roster('Knights')],
      [BOB, roster('Marines')],
      [CAROL, roster('Guard')],
      [BOB, { kind: 'set-painted', painted: true }],
      [CAROL, { kind: 'set-painted', painted: true }],
    )
    const one = append(both, CAROL, { kind: 'set-painted', painted: false })

    const paid = battleView({ token: 'painted' }, NAMES, twoOnOne(both), BOB)
    const short = battleView({ token: 'painted' }, NAMES, twoOnOne(one), BOB)

    expect(paid.players.filter((player) => player.side === 1).map((player) => player.paintedPoints)).toEqual([10, 10])
    expect(short.players.filter((player) => player.side === 1).map((player) => player.paintedPoints)).toEqual([0, 0])
  })

  describe('the Warlord a side of allies fields', () => {
    const army = (name: string, limit: number) =>
      savedList(name, { limit, units: [{ key: `${name}-lord`, name: `${name} Lord`, points: 100, models: 1, warlord: true }] })
    const seated = teamLog([ALICE, army('Knights', 2000)], [BOB, army('Marines', 1000)], [CAROL, army('Guard', 1000)])
    const undecided = twoOnOne(seated)
    const chosen = (by: string, playerId: string) => append(seated, by, { kind: 'set-side-warlord', side: 1, playerId })

    it('is owed by allies whose lists each name one', () => {
      expect(sideWarlord(undecided, 1)).toBeNull()
    })

    it('is the lone army’s own across the table', () => {
      expect(sideWarlord(undecided, 0)).toBe(ALICE)
    })

    it('is the ally the side names', () => {
      expect(sideWarlord(twoOnOne(chosen(BOB, CAROL)), 1)).toBe(CAROL)
    })

    it('refuses an army from the other side', () => {
      expect(validate(undecided, BOB, { kind: 'set-side-warlord', side: 1, playerId: ALICE })).toBe(
        'that army is not on this side or names no Warlord',
      )
    })

    it('holds the battle until allies have chosen', () => {
      expect(validate(undecided, ALICE, BEGIN)).toBe('each side of allies must choose whose Warlord leads it')
    })

    it('lets the battle begin once chosen', () => {
      expect(validate(twoOnOne(chosen(CAROL, BOB)), ALICE, BEGIN)).toBeNull()
    })

    it('is asked again when the chosen army leaves the table', () => {
      expect(twoOnOne(append(chosen(BOB, CAROL), CAROL, { kind: 'detach-roster' })).sideWarlords).toEqual({})
    })
  })

  /**
   * A side fields one army between them, so it plays one Force Disposition. Two allies
   * who wrote down different cards are asked which; nothing picks one for them.
   */
  it('asks an allied side which force disposition it plays, and refuses one nobody brought', () => {
    // The solo side brings the whole battle size; the allied pair splits it.
    const disagreeing = teamLog(
      [ALICE, savedList('Knights', { disposition: 'take-and-hold' })],
      [BOB, savedList('Marines', { disposition: 'recon', limit: 1000 })],
      [CAROL, savedList('Guard', { disposition: 'purge-the-foe', limit: 1000 })],
    )

    const undecided = twoOnOne(disagreeing)
    expect(sideDisposition(undecided, 1)).toBeNull()
    expect(sideDispositionChoices(undecided, 1)).toEqual(['recon', 'purge-the-foe'])
    // The side across the table brought one card, so there is nothing to settle there.
    expect(sideDisposition(undecided, 0)).toBe('take-and-hold')
    expect(validate(undecided, BOB, { kind: 'set-side-disposition', side: 1, disposition: 'take-and-hold' })).toBe(
      'that force disposition is not one this side brought',
    )

    const settled = twoOnOne(append(disagreeing, CAROL, { kind: 'set-side-disposition', side: 1, disposition: 'purge-the-foe' }))
    expect(sideDisposition(settled, 1)).toBe('purge-the-foe')
    expect(battleView({ token: 'disposition' }, NAMES, settled, BOB).players[1]?.disposition).toBe('purge-the-foe')

    // Nothing starts on an unanswered question, because the answer decides the mission.
    expect(validate(undecided, ALICE, BEGIN)).toBe('each side must choose the force disposition it plays')
    expect(validate(settled, ALICE, BEGIN)).toBeNull()

    // A battle begun before the question was asked keeps the card it was being played
    // on, rather than losing its mission and every cap with it.
    const begun = twoOnOne(append(disagreeing, ALICE, BEGIN))
    expect(begun.status).toBe('playing')
    expect(sideDisposition(begun, 1)).toBe('recon')
  })

  describe('cards a side may play', () => {
    const marines = (dispositions: string[]) => savedList('Marines', { limit: 1000, disposition: 'recon', dispositions })
    const guard = (disposition: string) => savedList('Guard', { limit: 1000, disposition, dispositions: [disposition] })
    const table = (bob: Command, carol: Command, disposition: string | null = 'take-and-hold') =>
      teamLog(
        [ALICE, savedList('Necrons', { disposition, dispositions: ['take-and-hold', 'priority-assets'] })],
        [BOB, bob],
        [CAROL, carol],
      )
    const disagreeing = table(marines(['recon', 'take-and-hold']), guard('purge-the-foe'))
    const agreeing = table(marines(['recon']), guard('recon'))
    const choose = (side: number, disposition: string): Command => ({ kind: 'set-side-disposition', side, disposition })

    it('offers allies every card either list’s detachments offered', () => {
      expect(sideDispositionChoices(twoOnOne(disagreeing), 1)).toEqual(['recon', 'take-and-hold', 'purge-the-foe'])
    })

    it('accepts an offered card neither ally chose', () => {
      expect(validate(twoOnOne(disagreeing), BOB, choose(1, 'take-and-hold'))).toBeNull()
    })

    it('lets a lone army play any card its list offers', () => {
      expect(validate(twoOnOne(agreeing), ALICE, choose(0, 'priority-assets'))).toBeNull()
    })

    it('keeps a lone army sealed for an event on the card it sealed', () => {
      const sealed = append(agreeing, ALICE, { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament', eventToken: 'event' })
      expect(validate(twoOnOne(sealed), ALICE, choose(0, 'priority-assets'))).toBe('that force disposition is not one this side brought')
    })

    it('asks a lone army whose list names no card which one it plays before the battle starts', () => {
      expect(validate(twoOnOne(table(marines(['recon']), guard('recon'), null)), ALICE, BEGIN)).toBe(
        'each side must choose the force disposition it plays',
      )
    })

    it('plays the card allies agree on until they pick another they were offered', () => {
      const entries = table(marines(['recon', 'take-and-hold']), guard('recon'))
      expect(sideDisposition(twoOnOne(entries), 1)).toBe('recon')
      expect(sideDisposition(twoOnOne(append(entries, BOB, choose(1, 'take-and-hold'))), 1)).toBe('take-and-hold')
    })

    describe('sealed by a sealed event lock', () => {
      const lock = (dispositions?: { side: number; disposition: string }[]): Command => ({
        kind: 'lock-sealed-event-rosters',
        sealedEventToken: 'tournament',
        eventToken: 'event',
        ...(dispositions ? { dispositions } : {}),
      })
      const sealed = twoOnOne(append(disagreeing, ALICE, lock([{ side: 1, disposition: 'take-and-hold' }])))

      it('plays the sealed card', () => {
        expect(sideDisposition(sealed, 1)).toBe('take-and-hold')
      })

      it('refuses changing the sealed card in setup', () => {
        expect(validate(sealed, CAROL, choose(1, 'purge-the-foe'))).toBe('each side’s force disposition is sealed')
      })

      it('stops asking the side to choose', () => {
        expect(battleView({ token: 'sealed' }, NAMES, sealed, BOB).players[1]?.dispositionChoices).toEqual([])
      })

      it('refuses sealing a card the side was not offered', () => {
        expect(validate(twoOnOne(disagreeing), ALICE, lock([{ side: 1, disposition: 'priority-assets' }]))).toBe(
          'that force disposition is not one this side brought',
        )
      })

      it('leaves an older event’s lock to the setup choice', () => {
        const unsealed = twoOnOne(append(disagreeing, ALICE, lock()))
        expect(validate(unsealed, CAROL, choose(1, 'purge-the-foe'))).toBeNull()
      })
    })
  })

  it('shares allied command points while keeping their rosters separate', () => {
    const state = twoOnOne(
      teamLog(
        [ALICE, roster('Knights')],
        [BOB, roster('Marines')],
        [CAROL, roster('Guard')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: BOB }],
        [CAROL, { kind: 'adjust-cp', delta: 1 }],
      ),
    )
    const view = battleView({ token: 'team' }, [...NAMES, { id: CAROL, name: 'Carol' }], state, CAROL)

    expect(view.players.map((player) => ({ name: player.roster?.name, cp: player.cp }))).toEqual([
      { name: 'Knights', cp: 1 },
      { name: 'Marines', cp: 2 },
      { name: 'Guard', cp: 2 },
    ])
    expect(validate(state, BOB, { kind: 'adjust-cp', delta: 1 })).toBe(
      'a side can gain at most 1 additional command point per battle round',
    )
  })

  it('limits King of the Colosseum to one detachment', () => {
    expect(detachmentLimit(500)).toBe(1)
    expect(detachmentLimit(600)).toBe(1)
    expect(detachmentLimit(2000)).toBe(3)
  })

  it('applies King of the Colosseum datasheet caps', () => {
    expect(formatDatasheetLimit(500, false)).toBe(1)
    expect(formatDatasheetLimit(500, true)).toBe(2)
    expect(formatDatasheetLimit(600, false)).toBe(1)
    expect(formatDatasheetLimit(600, true)).toBe(2)
    expect(formatDatasheetLimit(2000, false)).toBeNull()
  })

  it('keeps playing a roster saved at a size no longer offered', () => {
    expect(isKotcLimit(500)).toBe(true)
  })

  it.each([
    ['lets a King of the Colosseum roster borrow a disposition its leftover points cover', 600, true, 1, 2, null],
    [
      'refuses a borrowed disposition the roster cannot pay for',
      600,
      true,
      2,
      2,
      'This combination costs 4 DP; the borrowed disposition rule allows 3 DP.',
    ],
    [
      'refuses a borrowed disposition the catalogue cannot price',
      600,
      true,
      null,
      2,
      'One of these detachments has no points value, so the borrowed disposition cannot be paid for.',
    ],
    [
      'offers the borrowed disposition only at King of the Colosseum',
      2000,
      true,
      1,
      1,
      'Only a King of the Colosseum roster may borrow another detachment’s Force Disposition.',
    ],
    ['charges nothing to a roster that borrows no disposition', 600, true, 3, null, null],
    [
      'refuses a borrow the roster never picked the optional rule for',
      600,
      false,
      1,
      1,
      'This roster is not playing the borrowed disposition optional rule.',
    ],
  ])('%s', (_title, limit, picked, own, borrowed, error) => {
    expect(
      borrowedDispositionError(
        limit,
        picked ? ['kotc-borrowed-disposition'] : [],
        { points: own },
        borrowed === null ? null : { points: borrowed },
      ),
    ).toBe(error)
  })

  it('offers homebrew only at the sizes that have any', () => {
    expect(optionalRules(600).map((rule) => rule.id)).toEqual(['kotc-borrowed-disposition'])
    expect(optionalRules(2000)).toEqual([])
    expect(optionalRules(null)).toEqual([])
  })

  it('counts only the homebrew its own battle size offers', () => {
    expect(pickedOptionalRules(600, ['kotc-borrowed-disposition']).map((rule) => rule.label)).toEqual(['Borrowed disposition'])
    expect(pickedOptionalRules(600, [])).toEqual([])
    // The id is kept when a list moves to a size that does not offer it, so moving back
    // restores the choice — but nothing here is being played with it.
    expect(pickedOptionalRules(2000, ['kotc-borrowed-disposition'])).toEqual([])
  })

  it('names the restrictions each battle size adds', () => {
    expect(formatRules(600).map((rule) => rule.id)).toEqual([
      'points-limit',
      'detachments',
      'kotc-infantry',
      'kotc-warlord',
      'kotc-enhancements',
      'kotc-epic-heroes',
      'kotc-toughness',
      'kotc-datasheet-copies',
      'list-rules',
    ])
    expect(formatRules(2000).map((rule) => rule.id)).toEqual(['points-limit', 'detachment-points', 'warlord', 'list-rules'])
    expect(formatRules(3000).map((rule) => rule.id)).toEqual(['points-limit', 'detachment-points', 'warlord', 'list-rules'])
    expect(formatRules(null)).toEqual([])
  })

  it.each([
    [2000, null, null],
    [2000, 2000, null],
    [2000, 1500, null],
    [2000, 500, null],
    [2000, 10_000, null],
    [1000, 2500, null],
    [2000, 499, 'Choose between 500 and 10,000 points.'],
    [2000, 10_001, 'Choose between 500 and 10,000 points.'],
    [2000, 1500.5, 'Enter a whole number of points.'],
    [600, 750, 'This battle size has a fixed points total.'],
    [600, 600, null],
  ])('checks a %i-point battle size with a %s-point budget', (limit, budget, error) => {
    expect(pointsBudgetError(limit, budget)).toBe(error)
  })

  it('names a custom budget in the points limit while the battle size keeps its detachment points', () => {
    expect(formatRules(2000, 1500).map((rule) => rule.hint)).toEqual([
      'The roster costs at most 1,500 points',
      'Take one detachment at any cost, or multiple for up to 3 DP total',
      'Exactly one CHARACTER unit is named as the Warlord',
      'Attachments, unit limits, allies, Detachments, wargear and Enhancements follow the rules',
    ])
  })

  it('counts only the waivers its own battle size imposes', () => {
    expect(waivedFormatRules(3000, ['points-limit']).map((rule) => rule.label)).toEqual(['Points limit'])
    expect(waivedFormatRules(600, ['kotc-epic-heroes']).map((rule) => rule.label)).toEqual(['No Epic Heroes'])
    // The id is kept when a list moves to a size that does not impose it, so moving
    // back restores the choice — but nothing here is being played without.
    expect(waivedFormatRules(2000, ['kotc-epic-heroes'])).toEqual([])
    expect(waivedFormatRules(2000, ['detachment-points']).map((rule) => rule.id)).toEqual(['detachment-points'])
    expect(waivedFormatRules(null, ['kotc-epic-heroes'])).toEqual([])
  })

  it('stops applying a restriction the roster has waived', () => {
    const epicHero = { keywords: ['Infantry', 'Epic Hero'], toughness: 12 }
    expect(kotcUnitExclusions(epicHero)).toEqual(['does not allow Epic Heroes', 'does not allow Toughness 12'])
    expect(kotcUnitExclusions(epicHero, ['kotc-epic-heroes'])).toEqual(['does not allow Toughness 12'])
    expect(kotcUnitExclusions(epicHero, ['kotc-epic-heroes', 'kotc-toughness'])).toEqual([])
    expect(detachmentLimit(600, ['detachments'])).toBe(3)
    expect(formatDatasheetLimit(600, true, ['kotc-datasheet-copies'])).toBeNull()
    expect(detachmentPointsError([{ points: 3 }, { points: 3 }], 3)).toBe(
      'This combination costs 6 DP. Multiple detachments can cost up to 3 DP total.',
    )
    expect(detachmentPointsError([{ points: 3 }, { points: 3 }], 3, ['detachment-points'])).toBeNull()
  })

  it('lets an Onslaught list spend 3 DP on its detachments, as the official app does', () => {
    expect(detachmentPointBudget(3000)).toBe(3)
  })

  it('has no active player before the battle begins', () => {
    expect(fold().activePlayerId).toBeNull()
  })

  it('refuses to begin until both armies have a list', () => {
    const state = fold([ALICE, roster('Ultramarines')])
    expect(validate(state, ALICE, BEGIN)).toBe('both armies need a list')
  })

  it('allows correcting a list once the battle has begun', () => {
    const state = fold(...started())
    expect(validate(state, BOB, roster('Death Guard'))).toBeNull()
  })

  it('refuses a change of cards once the battle has begun', () => {
    const state = fold(...started())
    const prep: Command = setPrep()
    expect(validate(state, ALICE, prep)).toBe('cards are settled before the battle begins')
  })

  it('refuses duplicate selected secondaries', () => {
    const state = fold()
    const secondary = { key: 'secondary', name: 'Behind Enemy Lines' }
    const prep: Command = setPrep({ secondaries: [secondary, secondary] })

    expect(validate(state, ALICE, prep)).toBe('the selected secondaries contain duplicates')
  })

  it('lets either player settle the opposing side cards during setup', () => {
    const command: Command = setPrep({ playerId: BOB, secondaries: [{ key: 'secondary', name: 'Behind Enemy Lines' }] })
    const state = fold()

    expect(validate(state, ALICE, command)).toBeNull()
    expect(fold([ALICE, command]).players[1]?.secondaries).toEqual(command.secondaries)
  })

  it('allows a missing tactical deck to be restored after the battle begins', () => {
    const stratagem = { key: 'reroll', name: 'Command Re-roll', cp: 1, limit: 'phase' as const }
    const repair: Command = setPrep({
      stratagems: [stratagem],
      secondaryDeck: [{ key: 'a', name: 'Behind Enemy Lines' }],
      primary: { key: 'primary', name: 'Battlefield Dominance' },
      secondaryMode: 'tactical',
    })
    const prep: Command = { ...repair, secondaryDeck: undefined }
    const history: [string, Command][] = [
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, prep],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ]
    const missing = fold(...history)
    const restored = fold(...history, [ALICE, repair])

    expect(validate(missing, ALICE, repair)).toBeNull()
    expect(validate(missing, ALICE, { ...repair, stratagems: [] })).toBe('cards are settled before the battle begins')
    expect(restored.players[0]?.stratagems).toEqual([stratagem])
    expect(validate(restored, ALICE, repair)).toBe('cards are settled before the battle begins')
  })

  it('restores a legacy fixed deck without changing the selected cards', () => {
    const selected = { key: 'a', name: 'Behind Enemy Lines' }
    const secret = { key: 'b', name: 'Assassination' }
    const primary = { key: 'primary', name: 'Battlefield Dominance' }
    const fixedPrep: Command = setPrep({ secondaries: [selected] })
    const history: [string, Command][] = [
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, fixedPrep],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ]
    const missing = fold(...history)
    const repair: Command = { ...fixedPrep, primary, secondaryDeck: [selected, secret] }

    expect(validate(missing, ALICE, fixedPrep)).toBe('cards are settled before the battle begins')
    expect(validate(missing, ALICE, repair)).toBeNull()
    const restored = fold(...history, [ALICE, repair])
    expect(battleView({ token: 'abc' }, NAMES, restored, ALICE).players[0]?.remainingSecondaries).toEqual([secret])
    expect(restored.players[0]?.primaryCard).toEqual(primary)
    expect(validate(missing, ALICE, { ...repair, secondaries: [secret] })).toBe('cards are settled before the battle begins')
  })

  it('refuses cards carried in with a replacement list', () => {
    const state = fold(...started())
    const command: Command = {
      kind: 'attach-roster',
      roster: { name: 'Death Guard', text: '10 Plague Marines' },
      prep: { stratagems: [], secondaries: [], primary: null, secondaryMode: 'fixed' },
    }
    expect(validate(state, BOB, command)).toBe('cards are settled before the battle begins')
  })

  it('keeps legacy logs with a non-default roster size startable', () => {
    const alice = builtRoster('Incursion army', ['Intercessors'])
    alice.roster.built.limit = 1000
    const state = fold([ALICE, alice], [BOB, roster('Death Guard')])
    expect(validate(state, ALICE, BEGIN)).toBeNull()
  })

  it('dates a list by when the battle took it, which the list itself never claims', () => {
    const entries = log([ALICE, { kind: 'attach-roster', roster: { name: 'Hosts', text: '10 Intercessors', fieldedAt: 99 } }])
    expect(reduceBattle(PLAYERS, [{ ...entries[0]!, at: 1_234 }]).players[0]!.roster?.fieldedAt).toBe(1_234)
  })

  it('requires attached rosters to match an explicitly configured size', () => {
    const state = fold(
      [ALICE, configureBattle({ limit: 1000 })],
      [ALICE, builtRoster('Strike force', ['Intercessors'])],
      [BOB, roster('Death Guard')],
    )
    expect(validate(state, ALICE, BEGIN)).toBe('every roster must match the battle size')
  })

  it('refuses a replacement roster at the wrong configured size', () => {
    const state = fold([ALICE, configureBattle({ limit: 1000 })], ...started(roster('Incursion army')))
    expect(validate(state, ALICE, builtRoster('Strike force', ['Intercessors']))).toBe('that roster does not match the battle size')
  })

  const conclave = { name: 'Cryptek Conclave', points: 2 }
  const hand = { name: 'Hand of the Dynasty', points: 1 }
  it.each([
    ['refuses multiple detachments over the battle-size allowance', [conclave, hand], undefined, 'invalid detachment combination'],
    ['attaches a list over the allowance whose owner waived detachment points', [conclave, hand], ['detachment-points'], null],
    ['attaches a list with one detachment above the battle size’s allowance', [{ ...hand, points: 3 }], undefined, null],
  ])('%s', (_title, detachments, waivedRules, message) => {
    const command = builtRoster('Necrons', ['Immortals'])
    Object.assign(command.roster.built, { detachments, detachmentPointBudget: 2, waivedRules })

    expect(validate(fold(), ALICE, command)).toBe(message)
  })

  const behind = { key: 'a', name: 'Behind Enemy Lines' }
  it.each([
    ['no tactical deck', {}, 'choose a tactical secondary deck'],
    ['duplicate cards', { secondaries: [behind], secondaryDeck: [behind, behind] }, 'the secondary deck contains duplicates'],
    [
      'a selected card outside its deck',
      { secondaries: [{ key: 'b', name: 'Bring It Down' }], secondaryDeck: [behind] },
      'a selected secondary is not in the deck',
    ],
  ])('refuses prep attached with a roster that has %s', (_title, cards, message) => {
    const { kind: _kind, ...prep } = setPrep({ secondaryMode: 'tactical', ...cards })
    expect(validate(fold(), ALICE, { ...roster('Necrons'), prep })).toBe(message)
  })

  it('refuses to start a battle with only one seat filled', () => {
    const state = reduceBattle([ALICE], log([ALICE, roster('Practice army')]))

    expect(validate(state, ALICE, BEGIN)).toBe('waiting for an opponent')
  })

  it('resets a setup draft without deleting its history', () => {
    const state = fold(
      [ALICE, roster('Ultramarines')],
      [ALICE, { kind: 'set-deployment', patternId: 'sweeping-engagement' }],
      [ALICE, { kind: 'reset-setup' }],
    )

    expect(state.players.every((player) => player.roster === null)).toBe(true)
    expect(state.deploymentId).toBeNull()
  })

  it('keeps the configured format when setup is reset', () => {
    const state = fold(
      [
        ALICE,
        configureBattle({
          limit: 1000,
          missionPackId: 'chapter-approved',
          terrainLayoutId: 'layout-a',
          twistId: 'twist-a',
          clockLimitMinutes: 45,
        }),
      ],
      [ALICE, { kind: 'reset-setup' }],
    )

    expect(state.settings).toEqual({
      limit: 1000,
      missionPackId: 'chapter-approved',
      terrainLayoutId: null,
      twistId: null,
      teamBattle: false,
      playerCount: 2,
      clockLimitMinutes: 45,
    })
  })

  it('clears deployment and terrain when a setup roster changes', () => {
    const state = fold(
      [ALICE, { kind: 'set-deployment', patternId: 'tipping-point' }],
      [ALICE, configureBattle({ terrainLayoutId: 'layout-a' })],
      [ALICE, roster('Ultramarines')],
    )

    expect(state).toMatchObject({ deploymentId: null, settings: { terrainLayoutId: null } })
  })

  describe('replacing a roster once cards are chosen', () => {
    const old = setPrep({
      stratagems: [{ key: 'old', name: 'Old Order', cp: 1, limit: 'turn' }],
      secondaries: [{ key: 'old-card', name: 'Old Card' }],
    })
    const replacedBy = (replacement: Command) => fold(...started(), [ALICE, old], [ALICE, replacement]).players[0]

    it('reconciles saved prep', () => {
      const { kind: _kind, ...prep } = setPrep({
        stratagems: [{ key: 'new', name: 'New Order', cp: 1, limit: 'turn' }],
        secondaries: [{ key: 'new-card', name: 'New Card' }],
      })
      expect(replacedBy({ ...roster('Corrected roster'), prep })).toMatchObject({
        stratagems: [{ key: 'new' }],
        secondaries: [{ key: 'new-card' }],
      })
    })

    it('keeps prep when replaying a legacy replacement without prep data', () => {
      expect(replacedBy(roster('Legacy corrected roster'))).toMatchObject({
        stratagems: [{ key: 'old' }],
        secondaries: [{ key: 'old-card' }],
      })
    })
  })
})

describe('refusal codes', () => {
  it('names an outsider refusal with a stable code beside its message', () => {
    const state = fold(...started())
    expect(commandRefusal(state, CAROL, advance())).toEqual({ code: 'not-seated', message: 'you are not in this battle' })
  })

  it('gives the same code to every command refused for a battle that is not running', () => {
    const state = reduceBattle(PLAYERS, [])
    const codes = [advance(), { kind: 'adjust-cp', delta: 1 } as Command, { kind: 'pause-clock' } as Command].map(
      (command) => commandRefusal(state, ALICE, command)?.code,
    )
    expect(codes).toEqual(['battle-not-running', 'battle-not-running', 'battle-not-running'])
  })

  it('answers no refusal for a legal command', () => {
    expect(commandRefusal(fold(...started()), ALICE, advance())).toBeNull()
  })
})

describe('group battles', () => {
  const group: Command = { kind: 'set-battle-group', groupId: 'group' }
  const configure = (manual: boolean): Command => configureBattle({ manual })

  it('refuses a group once the battle has started', () => {
    expect(commandRefusal(fold(...started()), ALICE, group)?.code).toBe('battle-started')
  })

  it('refuses a group for a battle with a guest', () => {
    expect(commandRefusal(reduceBattle([ALICE, guestSeatId('battle', 1)], []), ALICE, group)?.code).toBe('group-ineligible')
  })

  it('refuses a group for a sealed event battle', () => {
    const state = fold([ALICE, { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' }])
    expect(commandRefusal(state, ALICE, group)?.code).toBe('group-ineligible')
  })

  it('refuses a group for a manually tracked battle', () => {
    expect(commandRefusal(fold([ALICE, configure(true)]), ALICE, group)?.code).toBe('group-ineligible')
  })

  it('keeps a group battle on missions and scoring', () => {
    expect(commandRefusal(fold([ALICE, group]), ALICE, configure(true))?.code).toBe('group-ineligible')
  })

  it('forgets the group when its choice is undone', () => {
    expect(fold([ALICE, group], [ALICE, { kind: 'undo', target: 1 }]).groupId).toBeNull()
  })
})

describe('refereed battles', () => {
  const group: Command = { kind: 'set-battle-group', groupId: 'group' }
  const appoint: Command = { kind: 'appoint-referee', refereeId: CAROL }
  const refereed = (...after: [string, Command][]) => fold([ALICE, group], [ALICE, appoint], ...after)

  it('lets the referee act from the seat that opened the battle', () => {
    const state = refereed()
    expect([actingSeat(state, CAROL), actingSeat(state, BOB), actingSeat(state, 'stranger')]).toEqual([ALICE, BOB, null])
  })

  it('records commands the referee sends for the other army as that army’s', () => {
    const state = refereed([ALICE, roster('Ultramarines')], [ALICE, { ...roster('Death Guard'), playerId: BOB }])
    expect(state.players.map((player) => player.roster?.name)).toEqual(['Ultramarines', 'Death Guard'])
  })

  it('keeps its referee through an undo', () => {
    expect(commandRefusal(refereed(), ALICE, { kind: 'undo', target: 2 })?.code).toBe('nothing-to-undo')
  })

  it('refuses a second referee', () => {
    expect(commandRefusal(refereed(), ALICE, { kind: 'appoint-referee', refereeId: 'dave' })?.code).toBe('referee-appointed')
  })

  it('refuses a referee who plays in the battle', () => {
    expect(commandRefusal(fold([ALICE, group]), ALICE, { kind: 'appoint-referee', refereeId: BOB })?.code).toBe('referee-seated')
  })

  it('refuses a referee outside a group game', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, []), ALICE, appoint)?.code).toBe('group-ineligible')
  })

  it.each([null, 'other-group'])('keeps a refereed game on its group rather than moving it to %s', (groupId) => {
    expect(commandRefusal(refereed(), BOB, { kind: 'set-battle-group', groupId })?.code).toBe('referee-group-locked')
  })

  it('refuses a referee once the battle has started', () => {
    expect(commandRefusal(fold([ALICE, group], ...started()), ALICE, appoint)?.code).toBe('battle-started')
  })
})
