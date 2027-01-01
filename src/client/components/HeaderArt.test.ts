import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { HeaderArt } from './HeaderArt'

const army = (displayName: string, slug = displayName) => ({ slug, displayName, icon: `/${displayName}.svg` })
const [orks, necrons, tyranids] = [army('orks'), army('necrons'), army('tyranids')]

it('leads a trail with the army listed most, whichever rules version, and the latest of those listed as often', () => {
  const markup = renderToStaticMarkup(
    createElement(HeaderArt, { trail: true, factions: [tyranids, orks, necrons, army('necrons', 'older-rules~necrons')] }),
  )
  const order = [...markup.matchAll(/[^-]mask-image:url\([^/]*\/(\w+)\.svg/g)].map(([, slug]) => slug)
  expect(order).toEqual(['necrons', 'tyranids', 'orks'])
})
