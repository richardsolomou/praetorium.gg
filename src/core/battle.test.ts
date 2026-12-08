import { describe, expect, it } from 'vitest'
import {
  borrowedDispositionError,
  type Command,
  commandRefusal,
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
  reduceBattle,
  sideDisposition,
  sideWarlord,
  sideDispositionChoices,
  validate,
  actingSeat,
} from './battle'
import { battleView } from './battleView'
import { guestSeatId } from './newBattle'
import { ALICE, BOB, CAROL, NAMES, PLAYERS, advance, builtRoster, factionOnly, log, roster, started } from './battle.fixtures'

describe('setup', () => {
  const fourSeatState = (sides: number[], rosterLimits: number[] = [1_000, 1_000, 1_000, 1_000], nextLimit?: number) => {
    const ids = [ALICE, BOB, CAROL, 'dave']
    const configured: Command = {
      kind: 'configure-battle',
      limit: 2_000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      playerCount: 4,
      clockLimitMinutes: null,
    }
    // Saved lists, which a team battle needs: a faction-only army has no saved ID.
    const list = (playerId: string, limit: number): Command => ({
      kind: 'attach-roster',
      playerId,
      roster: {
        id: `${playerId}-list`,
        name: `${playerId} army`,
        text: 'units',
        built: { catalogueId: 'cat', revision: 'rev', limit, detachment: null, disposition: null, units: [] },
      },
    })
    return reduceBattle(
      ids,
      log(
        [ALICE, configured],
        ...ids.map((id, index) => [ALICE, list(id, rosterLimits[index]!)] as [string, Command]),
        ...(nextLimit === undefined ? [] : ([[ALICE, { ...configured, limit: nextLimit }]] as [string, Command][])),
      ),
      sides,
    )
  }

  it('requires two armies on each side of a four-seat battle and half-size rosters', () => {
    const state = fourSeatState([0, 0, 1, 1])

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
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
    const configured: Command = {
      kind: 'configure-battle',
      limit: 2_000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      clockLimitMinutes: null,
    }
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, configured],
        [ALICE, builtRoster('Strike Force', ['Intercessors'])],
        [BOB, roster('Imported army')],
        [ALICE, { ...configured, limit: 1_000 }],
      ),
    )

    expect(state.players.map((player) => player.roster?.name ?? null)).toEqual([null, 'Imported army'])
  })

  it('refuses a four-seat battle seated three against one', () => {
    const state = fourSeatState([0, 0, 0, 1])

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('players must be seated on two valid sides')
  })

  it('refuses to configure fewer seats than are already occupied', () => {
    const state = reduceBattle([ALICE, BOB, CAROL, 'dave'], log(), [0, 0, 1, 1])

    expect(
      validate(state, ALICE, {
        kind: 'configure-battle',
        limit: 2_000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        teamBattle: true,
        playerCount: 3,
        clockLimitMinutes: null,
      }),
    ).toBe('choose enough seats for every player')
  })

  it('refuses to begin when four occupied seats are configured for three players', () => {
    const state = fourSeatState([0, 0, 1, 1])
    state.settings.playerCount = 3

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('too many players are seated')
  })

  it('refuses a three-seat battle unless its sides contain one and two players', () => {
    const state = reduceBattle([ALICE, BOB, CAROL], log(), [0, 1, 2])
    state.settings = { ...state.settings, teamBattle: true, playerCount: 3 }

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('players must be seated on two valid sides')
  })

  it('refuses allies whose lists are saved to different points totals', () => {
    const state = fourSeatState([0, 0, 1, 1], [1_000, 1_000, 1_000, 2_000])

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('allies bring lists saved to the same points total')
  })

  it('keeps a legacy team-battle command at three seats', () => {
    const state = reduceBattle(
      [ALICE, BOB, CAROL],
      log([
        ALICE,
        {
          kind: 'configure-battle',
          limit: 2_000,
          missionPackId: null,
          terrainLayoutId: null,
          twistId: null,
          teamBattle: true,
          clockLimitMinutes: null,
        },
      ]),
      [0, 1, 1],
    )

    expect(state.settings.playerCount).toBe(3)
  })
  const sealedEventBattle = () =>
    reduceBattle(
      PLAYERS,
      log(
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: 2000,
            missionPackId: null,
            terrainLayoutId: null,
            twistId: null,
            clockLimitMinutes: null,
          },
        ],
        [ALICE, builtRoster('Alice army', ['Intercessors'])],
        [BOB, builtRoster('Bob army', ['Plague Marines'])],
        [ALICE, { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' }],
      ),
    )

  it('shares the sealed event that sealed the battle rosters', () => {
    expect(battleView({ token: 'sealed-event-battle' }, NAMES, sealedEventBattle(), ALICE).sealedEventToken).toBe('tournament')
  })

  it.each<[string, Command]>([
    ['replace a sealed roster', builtRoster('Replacement', ['Terminators'])],
    ['remove a sealed roster', { kind: 'detach-roster' }],
    ['reset sealed rosters', { kind: 'reset-setup' }],
  ])('refuses to %s', (_action, command) => {
    expect(validate(sealedEventBattle(), ALICE, command)).toBe('these rosters are sealed')
  })

  it('refuses to change a sealed battle size', () => {
    expect(
      validate(sealedEventBattle(), ALICE, {
        kind: 'configure-battle',
        limit: 1000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
      }),
    ).toBe('this battle’s size is sealed')
  })

  it('refuses to add another side to a sealed battle', () => {
    expect(
      validate(sealedEventBattle(), ALICE, {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        teamBattle: true,
        clockLimitMinutes: null,
      }),
    ).toBe('this battle’s sides are sealed')
  })

  it('shares the current setup section with every player', () => {
    const state = reduceBattle(PLAYERS, log([BOB, { kind: 'set-setup-step', step: 2 }]))

    expect(battleView({ token: 'shared-step' }, NAMES, state, ALICE).setupStep).toBe(2)
  })

  it('ticks setup sections independently and clears one without the others', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [BOB, { kind: 'set-setup-checked', step: 6, checked: true }],
        [ALICE, { kind: 'set-setup-checked', step: 2, checked: true }],
        [BOB, { kind: 'set-setup-checked', step: 6, checked: false }],
      ),
    )

    expect(battleView({ token: 'shared-checks' }, NAMES, state, ALICE).setupChecked).toEqual([2])
  })

  it('records deployment order before the first-turn roll-off', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, roster('Alice army')],
        [BOB, roster('Bob army')],
        [BOB, { kind: 'set-attacker', attackerId: BOB }],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ),
    )

    expect(state).toMatchObject({ attackerId: BOB, firstPlayerId: ALICE, activePlayerId: ALICE })
  })

  it('clears deployment order when setup is reset', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, { kind: 'set-attacker', attackerId: BOB }], [ALICE, { kind: 'reset-setup' }]))
    expect(state.attackerId).toBeNull()
  })

  it('shares the first-turn roll-off with every device before the battle begins', () => {
    const state = reduceBattle(PLAYERS, log([BOB, { kind: 'set-first-turn', firstPlayerId: BOB }]))

    // Recorded a section before the battle starts, so the seat that presses start is
    // not necessarily the seat that watched the dice.
    expect(battleView({ token: 'roll-off' }, NAMES, state, ALICE).firstPlayerId).toBe(BOB)
    expect(state.status).toBe('setup')
  })

  it('clears the first-turn roll-off when setup is reset', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, { kind: 'set-first-turn', firstPlayerId: BOB }], [ALICE, { kind: 'reset-setup' }]))
    expect(state.firstPlayerId).toBeNull()
  })

  it('rejects a first turn for someone who is not seated', () => {
    expect(validate(reduceBattle(PLAYERS, log()), ALICE, { kind: 'set-first-turn', firstPlayerId: CAROL })).toBe(
      'that player is not in this battle',
    )
  })

  it('takes an army back off the table', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, builtRoster('Alice army', ['Bloat-drone'])], [ALICE, { kind: 'detach-roster' }]))

    expect(state.players[0]).toMatchObject({ roster: null, units: [] })
    // Nothing may be started without it, which is the point of being able to take it back.
    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('both armies need a list')
  })

  // The creator fielded a faction-only army while the other place was one they played; then the table grew into a team
  // battle, or the place went back to the link and an account joined, each newcomer bringing a saved list.
  const savedList = (playerId: string): Command => ({
    kind: 'attach-roster',
    playerId,
    roster: {
      id: `${playerId}-list`,
      name: `${playerId} army`,
      text: 'units',
      built: { catalogueId: 'cat', revision: 'rev', limit: 2_000, detachment: null, disposition: null, units: [] },
    },
  })

  it('refuses to begin a team battle while the creator still holds a faction-only army', () => {
    const ids = [ALICE, BOB, CAROL, 'dave']
    const team = reduceBattle(
      ids,
      log(
        [ALICE, factionOnly('Orks')],
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: 2_000,
            missionPackId: null,
            terrainLayoutId: null,
            twistId: null,
            teamBattle: true,
            playerCount: 4,
            clockLimitMinutes: null,
          },
        ],
        ...[BOB, CAROL, 'dave'].map((id) => [id, savedList(id)] as [string, Command]),
      ),
      [0, 0, 1, 1],
    )
    expect(validate(team, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('every army in a team battle needs a list')
  })

  it('refuses to begin a duel between accounts while the creator still holds a faction-only army', () => {
    const accounts = reduceBattle(PLAYERS, log([ALICE, factionOnly('Orks')], [BOB, savedList(BOB)]))
    expect(validate(accounts, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('choose a saved list for this battle')
  })

  it('never refuses a sealed event’s list with no units, which sealing strips of its saved ID', () => {
    const sealedList = (playerId: string): Command => {
      const { id: _savedId, ...sealedRoster } = (savedList(playerId) as Extract<Command, { kind: 'attach-roster' }>).roster
      return { kind: 'attach-roster', playerId, roster: sealedRoster }
    }
    const sealed = reduceBattle(
      PLAYERS,
      log(
        [ALICE, sealedList(ALICE)],
        [BOB, sealedList(BOB)],
        [ALICE, { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' }],
      ),
    )
    expect(validate(sealed, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
  })

  it('refuses a faction-only army for a table that no longer takes one, where the append checks the live seats', () => {
    // The practice place went back to the link in another tab while the army was on its way.
    const draft = reduceBattle([ALICE], log())
    const practice = reduceBattle(PLAYERS, log(), undefined, [BOB])
    expect([draft, practice].map((state) => validate(state, ALICE, factionOnly('Orks')))).toEqual([
      'choose a saved list for this battle',
      null,
    ])
  })

  it('refuses to take back a seat that has no army', () => {
    expect(validate(reduceBattle(PLAYERS, log()), ALICE, { kind: 'detach-roster' })).toBe('that seat has no army')
  })

  it('rejects an attacker who is not seated', () => {
    expect(validate(reduceBattle(PLAYERS, log()), ALICE, { kind: 'set-attacker', attackerId: CAROL })).toBe(
      'that attacker is not in this battle',
    )
  })

  it('lets allies share one turn in a 2v1 battle', () => {
    const configure: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    const state = reduceBattle(
      [ALICE, BOB, CAROL],
      log(
        [ALICE, configure],
        [ALICE, roster('Knights')],
        [BOB, roster('Marines')],
        [CAROL, roster('Guard')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: BOB }],
      ),
      [0, 1, 1],
    )

    expect(validate(state, CAROL, advance())).toBeNull()
  })

  /**
   * A side of allies fields one army between them, so the pack's 10 VP is the side's
   * and not each list's — and an unpainted half costs the side all of it.
   */
  it('pays an allied side one battle-ready bonus, and only when both armies earn it', () => {
    const teamBattle: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    const seats = [ALICE, BOB, CAROL]
    const sideOfEach = [0, 1, 1]
    const both = log(
      [ALICE, teamBattle],
      [ALICE, roster('Knights')],
      [BOB, roster('Marines')],
      [CAROL, roster('Guard')],
      [BOB, { kind: 'set-painted', painted: true }],
      [CAROL, { kind: 'set-painted', painted: true }],
    )
    const one = [...both, { seq: both.length + 1, by: CAROL, at: both.length, command: { kind: 'set-painted', painted: false } as Command }]

    const paid = battleView({ token: 'painted' }, NAMES, reduceBattle(seats, both, sideOfEach), BOB)
    const short = battleView({ token: 'painted' }, NAMES, reduceBattle(seats, one, sideOfEach), BOB)

    expect(paid.players.filter((player) => player.side === 1).map((player) => player.paintedPoints)).toEqual([10, 10])
    expect(short.players.filter((player) => player.side === 1).map((player) => player.paintedPoints)).toEqual([0, 0])
  })

  describe('the Warlord a side of allies fields', () => {
    const teamBattle: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    const army = (name: string, limit: number): Command => ({
      kind: 'attach-roster',
      roster: {
        name,
        text: name,
        built: {
          catalogueId: 'cat',
          revision: 'rev',
          limit,
          detachment: null,
          disposition: null,
          units: [{ key: `${name}-lord`, name: `${name} Lord`, points: 100, models: 1, warlord: true }],
        },
      },
    })
    const seats = [ALICE, BOB, CAROL]
    const sideOfEach = [0, 1, 1]
    const seated = log([ALICE, teamBattle], [ALICE, army('Knights', 2000)], [BOB, army('Marines', 1000)], [CAROL, army('Guard', 1000)])
    const undecided = reduceBattle(seats, seated, sideOfEach)
    const chosen = (by: string, playerId: string) =>
      reduceBattle(
        seats,
        [...seated, { seq: seated.length + 1, by, at: 4, command: { kind: 'set-side-warlord', side: 1, playerId } }],
        sideOfEach,
      )

    it('is owed by allies whose lists each name one', () => {
      expect(sideWarlord(undecided, 1)).toBeNull()
    })

    it('is the lone army’s own across the table', () => {
      expect(sideWarlord(undecided, 0)).toBe(ALICE)
    })

    it('is the ally the side names', () => {
      expect(sideWarlord(chosen(BOB, CAROL), 1)).toBe(CAROL)
    })

    it('refuses an army from the other side', () => {
      expect(validate(undecided, BOB, { kind: 'set-side-warlord', side: 1, playerId: ALICE })).toBe(
        'that army is not on this side or names no Warlord',
      )
    })

    it('holds the battle until allies have chosen', () => {
      expect(validate(undecided, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe(
        'each side of allies must choose whose Warlord leads it',
      )
    })

    it('lets the battle begin once chosen', () => {
      expect(validate(chosen(CAROL, BOB), ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
    })

    it('is asked again when the chosen army leaves the table', () => {
      const left = [
        ...seated,
        { seq: seated.length + 1, by: BOB, at: 4, command: { kind: 'set-side-warlord', side: 1, playerId: CAROL } as Command },
      ]
      const gone = reduceBattle(
        seats,
        [...left, { seq: left.length + 1, by: CAROL, at: 5, command: { kind: 'detach-roster' } }],
        sideOfEach,
      )
      expect(gone.sideWarlords).toEqual({})
    })
  })

  /**
   * A side fields one army between them, so it plays one Force Disposition. Two allies
   * who wrote down different cards are asked which; nothing picks one for them.
   */
  it('asks an allied side which force disposition it plays, and refuses one nobody brought', () => {
    const teamBattle: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    // The solo side brings the whole battle size; the allied pair splits it.
    const army = (name: string, disposition: string, limit: number): Command => ({
      kind: 'attach-roster',
      roster: {
        id: name,
        name,
        text: name,
        built: { catalogueId: 'cat', revision: 'rev', limit, detachment: null, disposition, units: [] },
      },
    })
    const seats = [ALICE, BOB, CAROL]
    const sideOfEach = [0, 1, 1]
    const disagreeing = log(
      [ALICE, teamBattle],
      [ALICE, army('Knights', 'take-and-hold', 2000)],
      [BOB, army('Marines', 'recon', 1000)],
      [CAROL, army('Guard', 'purge-the-foe', 1000)],
    )

    const undecided = reduceBattle(seats, disagreeing, sideOfEach)
    expect(sideDisposition(undecided, 1)).toBeNull()
    expect(sideDispositionChoices(undecided, 1)).toEqual(['recon', 'purge-the-foe'])
    // The side across the table brought one card, so there is nothing to settle there.
    expect(sideDisposition(undecided, 0)).toBe('take-and-hold')
    expect(validate(undecided, BOB, { kind: 'set-side-disposition', side: 1, disposition: 'take-and-hold' })).toBe(
      'that force disposition is not one this side brought',
    )

    const settled = reduceBattle(
      seats,
      [
        ...disagreeing,
        { seq: disagreeing.length + 1, by: CAROL, at: 4, command: { kind: 'set-side-disposition', side: 1, disposition: 'purge-the-foe' } },
      ],
      sideOfEach,
    )
    expect(sideDisposition(settled, 1)).toBe('purge-the-foe')
    expect(battleView({ token: 'disposition' }, NAMES, settled, BOB).players[1]?.disposition).toBe('purge-the-foe')

    // Nothing starts on an unanswered question, because the answer decides the mission.
    expect(validate(undecided, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe(
      'each side must choose the force disposition it plays',
    )
    expect(validate(settled, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()

    // A battle begun before the question was asked keeps the card it was being played
    // on, rather than losing its mission and every cap with it.
    const begun = reduceBattle(
      seats,
      [...disagreeing, { seq: disagreeing.length + 1, by: ALICE, at: 4, command: { kind: 'begin-battle', firstPlayerId: ALICE } }],
      sideOfEach,
    )
    expect(begun.status).toBe('playing')
    expect(sideDisposition(begun, 1)).toBe('recon')
  })

  describe('cards a side may play', () => {
    const teamBattle: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    const army = (name: string, disposition: string | null, dispositions: string[], limit: number): Command => ({
      kind: 'attach-roster',
      roster: {
        name,
        text: name,
        built: { catalogueId: 'cat', revision: 'rev', limit, detachment: null, disposition, dispositions, units: [] },
      },
    })
    const seats = [ALICE, BOB, CAROL]
    const sideOfEach = [0, 1, 1]
    const table = (bob: Command, carol: Command) =>
      log(
        [ALICE, teamBattle],
        [ALICE, army('Necrons', 'take-and-hold', ['take-and-hold', 'priority-assets'], 2000)],
        [BOB, bob],
        [CAROL, carol],
      )
    const then = (entries: ReturnType<typeof log>, by: string, command: Command) => [
      ...entries,
      { seq: entries.length + 1, by, at: entries.length, command },
    ]

    it('offers allies every card either list’s detachments offered', () => {
      const state = reduceBattle(
        seats,
        table(army('Marines', 'recon', ['recon', 'take-and-hold'], 1000), army('Guard', 'purge-the-foe', ['purge-the-foe'], 1000)),
        sideOfEach,
      )
      expect(sideDispositionChoices(state, 1)).toEqual(['recon', 'take-and-hold', 'purge-the-foe'])
    })

    it('accepts an offered card neither ally chose', () => {
      const entries = table(
        army('Marines', 'recon', ['recon', 'take-and-hold'], 1000),
        army('Guard', 'purge-the-foe', ['purge-the-foe'], 1000),
      )
      expect(
        validate(reduceBattle(seats, entries, sideOfEach), BOB, { kind: 'set-side-disposition', side: 1, disposition: 'take-and-hold' }),
      ).toBeNull()
    })

    it('lets a lone army play any card its list offers', () => {
      const entries = table(army('Marines', 'recon', ['recon'], 1000), army('Guard', 'recon', ['recon'], 1000))
      expect(
        validate(reduceBattle(seats, entries, sideOfEach), ALICE, {
          kind: 'set-side-disposition',
          side: 0,
          disposition: 'priority-assets',
        }),
      ).toBeNull()
    })

    it('keeps a lone army sealed for an event on the card it sealed', () => {
      const entries = then(table(army('Marines', 'recon', ['recon'], 1000), army('Guard', 'recon', ['recon'], 1000)), ALICE, {
        kind: 'lock-sealed-event-rosters',
        sealedEventToken: 'tournament',
        eventToken: 'event',
      })
      expect(
        validate(reduceBattle(seats, entries, sideOfEach), ALICE, {
          kind: 'set-side-disposition',
          side: 0,
          disposition: 'priority-assets',
        }),
      ).toBe('that force disposition is not one this side brought')
    })

    it('asks a lone army whose list names no card which one it plays before the battle starts', () => {
      const entries = log(
        [ALICE, teamBattle],
        [ALICE, army('Necrons', null, ['take-and-hold', 'priority-assets'], 2000)],
        [BOB, army('Marines', 'recon', ['recon'], 1000)],
        [CAROL, army('Guard', 'recon', ['recon'], 1000)],
      )
      expect(validate(reduceBattle(seats, entries, sideOfEach), ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe(
        'each side must choose the force disposition it plays',
      )
    })

    it('plays the card allies agree on until they pick another they were offered', () => {
      const entries = table(army('Marines', 'recon', ['recon', 'take-and-hold'], 1000), army('Guard', 'recon', ['recon'], 1000))
      expect(sideDisposition(reduceBattle(seats, entries, sideOfEach), 1)).toBe('recon')
      expect(
        sideDisposition(
          reduceBattle(seats, then(entries, BOB, { kind: 'set-side-disposition', side: 1, disposition: 'take-and-hold' }), sideOfEach),
          1,
        ),
      ).toBe('take-and-hold')
    })

    describe('sealed by a sealed event lock', () => {
      const entries = table(
        army('Marines', 'recon', ['recon', 'take-and-hold'], 1000),
        army('Guard', 'purge-the-foe', ['purge-the-foe'], 1000),
      )
      const lock = (dispositions?: { side: number; disposition: string }[]): Command => ({
        kind: 'lock-sealed-event-rosters',
        sealedEventToken: 'tournament',
        eventToken: 'event',
        ...(dispositions ? { dispositions } : {}),
      })
      const sealed = reduceBattle(seats, then(entries, ALICE, lock([{ side: 1, disposition: 'take-and-hold' }])), sideOfEach)

      it('plays the sealed card', () => {
        expect(sideDisposition(sealed, 1)).toBe('take-and-hold')
      })

      it('refuses changing the sealed card in setup', () => {
        expect(validate(sealed, CAROL, { kind: 'set-side-disposition', side: 1, disposition: 'purge-the-foe' })).toBe(
          'each side’s force disposition is sealed',
        )
      })

      it('stops asking the side to choose', () => {
        expect(battleView({ token: 'sealed' }, NAMES, sealed, BOB).players[1]?.dispositionChoices).toEqual([])
      })

      it('refuses sealing a card the side was not offered', () => {
        expect(validate(reduceBattle(seats, entries, sideOfEach), ALICE, lock([{ side: 1, disposition: 'priority-assets' }]))).toBe(
          'that force disposition is not one this side brought',
        )
      })

      it('leaves an older event’s lock to the setup choice', () => {
        const unsealed = reduceBattle(seats, then(entries, ALICE, lock()), sideOfEach)
        expect(validate(unsealed, CAROL, { kind: 'set-side-disposition', side: 1, disposition: 'purge-the-foe' })).toBeNull()
      })
    })
  })

  it('shares allied command points while keeping their rosters separate', () => {
    const configure: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    const state = reduceBattle(
      [ALICE, BOB, CAROL],
      log(
        [ALICE, configure],
        [ALICE, roster('Knights')],
        [BOB, roster('Marines')],
        [CAROL, roster('Guard')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: BOB }],
        [CAROL, { kind: 'adjust-cp', delta: 1 }],
      ),
      [0, 1, 1],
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

  it('lets a King of the Colosseum roster borrow a disposition its leftover points cover', () => {
    expect(borrowedDispositionError(600, ['kotc-borrowed-disposition'], { points: 1 }, { points: 2 })).toBeNull()
  })

  it('refuses a borrowed disposition the roster cannot pay for', () => {
    expect(borrowedDispositionError(600, ['kotc-borrowed-disposition'], { points: 2 }, { points: 2 })).toBe(
      'This combination costs 4 DP; the borrowed disposition rule allows 3 DP.',
    )
  })

  it('refuses a borrowed disposition the catalogue cannot price', () => {
    expect(borrowedDispositionError(600, ['kotc-borrowed-disposition'], { points: null }, { points: 2 })).toBe(
      'One of these detachments has no points value, so the borrowed disposition cannot be paid for.',
    )
  })

  it('offers the borrowed disposition optional rule only at King of the Colosseum', () => {
    expect(borrowedDispositionError(2000, ['kotc-borrowed-disposition'], { points: 1 }, { points: 1 })).toBe(
      'Only a King of the Colosseum roster may borrow another detachment\u2019s Force Disposition.',
    )
  })

  it('charges nothing to a roster that borrows no disposition', () => {
    expect(borrowedDispositionError(600, ['kotc-borrowed-disposition'], { points: 3 }, null)).toBeNull()
  })

  it('refuses a borrow the roster never picked the optional rule for', () => {
    expect(borrowedDispositionError(600, [], { points: 1 }, { points: 1 })).toBe(
      'This roster is not playing the borrowed disposition optional rule.',
    )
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
    ])
    expect(formatRules(2000).map((rule) => rule.id)).toEqual(['points-limit', 'detachment-points', 'warlord'])
    expect(formatRules(3000).map((rule) => rule.id)).toEqual(['points-limit', 'detachment-points', 'warlord'])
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
      'Exactly one Character unit is named as the Warlord',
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
    expect(reduceBattle(PLAYERS, log()).activePlayerId).toBeNull()
  })

  it('refuses to begin until both armies have a list', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, roster('Ultramarines')]))
    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('both armies need a list')
  })

  it('allows correcting a list once the battle has begun', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, BOB, roster('Death Guard'))).toBeNull()
  })

  it('refuses a change of cards once the battle has begun', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    const prep: Command = { kind: 'set-prep', stratagems: [], secondaries: [], primary: null, secondaryMode: 'fixed' }
    expect(validate(state, ALICE, prep)).toBe('cards are settled before the battle begins')
  })

  it('refuses duplicate selected secondaries', () => {
    const state = reduceBattle(PLAYERS, log())
    const secondary = { key: 'secondary', name: 'Behind Enemy Lines' }
    const prep: Command = {
      kind: 'set-prep',
      stratagems: [],
      secondaries: [secondary, secondary],
      primary: null,
      secondaryMode: 'fixed',
    }

    expect(validate(state, ALICE, prep)).toBe('the selected secondaries contain duplicates')
  })

  it('lets either player settle the opposing side cards during setup', () => {
    const command: Command = {
      kind: 'set-prep',
      playerId: BOB,
      stratagems: [],
      secondaries: [{ key: 'secondary', name: 'Behind Enemy Lines' }],
      primary: null,
      secondaryMode: 'fixed',
    }
    const state = reduceBattle(PLAYERS, log())

    expect(validate(state, ALICE, command)).toBeNull()
    expect(reduceBattle(PLAYERS, log([ALICE, command])).players[1]?.secondaries).toEqual(command.secondaries)
  })

  it('allows a missing tactical deck to be restored after the battle begins', () => {
    const stratagem = { key: 'reroll', name: 'Command Re-roll', cp: 1, limit: 'phase' as const }
    const repair: Command = {
      kind: 'set-prep',
      stratagems: [stratagem],
      secondaries: [],
      secondaryDeck: [{ key: 'a', name: 'Behind Enemy Lines' }],
      primary: { key: 'primary', name: 'Battlefield Dominance' },
      secondaryMode: 'tactical',
    }
    const prep: Command = { ...repair, secondaryDeck: undefined }
    const history: [string, Command][] = [
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, prep],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ]
    const missing = reduceBattle(PLAYERS, log(...history))
    const restored = reduceBattle(PLAYERS, log(...history, [ALICE, repair]))

    expect(validate(missing, ALICE, repair)).toBeNull()
    expect(validate(missing, ALICE, { ...repair, stratagems: [] })).toBe('cards are settled before the battle begins')
    expect(restored.players[0]?.stratagems).toEqual([stratagem])
    expect(validate(restored, ALICE, repair)).toBe('cards are settled before the battle begins')
  })

  it('restores a legacy fixed deck without changing the selected cards', () => {
    const selected = { key: 'a', name: 'Behind Enemy Lines' }
    const secret = { key: 'b', name: 'Assassination' }
    const primary = { key: 'primary', name: 'Battlefield Dominance' }
    const fixedPrep: Command = {
      kind: 'set-prep',
      stratagems: [],
      secondaries: [selected],
      primary: null,
      secondaryMode: 'fixed',
    }
    const history: [string, Command][] = [
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, fixedPrep],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ]
    const missing = reduceBattle(PLAYERS, log(...history))
    const repair: Command = { ...fixedPrep, primary, secondaryDeck: [selected, secret] }

    expect(validate(missing, ALICE, fixedPrep)).toBe('cards are settled before the battle begins')
    expect(validate(missing, ALICE, repair)).toBeNull()
    const restored = reduceBattle(PLAYERS, log(...history, [ALICE, repair]))
    expect(battleView({ token: 'abc' }, NAMES, restored, ALICE).players[0]?.remainingSecondaries).toEqual([secret])
    expect(restored.players[0]?.primaryCard).toEqual(primary)
    expect(validate(missing, ALICE, { ...repair, secondaries: [secret] })).toBe('cards are settled before the battle begins')
  })

  it('refuses cards carried in with a replacement list', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    const command: Command = {
      kind: 'attach-roster',
      roster: { name: 'Death Guard', text: '10 Plague Marines' },
      prep: { stratagems: [], secondaries: [], primary: null, secondaryMode: 'fixed' },
    }
    expect(validate(state, BOB, command)).toBe('cards are settled before the battle begins')
  })

  it('keeps legacy logs with a non-default roster size startable', () => {
    const alice = builtRoster('Incursion army', ['Intercessors'])
    if (alice.kind !== 'attach-roster' || !alice.roster.built) throw new Error('expected a built roster')
    alice.roster.built.limit = 1000
    const state = reduceBattle(PLAYERS, log([ALICE, alice], [BOB, roster('Death Guard')]))
    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
  })

  it('dates a list by when the battle took it, which the list itself never claims', () => {
    const entries = log([ALICE, { kind: 'attach-roster', roster: { name: 'Hosts', text: '10 Intercessors', fieldedAt: 99 } }])
    expect(reduceBattle(PLAYERS, [{ ...entries[0]!, at: 1_234 }]).players[0]!.roster?.fieldedAt).toBe(1_234)
  })

  it('requires attached rosters to match an explicitly configured size', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: 1000,
            missionPackId: null,
            terrainLayoutId: null,
            twistId: null,
            clockLimitMinutes: null,
          },
        ],
        [ALICE, builtRoster('Strike force', ['Intercessors'])],
        [BOB, roster('Death Guard')],
      ),
    )
    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('every roster must match the battle size')
  })

  it('refuses a replacement roster at the wrong configured size', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: 1000,
            missionPackId: null,
            terrainLayoutId: null,
            twistId: null,
            clockLimitMinutes: null,
          },
        ],
        [ALICE, roster('Incursion army')],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ),
    )
    expect(validate(state, ALICE, builtRoster('Strike force', ['Intercessors']))).toBe('that roster does not match the battle size')
  })

  it('refuses multiple detachments over the battle-size allowance', () => {
    const command = builtRoster('Necrons', ['Immortals'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.detachments = [
      { name: 'Cryptek Conclave', points: 2 },
      { name: 'Hand of the Dynasty', points: 1 },
    ]
    command.roster.built.detachmentPointBudget = 2

    expect(validate(reduceBattle(PLAYERS, log()), ALICE, command)).toBe('invalid detachment combination')
  })

  it('attaches a list over the allowance whose owner waived detachment points', () => {
    const command = builtRoster('Necrons', ['Immortals'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.detachments = [
      { name: 'Cryptek Conclave', points: 2 },
      { name: 'Hand of the Dynasty', points: 1 },
    ]
    command.roster.built.detachmentPointBudget = 2
    command.roster.built.waivedRules = ['detachment-points']

    expect(validate(reduceBattle(PLAYERS, log()), ALICE, command)).toBeNull()
  })

  it('attaches a list with one detachment above the battle size’s allowance', () => {
    const command = builtRoster('Necrons', ['Immortals'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.detachments = [{ name: 'Hand of the Dynasty', points: 3 }]
    command.roster.built.detachmentPointBudget = 2

    expect(validate(reduceBattle(PLAYERS, log()), ALICE, command)).toBeNull()
  })

  it('validates tactical prep attached with a roster', () => {
    const command: Command = {
      kind: 'attach-roster',
      roster: { name: 'Necrons', text: '10 Immortals' },
      prep: { stratagems: [], secondaries: [], primary: null, secondaryMode: 'tactical' },
    }

    expect(validate(reduceBattle(PLAYERS, log()), ALICE, command)).toBe('choose a tactical secondary deck')
  })

  it('refuses duplicate cards in prep attached with a roster', () => {
    const card = { key: 'a', name: 'Behind Enemy Lines' }
    const command: Command = {
      kind: 'attach-roster',
      roster: { name: 'Necrons', text: '10 Immortals' },
      prep: { stratagems: [], secondaries: [card], secondaryDeck: [card, card], primary: null, secondaryMode: 'tactical' },
    }

    expect(validate(reduceBattle(PLAYERS, log()), ALICE, command)).toBe('the secondary deck contains duplicates')
  })

  it('refuses selected cards outside prep attached with a roster', () => {
    const command: Command = {
      kind: 'attach-roster',
      roster: { name: 'Necrons', text: '10 Immortals' },
      prep: {
        stratagems: [],
        secondaries: [{ key: 'b', name: 'Bring It Down' }],
        secondaryDeck: [{ key: 'a', name: 'Behind Enemy Lines' }],
        primary: null,
        secondaryMode: 'tactical',
      },
    }

    expect(validate(reduceBattle(PLAYERS, log()), ALICE, command)).toBe('a selected secondary is not in the deck')
  })

  it('refuses to start a battle with only one seat filled', () => {
    const state = reduceBattle([ALICE], log([ALICE, roster('Practice army')]))

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('waiting for an opponent')
  })

  it('resets a setup draft without deleting its history', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, roster('Ultramarines')],
        [ALICE, { kind: 'set-deployment', patternId: 'sweeping-engagement' }],
        [ALICE, { kind: 'reset-setup' }],
      ),
    )

    expect(state.players.every((player) => player.roster === null)).toBe(true)
    expect(state.deploymentId).toBeNull()
  })

  it('keeps the configured format when setup is reset', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: 1000,
            missionPackId: 'chapter-approved',
            terrainLayoutId: 'layout-a',
            twistId: 'twist-a',
            clockLimitMinutes: 45,
          },
        ],
        [ALICE, { kind: 'reset-setup' }],
      ),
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
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, { kind: 'set-deployment', patternId: 'tipping-point' }],
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: 2000,
            missionPackId: null,
            terrainLayoutId: 'layout-a',
            twistId: null,
            clockLimitMinutes: null,
          },
        ],
        [ALICE, roster('Ultramarines')],
      ),
    )

    expect(state).toMatchObject({ deploymentId: null, settings: { terrainLayoutId: null } })
  })

  it('reconciles saved prep when a roster is replaced', () => {
    const replacement = roster('Corrected roster')
    if (replacement.kind !== 'attach-roster') throw new Error('expected an attached roster')
    replacement.prep = {
      stratagems: [{ key: 'new', name: 'New Order', cp: 1, limit: 'turn' }],
      secondaries: [{ key: 'new-card', name: 'New Card' }],
      primary: null,
      secondaryMode: 'fixed',
    }
    const state = reduceBattle(
      PLAYERS,
      log(
        ...started(),
        [
          ALICE,
          {
            kind: 'set-prep',
            stratagems: [{ key: 'old', name: 'Old Order', cp: 1, limit: 'turn' }],
            secondaries: [{ key: 'old-card', name: 'Old Card' }],
            primary: null,
            secondaryMode: 'fixed',
          },
        ],
        [ALICE, replacement],
      ),
    )

    expect(state.players[0]).toMatchObject({ stratagems: [{ key: 'new' }], secondaries: [{ key: 'new-card' }] })
  })

  it('keeps prep when replaying a legacy roster replacement without prep data', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        ...started(),
        [
          ALICE,
          {
            kind: 'set-prep',
            stratagems: [{ key: 'old', name: 'Old Order', cp: 1, limit: 'turn' }],
            secondaries: [{ key: 'old-card', name: 'Old Card' }],
            primary: null,
            secondaryMode: 'fixed',
          },
        ],
        [ALICE, roster('Legacy corrected roster')],
      ),
    )

    expect(state.players[0]).toMatchObject({ stratagems: [{ key: 'old' }], secondaries: [{ key: 'old-card' }] })
  })
})

