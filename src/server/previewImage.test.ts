import { describe, expect, it } from 'vitest'
import type { PreviewCard } from '../contracts/linkPreview'
import { previewSvg, renderPreview } from './previewImage'
import { previewResponse } from './previewResponse'

const shape = '<path d="M0 0h24v24H0z"/>'
const icon = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shape}</svg>`)}`

/** The images in a drawn card that hold the icon's shape. */
const iconImages = (svg: string) =>
  [...svg.matchAll(/<image[^>]*href="data:image\/svg\+xml;base64,([^"]+)"[^>]*>/g)]
    .filter(([, data]) => atob(data!).includes(shape))
    .map(([image]) => image)

const battle = (player: string): Extract<PreviewCard, { kind: 'battle' }> => ({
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

describe('preview images', () => {
  it('render at the size unfurling clients ask for', async () => {
    expect(pngSize(await renderPreview(battle('Alice')))).toEqual({ width: 1200, height: 630 })
  })

  it('draw a typed name as outlines rather than markup', async () => {
    expect(await previewSvg(battle('<script>alert("owned")</script>'))).not.toMatch(/script|alert|owned/)
  })

  it('draw a faction icon held only as an address as if it had none, so the renderer never reaches for it', async () => {
    const list = (address: string | null): PreviewCard => ({
      kind: 'roster',
      name: 'Awakened Dynasty',
      faction: 'Necrons',
      detachments: null,
      points: '2000 points',
      spent: null,
      mark: { colour: '#3dff7a', icon: address },
    })
    expect(await previewSvg(list('https://icons.example/necrons.svg'))).toBe(await previewSvg(list(null)))
  })

  it("draw a side's background from its first army with an icon it can draw", async () => {
    const doubles: PreviewCard = {
      ...battle('Alice'),
      sides: [
        {
          score: 34,
          armies: [
            {
              player: 'Alice',
              faction: 'Adeptus Titanicus',
              colour: null,
              mark: { colour: '#bf7340', icon: 'https://icons.example/titan.svg' },
            },
            { player: 'Ann', faction: 'Necrons', colour: null, mark: { colour: '#3dff7a', icon } },
          ],
        },
        { score: 21, armies: [{ player: 'Bob', faction: 'Orks', colour: null, mark: null }] },
      ],
    }
    // Once beside Ann's faction and once behind the side.
    expect((await previewSvg(doubles)).split(icon)).toHaveLength(3)
  })

  it('tilt a faction icon with the phone it sits in, so none of it is cut off', async () => {
    const page = (address: string | null): PreviewCard => ({
      kind: 'page',
      section: 'Faction',
      title: 'Necrons',
      description: 'Necrons army rules.',
      screen: 'faction',
      mark: { colour: '#16c467', icon: address },
    })
    const [drawn] = iconImages(await previewSvg(page(icon)))
    expect(drawn).toMatch(/transform="matrix\(0\.99/)
    expect(await renderPreview(page(icon))).not.toEqual(await renderPreview(page(null)))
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

  it('turn a request away once the renders waiting are bounded, and serve again once the queue drains', async () => {
    let drain = () => {}
    const drained = new Promise<null>((resolve) => (drain = () => resolve(null)))
    const held = Array.from({ length: 18 }, () => previewResponse(() => drained))
    const refused = await previewResponse(async () => null)
    drain()
    await Promise.all(held)
    expect([refused.status, refused.headers.get('retry-after')]).toEqual([503, '5'])
    expect((await previewResponse(async () => null)).status).toBe(404)
  })
})
