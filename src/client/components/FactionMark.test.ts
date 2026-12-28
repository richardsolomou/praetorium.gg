import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FactionMark } from './FactionMark'
import { FACTION_COLOURS, factionColour, relativeLuminance } from '../../core/factionColours'
import { routeSlug } from '../../core/slug'

describe('faction colors', () => {
  it('uses a neutral color for a new faction', () => {
    expect(factionColour('unknown')).toBe('#8b918a')
  })

  it.each(['custodes-preview', 'mfm-2026'])('retains the faction colour for rules version %s', (version) => {
    expect(factionColour(`${version}~adeptus-custodes`)).toBe('#bf9b30')
  })

  it('uses the faction name when its versioned route contains a catalogue ID', () => {
    expect(factionColour('custodes-preview~1f19-6509-d906-ca10', 'Adeptus Custodes')).toBe('#bf9b30')
  })

  it('finds a faction whose name has an apostrophe by the slug its pages use', () => {
    expect(factionColour(routeSlug("T'au Empire"), "T'au Empire")).not.toBe(factionColour('unknown'))
  })

  it('keeps every faction colour bright enough to read on the page without an outline', () => {
    const tooDark = Object.entries(FACTION_COLOURS).filter(([, colour]) => (relativeLuminance(colour) ?? 0) < 0.11)
    expect(tooDark).toEqual([])
  })
})

it('shows the selected rules version beside the faction mark', () => {
  const markup = renderToStaticMarkup(
    createElement(FactionMark, {
      faction: {
        slug: 'custodes-preview~1f19-6509-d906-ca10',
        displayName: 'Adeptus Custodes',
        icon: null,
        edition: { id: 'custodes-preview', name: 'Custodes codex', status: 'preview' },
      },
    }),
  )
  expect(markup).toContain('aria-label="Rules version: Custodes codex · Preview"')
})