describe('refusal codes', () => {
  it('names an outsider refusal with a stable code beside its message', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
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
    expect(commandRefusal(reduceBattle(PLAYERS, log(...started())), ALICE, advance())).toBeNull()
  })
})

describe('group battles', () => {
  const group: Command = { kind: 'set-battle-group', groupId: 'group' }
  const configure = (manual: boolean): Command => ({
    kind: 'configure-battle',
    limit: 2000,
    missionPackId: null,
    terrainLayoutId: null,
    twistId: null,
    clockLimitMinutes: null,
    manual,
  })

  it('refuses a group once the battle has started', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, log(...started())), ALICE, group)?.code).toBe('battle-started')
  })

  it('refuses a group for a battle with a guest', () => {
    expect(commandRefusal(reduceBattle([ALICE, guestSeatId('battle', 1)], []), ALICE, group)?.code).toBe('group-ineligible')
  })

  it('refuses a group for a sealed event battle', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' }]))
    expect(commandRefusal(state, ALICE, group)?.code).toBe('group-ineligible')
  })

  it('refuses a group for a manually tracked battle', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, log([ALICE, configure(true)])), ALICE, group)?.code).toBe('group-ineligible')
  })

  it('keeps a group battle on missions and scoring', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, log([ALICE, group])), ALICE, configure(true))?.code).toBe('group-ineligible')
  })

  it('forgets the group when its choice is undone', () => {
    expect(reduceBattle(PLAYERS, log([ALICE, group], [ALICE, { kind: 'undo', target: 1 }])).groupId).toBeNull()
  })
})

