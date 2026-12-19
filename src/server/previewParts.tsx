import type { CSSProperties } from 'react'
import logo from '../../public/logo.svg?raw'
import type { PreviewFaction } from '../contracts/linkPreview'
import { relativeLuminance } from '../core/factionColours'

/** The interface's colours a preview card draws with, as DESIGN.md names them. */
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
 * Satori draws only static faces, so the card uses the interface fonts' static instances. Fontsource splits a
 * face by script, and satori falls back between families rather than within one.
 */
export const FAMILY = 'Sofia Sans Semi Condensed'
export const EXTENDED = 'Sofia Sans Semi Condensed Extended'
export const HEADING = 'Barlow'
export const HEADING_EXTENDED = 'Barlow Extended'
/** Headings, figures and the wordmark, as the interface sets them. */
export const heading = { fontFamily: `${HEADING}, ${HEADING_EXTENDED}`, fontWeight: 700 } as const

export const LOGO = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`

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
 * A faction's colour lifted towards Bone until it holds 3:1 against the card's background, as the interface edges a dark
 * mark, so Raven Guard's near-black still draws a rule and an icon a reader can see.
 */
export function visible(colour: string) {
  if (relativeLuminance(colour) === null) return COLOR.bone
  let lifted = colour
  for (let share = 0.1; (relativeLuminance(lifted) ?? 1) < 0.12 && share <= 1; share += 0.1) lifted = mix(colour, COLOR.bone, share)
  return lifted
}

/** Whether the card can draw a faction's icon: only one the instance holds as markup, since a remote address would have the renderer fetch it. */
export const drawable = (mark: PreviewFaction | null | undefined) => mark?.icon?.startsWith('data:image/svg+xml') ?? false

/**
 * A faction's icon filled with one colour, as the interface's mask paints it, whatever colours its source drew it in.
 */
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
