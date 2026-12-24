import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { writesPending } from '../../pendingWrites'

const submit = vi.hoisted(() => vi.fn())
const captureException = vi.hoisted(() => vi.fn())
const capture = vi.hoisted(() => vi.fn())
vi.mock('../../functions', () => ({ submit }))
vi.mock('../../nativeBridge', () => ({ requestNativeHaptic: () => {} }))
vi.mock('posthog-js', () => ({ posthog: { captureException, capture } }))
const device = vi.hoisted(() => ({
  savedBattleAt: vi.fn(),
  predictedBattle: vi.fn(),
  replayedBattle: vi.fn(),
  saveWaitingPress: vi.fn(),
  forgetWaitingPress: vi.fn(),
}))
vi.mock('../../offline/battleFunctions', () => device)

import { OfflineRefusal } from '../../offline/offlineRefusal'
import { confirmedSeq } from '../../battlePredictions'
import { battleQuery } from '../../queries'
import { afterFailedCommand, drainCommands, showPrediction } from './useCommand'

const queued = (basedOn: number, background = false) => ({ basedOn, background })
const begin = { command: { kind: 'begin-battle' } as never, basedOn: 0 }

const drain = (options: Partial<Parameters<typeof drainCommands>[0]> = {}) =>
  drainCommands({
    token: 'battle',
    queryClient: new QueryClient(),
    seen: { current: 0 },
    queued: { current: [begin] },
    draining: { current: false },
    setPending: () => {},
    setProblem: () => {},
    ...options,
  })

it('says why a roster choice did not stick when setup changed underneath it', async () => {
  submit.mockResolvedValueOnce({ result: { outcome: 'stale' }, screen: { kind: 'battle', view: { status: 'setup', seq: 1 } } })
  const setProblem = vi.fn()
  await drain({ setProblem, queued: { current: [{ command: { kind: 'attach-saved-roster', rosterId: 'r' } as never, basedOn: 0 }] } })
  expect(setProblem).toHaveBeenLastCalledWith('The setup changed while that was saving. Choose the roster again.')
})

it('says which points counted by hand were lost to a deal on the other device', async () => {
  submit.mockResolvedValueOnce({
    result: { outcome: 'stale' },
    screen: { kind: 'battle', view: { status: 'playing', seq: 1, settings: { manual: false } } },
  })
  const setProblem = vi.fn()
  const score = (category: string, delta: number) => ({ command: { kind: 'score', category, delta } as never, basedOn: 0, byHand: true })
  await drain({ setProblem, queued: { current: [score('secondary', 3), score('primary', 2)] } })
  expect(setProblem).toHaveBeenLastCalledWith(
    '3 secondary VP and 2 primary VP weren’t saved: the mission cards were just dealt. Add them on the card.',
  )
})

describe('a setup choice another device moved past', () => {
  const stale = (view: object) => {
    submit.mockResolvedValueOnce({ result: { outcome: 'stale' }, screen: { kind: 'battle', view: { status: 'setup', seq: 1, ...view } } })
  }
  const press = (command: object) => ({ command: command as never, basedOn: 0 })
  const attacker = (attackerId: string) => press({ kind: 'set-attacker', attackerId })

  it('says it did not stick when the new screen shows another choice', async () => {
    stale({ attackerId: 'bob' })
    const setProblem = vi.fn()
    await drain({ setProblem, queued: { current: [attacker('alice')] } })
    expect(setProblem).toHaveBeenLastCalledWith('That choice didn’t save. Choose it again.')
  })

  it('says nothing when the other device made the same choice', async () => {
    stale({ attackerId: 'alice' })
    const setProblem = vi.fn()
    await drain({ setProblem, queued: { current: [attacker('alice')] } })
    expect(setProblem).toHaveBeenLastCalledWith(null)
  })

  it('says so for a choice queued behind it that is dropped with it', async () => {
    stale({ attackerId: 'alice', deploymentId: 'dawn', settings: { terrainLayoutId: 'a' } })
    const setProblem = vi.fn()
    const battlefield = press({ kind: 'set-battlefield', patternId: 'dusk', terrainLayoutId: 'b' })
    await drain({ setProblem, queued: { current: [attacker('alice'), battlefield] } })
    expect(setProblem).toHaveBeenLastCalledWith('That choice didn’t save. Choose it again.')
  })
})

