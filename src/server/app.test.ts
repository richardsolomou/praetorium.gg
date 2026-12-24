import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installedState, onceReady, readiness, readyOrFailed, warm } from './app'
import { prepareReference } from './referenceApi'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { Steps } from '../shared/steps'

vi.mock('./referenceApi', () => ({ prepareReference: vi.fn(async () => {}) }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

const projections = (loaded: string[] = []) => ({
  *baseCatalogue(): Steps<void> {
    loaded.push('base catalogue')
    yield
  },
  searchIndexFor: async () => {
    loaded.push('search')
    return null
  },
  canonicalCatalogue: () => {
    loaded.push('canonical')
    return null
  },
  combatUnits: () => {
    loaded.push('simulator')
    return []
  },
  catalogue: () => ({}) as LoadedCatalogue,
  servingEditions: construction(0).steps,
})

/** Construction that counts its steps, each holding the thread for `ms`. */
function construction(total: number, ms = 0) {
  const progress = { steps: 0 }
  function* steps(): Steps<void> {
    while (progress.steps < total) {
      const until = performance.now() + ms
      while (performance.now() < until);
      progress.steps++
      yield
    }
  }
  return { progress, steps }
}

/** Waits as long as the warm-up does between its slices. */
const turns = async (count: number) => {
  for (let turn = 0; turn < count; turn++) await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

it('loads the page projections after yielding startup', async () => {
  vi.useFakeTimers()
  const loaded: string[] = []
  const ready = warm({ ...projections(loaded), construction: construction(0).steps })
  const beforeYield = [...loaded]
  await vi.runAllTimersAsync()
  await ready
  expect({ beforeYield, loaded }).toEqual({ beforeYield: [], loaded: ['base catalogue', 'search', 'canonical', 'simulator'] })
})

it('serves other work while the base catalogue loads', async () => {
  const base = construction(50, 5)
  const warming = warm({ ...projections(), baseCatalogue: base.steps, construction: construction(0).steps }, true)
  await turns(2)
  const stepsBeforeTurn = base.progress.steps
  await warming
  expect({ early: stepsBeforeTurn < 50, loaded: base.progress.steps }).toEqual({ early: true, loaded: 50 })
})

it('reads a catalogue that failed to load again, reports it once, and is ready only after that', async () => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
  const loaded: string[] = []
  let failures = 2
  const steps = projections(loaded)
  const baseCatalogue = function* (): Steps<void> {
    yield
    if (failures--) throw new Error('files are being replaced')
    yield* steps.baseCatalogue()
  }
  const askAgain = vi.fn(async () => {
    loaded.push('waited')
    return undefined
  })
  await warm({ ...steps, baseCatalogue, construction: construction(0).steps }, true, undefined, { answers: async () => false, askAgain })
  const reports = reported.mock.calls.filter(
    ([entry]) => (entry as { event?: string } | undefined)?.event === 'catalogue_load_failed',
  ).length
  reported.mockRestore()
  expect({ loaded, reports }).toEqual({ loaded: ['waited', 'waited', 'base catalogue', 'search', 'canonical', 'simulator'], reports: 1 })
})

it('fails a health check while the catalogue fails to load, though the start goes on waiting, and answers it once loaded', async () => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
  let whole = false
  let mend = () => {}
  const mended = new Promise<undefined>((resolve) => (mend = () => resolve(undefined)))
  const steps = projections()
  const baseCatalogue = function* (): Steps<void> {
    yield
    if (!whole) throw new Error('files are being replaced')
    yield* steps.baseCatalogue()
  }
  const startup = readiness(() =>
    warm({ ...steps, baseCatalogue, construction: construction(0).steps }, true, undefined, {
      answers: async () => false,
      askAgain: () => mended,
    }),
  )
  let ready = false
  startup.warm()
  void startup.ready().then(() => (ready = true))
  await expect(readyOrFailed(startup.ready, 1)).rejects.toThrow('Catalogue failed')
  const readyWhileFailing = ready
  whole = true
  mend()
  await startup.ready()
  await expect(readyOrFailed(startup.ready, 1)).resolves.toBeUndefined()
  reported.mockRestore()
  expect(readyWhileFailing).toBe(false)
})

it('reads an installed catalogue that fails to load as failed, where its hourly check would otherwise stop the server', () => {
  const broken = () => {
    throw new Error('files are being replaced')
  }
  expect(installedState(broken)).toEqual({ status: 'failed', detail: 'files are being replaced' })
})

it('prepares nothing from a snapshot that holds no catalogue', async () => {
  const loaded: string[] = []
  await warm({ ...projections(loaded), catalogue: () => null, construction: construction(0).steps }, true)
  expect(loaded).toEqual(['base catalogue'])
})

it('answers readiness before the construction indexes are built', async () => {
  const { progress, steps } = construction(1_000)
  await warm({ ...projections(), construction: steps })
  expect(progress.steps).toBeLessThan(1_000)
})

it('answers startup readiness once the construction indexes are built', async () => {
  const { progress, steps } = construction(1_000)
  await warm({ ...projections(), construction: steps }, true)
  expect(progress.steps).toBe(1_000)
})

it('prepares the reference after the serving build and before answering startup readiness', async () => {
  const serving = construction(1_000)
  let stepsAtPrepare = 0
  vi.mocked(prepareReference).mockImplementationOnce(async () => {
    stepsAtPrepare = serving.progress.steps
  })
  await warm({ ...projections(), construction: serving.steps }, true)
  expect(stepsAtPrepare).toBe(1_000)
})

it('starts the slow cold reads once the serving build is done', async () => {
  const serving = construction(1_000)
  let stepsAtStart = 0
  await warm({ ...projections(), construction: serving.steps }, true, async () => {
    stepsAtStart = serving.progress.steps
  })
  expect(stepsAtStart).toBe(1_000)
})

it('holds startup readiness until the slow cold reads finish', async () => {
  let finish = () => {}
  const read = new Promise<void>((resolve) => (finish = resolve))
  let answered = false
  const ready = warm({ ...projections(), construction: construction(0).steps }, true, () => read).then(() => {
    answered = true
  })
  await turns(50)
  const beforeReads = answered
  finish()
  await ready
  expect({ beforeReads, answered }).toEqual({ beforeReads: false, answered: true })
})

it('still answers startup readiness when the reference cannot be prepared', async () => {
  vi.mocked(prepareReference).mockRejectedValueOnce(new Error('no reference'))
  await expect(warm({ ...projections(), construction: construction(0).steps }, true)).resolves.toBeUndefined()
})

describe('a first build that fails', () => {
  const failing = () => ({
    ...projections(),
    *construction(): Steps<void> {
      yield
      throw new Error('edition has no catalogue data')
    },
  })
  /** Another server that answers until `gone`, asked again at once, and how often it was asked. */
  function otherServer() {
    const state = { gone: false, asked: 0 }
    servers.push(state)
    const answers = async () => {
      state.asked++
      return !state.gone
    }
    return { state, answers, askAgain: () => new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 0)) }
  }
  const settles = (warming: Promise<void>) => {
    const outcome = { ready: false }
    holds.push(warming.then(() => (outcome.ready = true)))
    return outcome
  }
  // A held start asks until it is let go, and the test files after this one share its process and its timers.
  const servers: { gone: boolean }[] = []
  const holds: Promise<unknown>[] = []
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
  afterEach(async () => {
    for (const server of servers.splice(0)) server.gone = true
    await Promise.all(holds.splice(0))
    vi.restoreAllMocks()
  })

  it('never finishes the start while another server answers, and serves what it can once none does', async () => {
    const other = otherServer()
    const outcome = settles(warm(failing(), true, undefined, other))
    await turns(20)
    const whileAnswering = outcome.ready
    other.state.gone = true
    await turns(20)
    expect({ whileAnswering, afterwards: outcome.ready }).toEqual({ whileAnswering: false, afterwards: true })
  })

  it('asks this server’s public address, which nothing routes to it before it is ready', async () => {
    vi.stubEnv('APP_URL', 'https://example.test')
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: URL) => {
      asked.push(input.href)
      return new Response(null, { status: 200, headers: { 'x-praetorium-revision': 'abc' } })
    })
    let ready = false
    void warm(failing(), true).then(() => (ready = true))
    await turns(20)
    vi.unstubAllGlobals()
    // Asked once, and waiting before it asks again; by then this test's address is gone, so it asks nobody and lets go.
    expect({ asked, ready }).toEqual({ asked: ['https://example.test/api/health'], ready: false })
  })

  it('starts no other warm read while it is held', async () => {
    const reads = vi.fn(async () => {})
    settles(warm(failing(), true, reads, otherServer()))
    await turns(20)
    expect(reads).not.toHaveBeenCalled()
  })

  it('lets go once a newer catalogue replaces the one that failed', async () => {
    const instance = failing()
    const outcome = settles(warm(instance, true, undefined, otherServer()))
    await turns(20)
    instance.construction = construction(0).steps
    await turns(20)
    expect(outcome.ready).toBe(true)
  })

  it('tells what follows it that nothing was built, unlike a later build that succeeds', async () => {
    const instance = failing()
    const seen: boolean[] = []
    const follow = async (_current: () => boolean, built: boolean) => void seen.push(built)
    const nobody = { answers: async () => false, askAgain: async () => undefined }
    await warm(instance, true, follow, nobody)
    instance.construction = construction(0).steps
    await warm(instance, true, follow, nobody)
    expect(seen).toEqual([false, true])
  })

  it('asks nothing for a server already serving, whose catalogue swap failed', async () => {
    const other = otherServer()
    await warm(failing(), false, undefined, other)
    await turns(5)
    expect(other.state.asked).toBe(0)
  })
})

