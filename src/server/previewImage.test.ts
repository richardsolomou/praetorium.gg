import { describe, expect, it, vi } from 'vitest'
import type { PreviewCard } from '../contracts/linkPreview'
import { previewResponse, previewSvg, renderPreview } from './previewImage'

const battle = (player: string): PreviewCard => ({
  kind: 'battle',
  stage: 'Live',
  status: 'Round 2 · Shooting phase',
  footer: '2000 points',
  sides: [
    { score: 34, armies: [{ player, faction: 'Necrons', colour: null, mark: null }] },
    { score: 21, armies: [{ player: 'Bob', faction: 'Orks', colour: null, mark: null }] },
  ],
})

/** Width and height from a PNG's header chunk, which always follows the eight-byte signature. */
const pngSize = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

const deferred = () => {
  let resolve = () => {}
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve }
}

describe('preview images', () => {
  it('render at the size unfurling clients ask for', async () => {
    expect(pngSize(await renderPreview(battle('Alice')))).toEqual({ width: 1200, height: 630 })
  })

  it('draw a typed name as outlines rather than markup', async () => {
    expect(await previewSvg(battle('<script>alert("owned")</script>'))).not.toMatch(/script|alert|owned/)
  })

  it('draw a faction icon only from markup the instance holds, never by fetching an address', async () => {
    const list: PreviewCard = {
      kind: 'roster',
      name: 'Awakened Dynasty',
      faction: 'Necrons',
      detachments: null,
      points: '2000 points',
      spent: null,
      mark: { colour: '#3dff7a', icon: 'https://icons.example/necrons.svg' },
    }
    const fetched = vi.spyOn(globalThis, 'fetch')
    try {
      await previewSvg(list)
      expect(fetched).not.toHaveBeenCalled()
    } finally {
      fetched.mockRestore()
    }
  })

  it('serve a found card as a cacheable PNG', async () => {
    const response = await previewResponse(async () => ({ card: battle('Alice'), maxAge: 60 }))
    expect([response.status, response.headers.get('content-type'), response.headers.get('cache-control')]).toEqual([
      200,
      'image/png',
      'public, max-age=60',
    ])
  })

  it('does not cache a preview whose publication can be revoked', async () => {
    const response = await previewResponse(async () => ({ card: battle('Alice'), maxAge: 0 }))
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('answer a card nobody may see as not found, and never cache that', async () => {
    const response = await previewResponse(async () => null)
    expect([response.status, response.headers.get('cache-control')]).toEqual([404, 'no-store'])
  })

  it('turn a request away once the renders waiting are bounded', async () => {
    const gate = deferred()
    const held = Array.from({ length: 18 }, () =>
      previewResponse(async () => {
        await gate.promise
        return null
      }),
    )
    const refused = await previewResponse(async () => null)
    gate.resolve()
    await Promise.all(held)
    expect([refused.status, refused.headers.get('retry-after')]).toEqual([503, '5'])
  })

  it('serve again once the queue drains', async () => {
    const gate = deferred()
    const held = Array.from({ length: 18 }, () =>
      previewResponse(async () => {
        await gate.promise
        return null
      }),
    )
    gate.resolve()
    await Promise.all(held)
    expect((await previewResponse(async () => null)).status).toBe(404)
  })
})