describe('the command queue after a failed command', () => {
  it('drops a tap built from the same screen as a failed tap', () => {
    const tap = queued(4)
    expect(afterFailedCommand([tap], queued(4), 6).dropped).toEqual([tap])
  })

  it('keeps a tap built from a screen newer than the authoritative one', () => {
    const tap = queued(7)
    expect(afterFailedCommand([tap], queued(4), 6).kept).toEqual([tap])
  })

  it('drops a tap built from a screen older than the authoritative one', () => {
    const tap = queued(5)
    expect(afterFailedCommand([tap], queued(4), 6).dropped).toEqual([tap])
  })

  it('keeps the player’s tap queued behind a failed automatic write', () => {
    const tap = queued(4)
    expect(afterFailedCommand([tap], queued(4, true), 6).kept).toEqual([tap])
  })
})

describe('automatic reloads while commands are queued', () => {
  it('stay held after one command lands while the next is still queued', async () => {
    const appended = { result: { outcome: 'appended' }, screen: null }
    let answer!: () => void
    submit
      .mockClear()
      .mockResolvedValueOnce(appended)
      .mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(appended))))
    const client = new QueryClient()
    const drained = drain({ queryClient: client, queued: { current: [begin, begin] } })
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(writesPending(client)).toBe(true)
    answer()
    await drained
    expect(writesPending(client)).toBe(false)
  })
})

describe('a command answered after a realtime refetch', () => {
  it('keeps the newer screen the refetch brought', async () => {
    submit.mockResolvedValueOnce({ result: { outcome: 'appended' }, screen: { kind: 'battle', view: { seq: 5 } } })
    const client = new QueryClient()
    client.setQueryData(['battle', 'battle'], { kind: 'battle', view: { seq: 6 } })
    await drain({ queryClient: client, seen: { current: 4 }, queued: { current: [{ command: { kind: 'advance' } as never, basedOn: 4 }] } })
    expect(client.getQueryData(['battle', 'battle'])).toEqual({ kind: 'battle', view: { seq: 6 } })
  })
})

describe('a press the opponent got to first', () => {
  it('counts the stale answer though nothing was queued behind it', async () => {
    submit.mockResolvedValueOnce({ result: { outcome: 'stale', seq: 5 }, screen: { kind: 'battle', view: { seq: 5, status: 'playing' } } })
    await drain()
    expect(capture).toHaveBeenCalledWith('battle_command_failed', {
      command: 'begin-battle',
      reason: 'stale',
      dropped_count: 0,
      background: false,
    })
  })
})

describe('taking the turn after the other device settled it', () => {
  const settle = { command: { kind: 'settle-opponent-turn' } as never, basedOn: 4 }
  const answer = (view: object) =>
    submit.mockResolvedValueOnce({ result: { outcome: 'stale', seq: 6 }, screen: { kind: 'battle', view: { seq: 6, ...view } } })
  const asked = async (view: object, queue: object[] = [settle]) => {
    answer(view)
    capture.mockClear()
    const setProblem = vi.fn()
    await drain({ setProblem, seen: { current: 5 }, queued: { current: queue as never } })
    return { problem: setProblem.mock.lastCall?.[0], counted: capture.mock.calls.some(([event]) => event === 'battle_command_failed') }
  }

  it.each(['playing', 'finished'])('says nothing and counts no failure when the %s screen shows the turn settled', async (status) => {
    expect(await asked({ status, settlementRound: null })).toEqual({ problem: null, counted: false })
  })

  it('asks again when the answered screen still owes the settlement', async () => {
    expect((await asked({ status: 'playing', settlementRound: 2 })).problem).toBe('Your opponent got there first. Try that again.')
  })

  it('asks again for a live mission repair whose choices the answered screen already holds', async () => {
    const repair = { command: { kind: 'set-prep', secondaryMode: 'fixed', secondaries: [] } as never, basedOn: 4 }
    const captain = { id: 'alice', secondaryMode: 'fixed', secondaries: [] }
    const view = { status: 'playing', settlementRound: null, viewerId: 'alice', players: [captain] }
    expect((await asked(view, [repair])).problem).toBe('Your opponent got there first. Try that again.')
  })

  it('asks again when a press queued behind it is dropped with it', async () => {
    const draw = { command: { kind: 'draw-secondaries', secondaries: [] } as never, basedOn: 4 }
    expect(await asked({ status: 'playing', settlementRound: null }, [settle, draw])).toEqual({
      problem: 'Your opponent got there first. Try that again.',
      counted: true,
    })
  })
})

