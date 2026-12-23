import { describe, expect, it } from 'vitest'
import { nativeAuthAttempts } from './nativeAuthAttempts'
import { parsePendingNativeAuth, pendingNativeAuth } from './pendingNativeAuth'

const CALLBACK = 'praetorium://auth?token=receipt'
const pending = pendingNativeAuth({ challenge: 'c'.repeat(43), verifier: 'v'.repeat(43) })

const unexpectedFailure = (error: unknown) => {
  throw error
}

/** Secure storage holding the started sign-in, whose next write waits until the test settles it. */
function storedSignIn() {
  let value: string | null = JSON.stringify(pending)
  let hold: Promise<void> | undefined
  return {
    set: async (next: string) => {
      await hold
      value = next
    },
    remove: async () => {
      value = null
    },
    holdWrites: () => {
      const { promise, resolve, reject } = Promise.withResolvers<void>()
      hold = promise
      return { succeed: resolve, fail: () => reject(new Error('The keychain is locked')) }
    },
    allowWrites: () => {
      hold = undefined
    },
    read: () => parsePendingNativeAuth(value),
  }
}

describe('a provider attempt', () => {
  it('stays closed when its callback finishes reading storage after the player closed it', async () => {
    const store = storedSignIn()
    const attempts = nativeAuthAttempts(store, unexpectedFailure)
    // The link listener read the pending sign-in before the close removed it.
    const read = store.read()!

    expect(await attempts.close(pending)).toBe(true)
    expect(await attempts.finish(read, CALLBACK)).toBe(false)
    expect(store.read()).toBeNull()
  })

  it('stays finished when the browser reports a close while the callback is being stored', async () => {
    const store = storedSignIn()
    const attempts = nativeAuthAttempts(store, unexpectedFailure)
    const write = store.holdWrites()

    const finishing = attempts.finish(store.read()!, CALLBACK)
    const closed = await attempts.close(pending)
    write.succeed()

    expect([await finishing, closed]).toEqual([true, false])
    expect(store.read()).toMatchObject({ callbackUrl: CALLBACK })
  })

  it('finishes once when both the browser and the link listener bring the callback', async () => {
    const store = storedSignIn()
    const attempts = nativeAuthAttempts(store, unexpectedFailure)
    const read = store.read()!

    expect(await Promise.all([attempts.finish(read, CALLBACK), attempts.finish(pending, CALLBACK)])).toEqual([true, false])
  })

  it('stays closed when the callback it lost to could not be stored', async () => {
    const store = storedSignIn()
    const attempts = nativeAuthAttempts(store, unexpectedFailure)
    const write = store.holdWrites()

    const finishing = attempts.finish(store.read()!, CALLBACK)
    await attempts.close(pending)
    write.fail()

    expect(await finishing).toBe(false)
    expect(store.read()).toBeNull()
    store.allowWrites()
    expect(await attempts.finish(pending, CALLBACK)).toBe(false)
  })

  it('can still finish or close after a callback could not be stored', async () => {
    const store = storedSignIn()
    const attempts = nativeAuthAttempts(store, unexpectedFailure)
    const write = store.holdWrites()

    const finishing = attempts.finish(store.read()!, CALLBACK)
    write.fail()

    await expect(finishing).rejects.toThrow('The keychain is locked')
    store.allowWrites()
    expect(await attempts.finish(pending, CALLBACK)).toBe(true)
  })

  it('closes, and says why storage failed, when the pending sign-in could not be removed', async () => {
    const locked = new Error('The keychain is locked')
    const reported: unknown[] = []
    const store = { ...storedSignIn(), remove: () => Promise.reject(locked) }
    const attempts = nativeAuthAttempts(store, (error) => reported.push(error))

    expect(await attempts.close(pending)).toBe(true)
    expect(reported).toEqual([locked])
    expect(await attempts.finish(pending, CALLBACK)).toBe(false)
  })

  it('leaves the next attempt open', async () => {
    const store = storedSignIn()
    const attempts = nativeAuthAttempts(store, unexpectedFailure)
    const next = pendingNativeAuth({ challenge: 'n'.repeat(43), verifier: 'w'.repeat(43) })

    await attempts.close(pending)

    expect(await attempts.finish(next, CALLBACK)).toBe(true)
  })
})