describe('refereed battles', () => {
  const group: Command = { kind: 'set-battle-group', groupId: 'group' }
  const appoint: Command = { kind: 'appoint-referee', refereeId: CAROL }
  const refereed = (...after: [string, Command][]) => reduceBattle(PLAYERS, log([ALICE, group], [ALICE, appoint], ...after))

  it('lets the referee act from the seat that opened the battle', () => {
    const state = refereed()
    expect([actingSeat(state, CAROL), actingSeat(state, BOB), actingSeat(state, 'stranger')]).toEqual([ALICE, BOB, null])
  })

  it('records commands the referee sends for the other army as that army’s', () => {
    const state = refereed([ALICE, roster('Ultramarines')], [ALICE, { ...roster('Death Guard'), playerId: BOB } as Command])
    expect(state.players.map((player) => player.roster?.name)).toEqual(['Ultramarines', 'Death Guard'])
  })

  it('keeps its referee through an undo', () => {
    expect(commandRefusal(refereed(), ALICE, { kind: 'undo', target: 2 })?.code).toBe('nothing-to-undo')
  })

  it('refuses a second referee', () => {
    expect(commandRefusal(refereed(), ALICE, { kind: 'appoint-referee', refereeId: 'dave' })?.code).toBe('referee-appointed')
  })

  it('refuses a referee who plays in the battle', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, log([ALICE, group])), ALICE, { kind: 'appoint-referee', refereeId: BOB })?.code).toBe(
      'referee-seated',
    )
  })

  it('refuses a referee outside a group game', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, []), ALICE, appoint)?.code).toBe('group-ineligible')
  })

  it.each([null, 'other-group'])('keeps a refereed game on its group rather than moving it to %s', (groupId) => {
    expect(commandRefusal(refereed(), BOB, { kind: 'set-battle-group', groupId })?.code).toBe('referee-group-locked')
  })

  it('refuses a referee once the battle has started', () => {
    expect(commandRefusal(reduceBattle(PLAYERS, log([ALICE, group], ...started())), ALICE, appoint)?.code).toBe('battle-started')
  })
})