describe('a command sent while the connection drops', () => {
  it('asks the player to check their connection and reports nothing', async () => {
    submit.mockRejectedValueOnce(new TypeError('Load failed'))
    const setProblem = vi.fn()
    await drain({ setProblem })
    expect(setProblem).toHaveBeenLastCalledWith('Check your connection and try again.')
    expect(captureException).not.toHaveBeenCalled()
  })

  it('counts the failed command and the commands dropped behind it', async () => {
    submit.mockRejectedValueOnce(new TypeError('Load failed'))
    await drain({ queued: { current: [begin, { ...begin, background: true }] } })
    expect(capture).toHaveBeenCalledWith('battle_command_failed', {
      command: 'begin-battle',
      reason: 'network',
      dropped_count: 1,
      background: false,
    })
  })
})

describe('a write that holds only for the screen it was worked out from', () => {
  it('is sent against that screen once the command ahead of it has moved the history on', async () => {
    const settle = { command: { kind: 'settle-opponent-turn' } as never, basedOn: 4, background: true, onlyAt: 5 }
    submit.mockClear().mockResolvedValue({ result: { outcome: 'appended' }, screen: { kind: 'battle', view: { seq: 6 } } })
    await drain({ seen: { current: 4 }, queued: { current: [settle, settle] } })
    expect(submit.mock.calls.map(([{ data }]) => data.expectedSeq)).toEqual([5, 5])
  })
})

describe('a later step of a correction the other seat wrote ahead of', () => {
  const answer = (outcome: string, seq: number, picks: string) => ({
    result: { outcome, seq },
    screen: { kind: 'battle', view: { seq, status: 'playing', picks } },
  })
  const first = { command: { kind: 'use-army-choice' } as never, basedOn: 4 }
  const later = (complete = vi.fn()) => ({
    ...first,
    holds: ((view: { picks: string }) => view.picks) as never,
    failed: 'Only part of that correction was saved.',
    saved: { operationId: 'saved-behind', saving: Promise.resolve() },
    complete,
  })
  const sent = () => submit.mock.calls.map(([{ data }]) => [data.expectedSeq, data.operationId])

  it('is sent again as a new command at the newer history when the army’s picks read the same there', async () => {
    submit
      .mockClear()
      .mockResolvedValueOnce(answer('appended', 5, 'swapping'))
      .mockResolvedValueOnce(answer('stale', 6, 'swapping'))
      .mockResolvedValueOnce(answer('appended', 7, 'swapped'))
    const setProblem = vi.fn()
    const complete = vi.fn()
    await drain({ seen: { current: 4 }, setProblem, queued: { current: [first, later(complete)] } })
    expect(sent()).toEqual([
      [4, undefined],
      [5, 'saved-behind'],
      [6, undefined],
    ])
    expect(complete).toHaveBeenCalledExactlyOnceWith(true)
    expect(setProblem).toHaveBeenLastCalledWith(null)
  })

  it.each([
    ['a refetch showed the other seat’s change first', { view: { seq: 5, status: 'playing', picks: 'swapping' } }.view],
    ['its answer could only be read again later', null],
  ])('goes to the history the step before it left when %s', async (_, own) => {
    submit
      .mockClear()
      // Shown at the other seat's sequence 6, though the step itself landed at 5.
      .mockResolvedValueOnce({ ...answer('appended', 6, 'changed'), result: { outcome: 'appended', seq: 5 }, own })
      .mockResolvedValueOnce(answer('stale', 6, 'changed'))
    const setProblem = vi.fn()
    await drain({ seen: { current: 4 }, setProblem, queued: { current: [first, later()] } })
    expect(sent()).toEqual([
      [4, undefined],
      [5, 'saved-behind'],
    ])
    expect(setProblem).toHaveBeenLastCalledWith('Only part of that correction was saved.')
  })

  it('stops, saying what was saved, when the other seat changed the army’s picks', async () => {
    submit
      .mockClear()
      .mockResolvedValueOnce(answer('appended', 5, 'swapping'))
      .mockResolvedValueOnce(answer('stale', 6, 'changed'))
    const setProblem = vi.fn()
    const behind = vi.fn()
    await drain({ seen: { current: 4 }, setProblem, queued: { current: [first, later(), later(behind)] } })
    expect(sent()).toHaveLength(2)
    expect(behind).toHaveBeenCalledExactlyOnceWith(false)
    expect(setProblem).toHaveBeenLastCalledWith('Only part of that correction was saved.')
  })
})

