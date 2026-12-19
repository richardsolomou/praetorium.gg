import { describe, expect, it, vi } from 'vitest'
import { incomingLink, initialLaunch } from './initialLaunch'

// A link is a sign-in callback by its scheme and host alone; a lookalike is an ordinary link.
const links = [
  { url: 'praetorium://auth?token=receipt', signIn: true },
  { url: 'PRAETORIUM://auth?token=receipt', signIn: true },
  { url: 'praetorium://auth/?token=receipt', signIn: true },
  { url: 'praetorium://authority?token=receipt', signIn: false },
  { url: 'praetorium://auth.example?token=receipt', signIn: false },
  { url: 'https://praetorium.gg/rosters/abc', signIn: false },
]

describe('initial launch', () => {
  it('opens an ordinary page before secure storage responds', async () => {
    let resolvePending!: (value: string | null) => void
    const pending = new Promise<string | null>((resolve) => {
      resolvePending = resolve
    })
    const openPage = vi.fn()
    const resumeAuth = vi.fn(async () => undefined)

    const launch = initialLaunch(null, pending, openPage, resumeAuth)
    expect(openPage).toHaveBeenCalledWith(null)

    resolvePending(null)
    await launch
  })

  it.each(links)('treats $url as sign-in ($signIn) on a cold start and in the running shell alike', async ({ url, signIn }) => {
    const seen: string[] = []
    await initialLaunch(
      url,
      Promise.resolve(null),
      (opened) => void seen.push(`cold page ${opened}`),
      async (resumed) => void seen.push(`cold resume ${resumed}`),
    )
    incomingLink(
      url,
      (opened) => void seen.push(`warm page ${opened}`),
      (callback) => void seen.push(`warm sign-in ${callback}`),
    )

    expect(seen).toEqual(
      signIn ? [`cold resume ${url}`, `warm sign-in ${url}`] : [`cold page ${url}`, `cold resume ${url}`, `warm page ${url}`],
    )
  })
})