it('serves other work while startup readiness waits for construction', async () => {
  let answered = false
  const warming = warm({ ...projections(), construction: construction(50, 5).steps }, true).then(() => (answered = true))
  const answeredBeforeTimer = await new Promise<boolean>((resolve) => setTimeout(() => resolve(answered)))
  await warming
  expect(answeredBeforeTimer).toBe(false)
})

it('leaves construction indexes to their first request in a browser-test stack, but loads its default rules versions first', async () => {
  vi.stubEnv('LOCAL_TEST_MODE', 'true')
  const { progress, steps } = construction(10)
  const editions = construction(1_000)
  await warm({ ...projections(), construction: steps, servingEditions: editions.steps }, true)
  await turns(5)
  expect({ construction: progress.steps, editions: editions.progress.steps }).toEqual({ construction: 0, editions: 1_000 })
})

it('serves other work between construction steps', async () => {
  const { progress, steps } = construction(50, 5)
  await warm({ ...projections(), construction: steps })
  const stepsBeforeTimer = await new Promise<number>((resolve) => setTimeout(() => resolve(progress.steps)))
  expect(stepsBeforeTimer).toBeLessThan(50)
})

it('stops building construction indexes for loaders a sync swap replaced', async () => {
  const replaced = construction(10_000, 1)
  const instance = { ...projections(), construction: replaced.steps }
  await warm(instance)
  instance.construction = construction(0).steps
  await turns(2)
  const stepsAtSwap = replaced.progress.steps
  await turns(5)
  expect(replaced.progress.steps).toBe(stepsAtSwap)
})