describe('a command queued in the same tick as the one ahead of it', () => {
  it('finds that one already sending, so it is saved on the device behind it', () => {
    submit.mockClear().mockReturnValueOnce(new Promise(() => {}))
    void drain({ seen: { current: 4 }, queued: { current: [{ command: { kind: 'advance' } as never, basedOn: 4 }] } })
    expect(submit).toHaveBeenCalledOnce()
  })
})

it('shows a sync conflict to review without reporting it', async () => {
  submit.mockRejectedValueOnce(new OfflineRefusal('Review this battle’s sync conflict before continuing.'))
  captureException.mockClear()
  await drain()
  expect(captureException).not.toHaveBeenCalled()
})

describe('a command shown before the service answers', () => {
  const screen = (seq: number, by = 'this device') => ({ kind: 'battle', view: { seq, by } })
  async function predicted(...seqs: number[]) {
    const client = new QueryClient()
    // As on the battle page, whose query keeps the newer of two screens.
    new QueryObserver(client, { ...battleQuery('battle'), enabled: false }).subscribe(() => {})
    client.setQueryData(['battle', 'battle'], screen(4))
    device.savedBattleAt.mockResolvedValue({ workspace: {}, viewerId: 'alice' })
    device.replayedBattle.mockReset().mockImplementation((_, seq: number, presses: unknown[]) => ({
      workspace: {},
      viewerId: 'alice',
      screen: screen(seq + presses.length, 'both'),
    }))
    const projection = { current: null }
    const taps = seqs.map(() => ({ command: { kind: 'advance' } as never, basedOn: 4 }))
    for (const [at, seq] of seqs.entries()) {
      device.predictedBattle.mockReturnValueOnce({ workspace: {}, viewerId: 'alice', screen: screen(seq) })
      await showPrediction({ token: 'battle', queryClient: client, projection }, taps[at]!)
    }
    const shown: unknown[] = [client.getQueryData(['battle', 'battle'])]
    client.getQueryCache().subscribe(({ query }) => {
      if (shown.at(-1) !== query.state.data) shown.push(query.state.data)
    })
    return { client, projection, taps, shown }
  }
  const drainTaps = (client: QueryClient, projection: { current: null }, taps: Parameters<typeof drainCommands>[0]['queued']['current']) =>
    drain({ queryClient: client, seen: { current: 4 }, queued: { current: [...taps] }, projection })
  const theirs = (seq: number) => screen(seq, 'the other seat')
  const waits = new Promise(() => {})

  it('keeps the next tap’s result shown when the service accepts the first', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    submit.mockResolvedValueOnce({ result: { outcome: 'appended' }, screen: screen(5) }).mockReturnValueOnce(new Promise(() => {}))
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6))
  })

  it('gives way to the service’s answer once nothing else is queued', async () => {
    const { client, projection, taps } = await predicted(5)
    submit.mockResolvedValueOnce({ result: { outcome: 'appended' }, screen: screen(5, 'the service') })
    await drainTaps(client, projection, taps)
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(5, 'the service'))
  })

  it('counts the shown screen as confirmed when the service’s answer matches it', async () => {
    const { client, projection, taps } = await predicted(5)
    submit.mockResolvedValueOnce({ result: { outcome: 'appended' }, screen: screen(5) })
    await drainTaps(client, projection, taps)
    expect(confirmedSeq(client.getQueryData(['battle', 'battle'])!)).toBe(5)
    // It is the service's now, so an older read that lands late doesn't replace it.
    client.setQueryData(['battle', 'battle'], screen(4))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(5))
  })

  it('keeps a landed command’s result, and sends the next one, when the battle after it could not be read', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    submit
      .mockClear()
      .mockResolvedValueOnce({ result: { outcome: 'appended', seq: 5 }, screen: null, own: null, unread: true })
      .mockReturnValueOnce(new Promise(() => {}))
    const setProblem = vi.fn()
    void drain({
      queryClient: client,
      seen: { current: 4 },
      queued: { current: [...taps] },
      projection,
      setProblem,
    })
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(submit.mock.lastCall?.[0].data.expectedSeq).toBe(5)
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6))
    expect(setProblem.mock.calls).toEqual([[null]])
  })

  it('returns to the service’s screen when it refuses the command', async () => {
    const { client, projection, taps } = await predicted(5)
    submit.mockResolvedValueOnce({ result: { outcome: 'refused', reason: 'No.' }, screen: screen(4) })
    await drainTaps(client, projection, taps)
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(4))
  })

  it.each([
    ['a stale one', [{ result: { outcome: 'stale', seq: 5 }, screen: screen(5, 'the other seat') }], 5],
    [
      'the step of a correction that came back stale',
      [
        { result: { outcome: 'appended', seq: 5 }, screen: screen(5) },
        { result: { outcome: 'stale', seq: 6 }, screen: screen(6, 'the other seat') },
      ],
      6,
    ],
  ])('takes back what it showed for the commands dropped behind %s', async (_, answers, seq) => {
    const { client, projection, taps } = await predicted(5, 6, 7)
    for (const answer of answers) submit.mockResolvedValueOnce(answer)
    await drainTaps(client, projection, taps)
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(seq, 'the other seat'))
  })

  it.each([
    ['is refused', { result: { outcome: 'refused', reason: 'No.' }, screen: screen(4) }, screen(6)],
    ['comes back stale', { result: { outcome: 'stale', seq: 5 }, screen: theirs(5) }, screen(7, 'both')],
    ['lands ahead of them', { result: { outcome: 'appended', seq: 5 }, screen: screen(5) }, screen(7, 'both')],
  ])('stays shown for the taps behind an automatic write that %s', async (_, answer, expected) => {
    const { client, projection, taps } = await predicted(5, 6)
    submit
      .mockClear()
      .mockResolvedValueOnce(answer)
      .mockReturnValueOnce(new Promise(() => {}))
    void drainTaps(client, projection, [{ ...taps[0]!, background: true }, ...taps])
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(expected)
  })

  it('stays shown for a correction whose stale step is sent again', async () => {
    const { client, projection, taps } = await predicted(5, 6, 7)
    submit
      .mockClear()
      .mockResolvedValueOnce({ result: { outcome: 'appended', seq: 5 }, screen: screen(5) })
      .mockResolvedValueOnce({ result: { outcome: 'stale', seq: 6 }, screen: screen(6, 'the other seat') })
      .mockReturnValueOnce(new Promise(() => {}))
    for (const later of taps.slice(1)) Object.assign(later, { holds: () => 'as it was' })
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(3))
    expect(submit.mock.lastCall?.[0].data.expectedSeq).toBe(6)
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(8, 'both'))
  })

  it('shows the next tap on top of an answer that has the other seat’s write before it, in one change', async () => {
    const { client, projection, taps, shown } = await predicted(5, 6)
    submit
      .mockClear()
      .mockResolvedValueOnce({ result: { outcome: 'appended', seq: 6 }, screen: theirs(6) })
      .mockReturnValueOnce(waits)
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(shown).toEqual([screen(6), screen(7, 'both')])
    expect(device.replayedBattle.mock.lastCall?.[2]).toHaveLength(1)
  })

  it('shows the tap waiting behind one that a refetch already holds, on top of that refetch', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    submit.mockReturnValueOnce(waits)
    void drainTaps(client, projection, taps)
    client.setQueryData(['battle', 'battle'], theirs(6))
    // Sent at the sequence before the refetch's, which tells the replay whether that history already holds it.
    expect(device.replayedBattle.mock.lastCall?.[2]).toMatchObject([{ sentAt: 4 }, { sentAt: undefined }])
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(8, 'both'))
  })

  it('gives way to a refetch its tap can no longer follow, and keeps that and the next tap when it comes back stale', async () => {
    const { client, projection, taps } = await predicted(5)
    device.replayedBattle.mockReturnValue(null)
    let answer!: (answer: unknown) => void
    submit
      .mockClear()
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockReturnValueOnce(waits)
    const waiting = { current: [...taps] as Parameters<typeof drainCommands>[0]['queued']['current'] }
    void drain({ queryClient: client, seen: { current: 4 }, queued: waiting, projection })
    client.setQueryData(['battle', 'battle'], theirs(6))
    const refetched = client.getQueryData(['battle', 'battle'])!
    expect([refetched, confirmedSeq(refetched as never)]).toEqual([theirs(6), 6])
    // Made on the refetch's screen, so the one ahead of it doesn't take it along.
    waiting.current.push({ command: { kind: 'score' } as never, basedOn: 6 })
    answer({ result: { outcome: 'stale', seq: 5 }, screen: theirs(5) })
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(submit.mock.lastCall?.[0].data).toMatchObject({ expectedSeq: 6, command: { kind: 'score' } })
    expect(client.getQueryData(['battle', 'battle'])).toEqual(theirs(6))
  })

  it('tells the replay which waiting step of a correction is sent again when it comes back stale', async () => {
    const { client, projection, taps } = await predicted(5)
    Object.assign(taps[0]!, { holds: () => 'as it was' })
    submit.mockReturnValueOnce(waits)
    void drainTaps(client, projection, taps)
    client.setQueryData(['battle', 'battle'], theirs(5))
    expect(device.replayedBattle.mock.lastCall?.[2]).toMatchObject([{ sentAt: 4, resent: true }])
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6, 'both'))
  })

  it('stays shown over an older refetch when replaying it came out the same', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    // The first lands behind the other seat's write, and the second worked out on that reads as it did before.
    device.replayedBattle.mockReturnValue({ workspace: {}, viewerId: 'alice', screen: screen(6) })
    submit
      .mockClear()
      .mockResolvedValueOnce({ result: { outcome: 'stale', seq: 5 }, screen: theirs(5) })
      .mockReturnValueOnce(waits)
    taps[1]!.basedOn = 5
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    client.setQueryData(['battle', 'battle'], screen(5, 'a refetch'))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6))
  })

  it.each([
    ['stays for the tap behind one that landed', { result: { outcome: 'appended', seq: 6 }, screen: theirs(6) }, screen(7)],
    // One tap is kept behind it, made on a screen as new as the answer's.
    ['gives way when a tap it shows is turned down', { result: { outcome: 'stale', seq: 5 }, screen: theirs(5) }, theirs(5)],
  ])('%s, where this page holds no history to replay on', async (_, answer, expected) => {
    const { client, projection, taps } = await predicted(5, 6, 7)
    taps[2]!.basedOn = 5
    device.replayedBattle.mockReturnValue(undefined)
    submit.mockClear().mockResolvedValueOnce(answer).mockReturnValue(waits)
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(client.getQueryData(['battle', 'battle'])).toEqual(expected))
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(expected)
  })

  it('shows only the tap kept from a newer screen when the one ahead of it is turned down', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    taps[1]!.basedOn = 5
    submit
      .mockClear()
      .mockResolvedValueOnce({ result: { outcome: 'stale', seq: 5 }, screen: theirs(5) })
      .mockReturnValueOnce(waits)
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6, 'both'))
    expect(device.replayedBattle.mock.lastCall?.[2]).toHaveLength(1)
  })

  it('shows the service’s screen while a tap it no longer allows waits for its own answer', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    device.replayedBattle.mockReturnValue(null)
    submit
      .mockClear()
      .mockResolvedValueOnce({ result: { outcome: 'appended', seq: 6 }, screen: theirs(6) })
      .mockReturnValueOnce(waits)
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(theirs(6))
  })

  it('stays shown over a refetch that lands behind it while its commands are on their way', async () => {
    const { client, projection, taps } = await predicted(5, 6)
    submit.mockResolvedValueOnce({ result: { outcome: 'appended' }, screen: screen(5) }).mockReturnValueOnce(new Promise(() => {}))
    client.setQueryData(['battle', 'battle'], screen(4, 'a refetch'))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6))
    submit.mockClear()
    void drainTaps(client, projection, taps)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
    client.setQueryData(['battle', 'battle'], screen(5, 'a refetch'))
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(6))
  })

  it('returns to the service’s screen when sending the command fails', async () => {
    const { client, projection, taps } = await predicted(5)
    submit.mockRejectedValueOnce(new Error('Server error'))
    await drainTaps(client, projection, taps)
    expect(client.getQueryData(['battle', 'battle'])).toEqual(screen(4))
  })
})
