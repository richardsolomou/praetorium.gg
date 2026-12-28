import type { CSSProperties } from 'react'
import logo from '../../public/logo.svg?raw'
import type { PreviewFaction } from '../contracts/linkPreview'
import { relativeLuminance } from '../core/factionColours'

export const COLOR = {
  void: '#0f1113',
  panel: '#141a1e',
  raised: '#1b2328',
  edge: '#28323a',
  bone: '#e7ece9',
  dim: '#a6b0ae',
  faint: '#86918f',
  fieldGreen: '#9bd0a9',
  fieldGreenInk: '#0c2014',
  mapGreen: '#4fbf6a',
  rust: '#d0625a',
  sides: ['#f57a7a', '#5fc8ea'],
} as const

/**
 * Satori draws only static faces and falls back between families, not within one, while Fontsource splits a face by
 * script.
 */
export const FAMILY = 'Sofia Sans Semi Condensed'
export const EXTENDED = 'Sofia Sans Semi Condensed Extended'
export const HEADING = 'Barlow'
export const HEADING_EXTENDED = 'Barlow Extended'
export const heading = { fontFamily: `${HEADING}, ${HEADING_EXTENDED}`, fontWeight: 700 } as const

export const LOGO = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`
/** The faint mark behind a card, taken from the logo so it changes with it. */
export const LOGO_OUTLINE = `data:image/svg+xml;base64,${Buffer.from(
  logo.replaceAll(/ fill="[^"]*"/g, '').replace('<svg', `<svg fill="none" stroke="${COLOR.bone}" stroke-width="1.4"`),
).toString('base64')}`

export const clip: CSSProperties = { display: 'block', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }

export const row: CSSProperties = { display: 'flex', alignItems: 'center' }
export const column: CSSProperties = { display: 'flex', flexDirection: 'column' }

const mix = (hex: string, towards: string, share: number) =>
  `#${[1, 3, 5]
    .map((at) => {
      const from = Number.parseInt(hex.slice(at, at + 2), 16)
      const to = Number.parseInt(towards.slice(at, at + 2), 16)
      return Math.round(from + (to - from) * share)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`

/**
 * Lifted towards Bone until it holds 3:1 against the card's background, so a dark colour still draws a visible rule and
 * icon.
 */
export function visible(colour: string) {
  if (relativeLuminance(colour) === null) return COLOR.bone
  let lifted = colour
  for (let share = 0.1; (relativeLuminance(lifted) ?? 1) < 0.12 && share <= 1; share += 0.1) lifted = mix(colour, COLOR.bone, share)
  return lifted
}

const SVG_DATA = 'data:image/svg+xml;base64,'

/** Only an icon the instance holds as markup, since a remote address would have the renderer fetch it. */
export const drawable = (mark: PreviewFaction | null | undefined) => mark?.icon?.startsWith(SVG_DATA) ?? false

/** Filled with one colour, whatever colours its source drew it in. */
export function FactionIcon({ mark, size, style }: { mark: PreviewFaction | null | undefined; size: number; style?: CSSProperties }) {
  if (!mark || !drawable(mark)) return null
  return (
    <div
      style={{
        display: 'flex',
        flexShrink: 0,
        width: size,
        height: size,
        backgroundColor: visible(mark.colour),
        maskImage: `url(${mark.icon})`,
        maskSize: 'contain',
        maskPosition: 'center',
        maskRepeat: 'no-repeat',
        ...style,
      }}
    />
  )
}

/**
 * The same icon for a parent that is rotated, where Satori leaves a CSS mask unrotated and so cuts the icon off: an
 * image of its own, which rotates. The markup is inlined because resvg draws no image inside another, its root loses
 * its size so it fits the square, and resvg reads `mask-type` only as an attribute.
 */
export function RotatedFactionIcon({ mark, size }: { mark: PreviewFaction | null | undefined; size: number }) {
  if (!mark?.icon || !drawable(mark)) return null
  const source = atob(mark.icon.slice(SVG_DATA.length))
  const shape = source.slice(source.indexOf('<svg')).replace(/^<svg[^>]*>/, (root) => root.replace(/\s(?:width|height)="[^"]*"/g, ''))
  const tinted = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><mask id="tint" mask-type="alpha">${shape}</mask><rect width="100" height="100" fill="${visible(mark.colour)}" mask="url(#tint)"/></svg>`
  return <img src={`${SVG_DATA}${btoa(tinted)}`} width={size} height={size} alt="" style={{ flexShrink: 0 }} />
}