/** A readiness whose warm-ups resolve only when the test says, recording whether each held for the build. */
function startups() {
  const held: boolean[] = []
  const finish: (() => void)[] = []
  const startup = readiness((untilBuilt) => {
    held.push(untilBuilt)
    return new Promise<void>((resolve) => finish.push(resolve))
  })
  return { held, finish, startup }
}

it('holds production startup readiness for the build', () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { held, startup } = startups()
  startup.warm()
  expect(held).toEqual([true])
})

it('answers readiness before the build outside production', () => {
  vi.stubEnv('NODE_ENV', 'development')
  const { held, startup } = startups()
  startup.warm()
  expect(held).toEqual([false])
})

it('holds readiness for the build of a swap that lands during startup', () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { held, startup } = startups()
  startup.warm()
  startup.warm()
  expect(held).toEqual([true, true])
})

it('waits for the warm-up a swap started while readiness was waiting', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { finish, startup } = startups()
  startup.warm()
  let answered = false
  void startup.ready().then(() => (answered = true))
  startup.warm()
  finish[0]!()
  await turns(2)
  expect(answered).toBe(false)
})

it('answers readiness during a swap on a replica already serving', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { held, finish, startup } = startups()
  startup.warm()
  finish[0]!()
  await startup.ready()
  startup.warm()
  expect(held).toEqual([true, false])
})

it('answers readiness without waiting for the build of a swap on a replica already serving', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { finish, startup } = startups()
  startup.warm()
  finish[0]!()
  await startup.ready()
  startup.warm()
  let answered = false
  void startup.ready().then(() => (answered = true))
  await turns(2)
  expect(answered).toBe(true)
})

it('tells the reads after the serving build once a newer catalogue replaced theirs', async () => {
  const instance = { ...projections(), construction: construction(0).steps }
  const seen: boolean[] = []
  await warm(instance, true, async (current) => {
    seen.push(current())
    instance.construction = construction(0).steps
    seen.push(current())
  })
  expect(seen).toEqual([true, false])
})

it('starts what follows a warm-up only once the server is ready, and after a swap without waiting for its reads', async () => {
  const happened: string[] = []
  const reads: (() => void)[] = []
  const startup = readiness(async () => {
    await turns(1)
    await onceReady(new Promise<void>((resolve) => reads.push(resolve)), startup.ready, async () => happened.push('pickers'))
    happened.push('warmed')
  })
  startup.warm()
  void startup.ready().then(() => happened.push('ready'))
  await turns(5)
  const whileWarming = [...happened]
  reads[0]!()
  await turns(5)
  const started = [...happened]
  startup.warm()
  await turns(5)

  expect({ whileWarming, started, happened }).toEqual({
    whileWarming: [],
    started: ['warmed', 'ready', 'pickers'],
    happened: ['warmed', 'ready', 'pickers', 'pickers'],
  })
  reads[1]!()
})
