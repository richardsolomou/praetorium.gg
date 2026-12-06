import type { CSSProperties } from 'react'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import satori, { init as initLayout, type Font } from 'satori/standalone'
import display500 from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-500-normal.woff?inline'
import display500Extended from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-ext-500-normal.woff?inline'
import display700 from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-700-normal.woff?inline'
import display700Extended from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-ext-700-normal.woff?inline'
import heading700 from '@fontsource/barlow/files/barlow-latin-700-normal.woff?inline'
import heading700Extended from '@fontsource/barlow/files/barlow-latin-ext-700-normal.woff?inline'
import logo from '../../public/logo.svg?raw'
import { PREVIEW_SIZE, type PreviewCard, type PreviewFaction, SITE } from '../contracts/linkPreview'
import { notFound } from './notFound'

/** Renders at once, and renders waiting behind them, before a request is turned away. */
const RENDERS_AT_ONCE = 2
const RENDERS_WAITING = 16

const COLOR = {
  void: '#0f1113',
  edge: '#28323a',
  bone: '#e7ece9',
  dim: '#a6b0ae',
  faint: '#86918f',
  sides: ['#f57a7a', '#5fc8ea'],
} as const

/**
 * Satori draws only static faces, so the card uses the interface fonts' static instances. Fontsource splits a
 * face by script, and satori falls back between families rather than within one.
 */
const FAMILY = 'Sofia Sans Semi Condensed'
const EXTENDED = 'Sofia Sans Semi Condensed Extended'
const HEADING = 'Barlow'
const HEADING_EXTENDED = 'Barlow Extended'
/** Headings, figures and the wordmark, as the interface sets them. */
const heading = { fontFamily: `${HEADING}, ${HEADING_EXTENDED}`, fontWeight: 700 } as const

const bytes = (dataUrl: string) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')

let ready: Promise<Font[]> | undefined

/** The rasteriser and fonts are prepared when a preview is first requested. */
function prepare() {
  ready ??= (async () => {
    const [{ default: resvg }, { default: layout }] = await Promise.all([
      import('@resvg/resvg-wasm/index_bg.wasm?inline'),
      import('satori/layout.wasm?inline'),
    ])
    await Promise.all([initWasm(bytes(resvg)), initLayout(bytes(layout))])
    return [
      { data: display500, weight: 500 as const, name: FAMILY },
      { data: display500Extended, weight: 500 as const, name: EXTENDED },
      { data: display700, weight: 700 as const, name: FAMILY },
      { data: display700Extended, weight: 700 as const, name: EXTENDED },
      { data: heading700, weight: 700 as const, name: HEADING },
      { data: heading700Extended, weight: 700 as const, name: HEADING_EXTENDED },
    ].map(({ data, ...font }) => ({ ...font, data: bytes(data), style: 'normal' as const }))
  })()
  return ready
}

/** The card as SVG. Text is drawn as glyph outlines, so nothing a player typed reaches the markup as text. */
export async function previewSvg(card: PreviewCard) {
  return satori(<Frame card={card} />, { ...PREVIEW_SIZE, fonts: await prepare() })
}

export async function renderPreview(card: PreviewCard) {
  const renderer = new Resvg(await previewSvg(card))
  const image = renderer.render()
  try {
    return Buffer.from(image.asPng())
  } finally {
    image.free()
    renderer.free()
  }
}

let running = 0
const waiting: (() => void)[] = []

/** Hands a finished render's slot straight to the next one waiting, so a new arrival cannot slip in between. */
function release() {
  const next = waiting.shift()
  if (next) next()
  else running -= 1
}

/**
 * Whether a render may start, waiting for a slot while all of them are busy.
 *
 * Rendering is CPU work on the request thread, and a crawler unfurling a busy channel
 * can ask for many at once, so the work is bounded rather than left to pile up.
 */
async function slot() {
  if (running < RENDERS_AT_ONCE) {
    running += 1
    return true
  }
  if (waiting.length >= RENDERS_WAITING) return false
  await new Promise<void>((resolve) => waiting.push(resolve))
  return true
}

/**
 * The response for one preview image.
 *
 * `load` answers null for anything a reader without an account may not see, which is
 * the same 404 as a link to nothing: a preview never says more than the page would.
 * Revocable player content uses a zero max age so every request rechecks publication.
 */
export async function previewResponse(load: () => Promise<{ card: PreviewCard; maxAge: number } | null>) {
  if (!(await slot())) return new Response('Busy', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } })
  try {
    const found = await load()
    if (!found) return notFound()
    const png = await renderPreview(found.card)
    return new Response(png, {
      headers: {
        'Cache-Control': found.maxAge === 0 ? 'no-store' : `public, max-age=${found.maxAge}`,
        'Content-Type': 'image/png',
        'Content-Length': String(png.byteLength),
      },
    })
  } finally {
    release()
  }
}

const LOGO = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`

const svgUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

/** One inch of table at the card's scale: the battle mat's square. */
const INCH = 45

/** A battle mat's grid, strongest at the right edge and gone before the middle, so it never sits under the text. */
const GRID = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${PREVIEW_SIZE.width}" height="${PREVIEW_SIZE.height}">
  <defs>
    <pattern id="square" width="${INCH}" height="${INCH}" patternUnits="userSpaceOnUse" x="15">
      <path d="M${INCH} 0H0V${INCH}" fill="none" stroke="${COLOR.bone}"/>
    </pattern>
    <linearGradient id="fade"><stop offset="0.35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="edge"><rect width="100%" height="100%" fill="url(#fade)"/></mask>
  </defs>
  <rect width="100%" height="100%" fill="url(#square)" opacity="0.07" mask="url(#edge)"/>
</svg>`)

/** The logo's arena ring in outline, drawn large behind a card as a watermark. */
const RING = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="${COLOR.bone}">
  <path stroke-width="2.2" stroke-linecap="round" d="M19.76 11.94a23.5 23.5 0 0 1 24.48 0m7.82 7.82a23.5 23.5 0 0 1 0 24.48m-7.82 7.82a23.5 23.5 0 0 1-24.48 0m-7.82-7.82a23.5 23.5 0 0 1 0-24.48"/>
  <path stroke-width="1.6" d="M16.5 25.5h9v-9m22 9h-9v-9m9 22h-9v9m-22-9h9v9"/>
  <circle cx="32" cy="32" r="4.6" stroke-width="1.4"/>
</svg>`)

const clip: CSSProperties = { display: 'block', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }

/** A colour faded towards nothing, for glows. */
const faded = (colour: string, percent: number) => `color-mix(in srgb, ${colour} ${percent}%, transparent)`
const glow = (colour: string, percent: number, at: string, reach: string) =>
  `radial-gradient(circle at ${at}, ${faded(colour, percent)} 0%, transparent ${reach})`

type BattleCard = Extract<PreviewCard, { kind: 'battle' }>

const HEX = /^#[0-9a-f]{6}$/i

const luminance = (hex: string) => {
  const channel = (at: number) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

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
function visible(colour: string) {
  if (!HEX.test(colour)) return COLOR.bone
  let lifted = colour
  for (let share = 0.1; luminance(lifted) < 0.12 && share <= 1; share += 0.1) lifted = mix(colour, COLOR.bone, share)
  return lifted
}

/** The faction a card is about, for a list, a reference card, or a faction's own page. */
const cardFaction = (card: PreviewCard): PreviewFaction | null =>
  card.kind === 'roster' || card.kind === 'reference' || card.kind === 'page' ? card.mark : null

/** An icon's own `<svg>` element, sized to fill its box, or null for an icon that is not an SVG data URL. */
function iconElement(icon: string) {
  const encoded = icon.match(/^data:image\/svg\+xml;base64,(.+)$/)?.[1]
  if (!encoded) return null
  const markup = Buffer.from(encoded, 'base64').toString('utf8')
  const start = markup.search(/<svg[\s>]/)
  const end = markup.lastIndexOf('</svg>')
  if (start < 0 || end < start) return null
  return markup
    .slice(start, end + 6)
    .replace(
      /^<svg([^>]*)>/,
      (_, attributes: string) => `<svg${attributes.replace(/\s(width|height)="[^"]*"/g, '')} width="100" height="100">`,
    )
}

/**
 * A faction's icon filled with one colour. The icons arrive in whatever colours their source drew them, so the card
 * floods the icon's own shape with the colour, as the interface's mask does. The rasteriser draws no image nested
 * inside an image, so the icon's markup goes in whole rather than by reference.
 */
function tintedIcon(icon: string, colour: string) {
  const element = iconElement(icon)
  return element
    ? svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
  <filter id="tint"><feFlood flood-color="${visible(colour)}"/><feComposite in2="SourceAlpha" operator="in"/></filter>
  <g filter="url(#tint)">${element}</g>
</svg>`)
    : null
}

function FactionIcon({ mark, size }: { mark: PreviewFaction | null | undefined; size: number }) {
  const src = mark?.icon ? tintedIcon(mark.icon, mark.colour) : null
  return src ? <img src={src} width={size} height={size} alt="" style={{ flexShrink: 0 }} /> : null
}

/** A side's colour: its first player's, as the battle page paints it, or the stock side colour while it is empty. */
const sideAccent = (side: BattleCard['sides'][number] | undefined, index: 0 | 1) => side?.armies[0]?.colour ?? COLOR.sides[index]

/** The two colours a card's top rule and glows are drawn in: the sides' for a battle, the player's own, else the logo's red and blue. */
function accents(card: PreviewCard): [string, string] {
  if (card.kind === 'battle') return [sideAccent(card.sides[0], 0), sideAccent(card.sides[1], 1)]
  if (card.kind === 'player') return [card.colour, card.colour]
  const faction = cardFaction(card)
  if (faction) return [visible(faction.colour), visible(faction.colour)]
  return [COLOR.sides[0], COLOR.sides[1]]
}

function backdrop(card: PreviewCard, [first, second]: [string, string]) {
  if (card.kind === 'battle') return `${glow(first, 22, '0% 50%', '55%')}, ${glow(second, 22, '100% 50%', '55%')}`
  if (card.kind === 'player' || cardFaction(card)) return glow(first, 16, '100% 50%', '60%')
  return `${glow(second, 10, '100% 100%', '55%')}, ${glow(first, 10, '100% 0%', '45%')}`
}

const KIND_LABEL = { roster: 'Army list', player: 'Player', site: null } as const

function label(card: PreviewCard) {
  if (card.kind === 'battle') return card.stage
  if (card.kind === 'reference') return `${card.label} · ${card.faction}`
  if (card.kind === 'page') return card.section
  return KIND_LABEL[card.kind]
}

function Frame({ card }: { card: PreviewCard }) {
  const tag = label(card)
  const colours = accents(card)
  const faction = cardFaction(card)
  const watermark = (faction?.icon ? tintedIcon(faction.icon, faction.colour) : null) ?? RING
  return (
    <div
      style={{
        ...PREVIEW_SIZE,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        padding: '56px 72px 52px',
        backgroundColor: COLOR.void,
        backgroundImage: backdrop(card, colours),
        position: 'relative',
        color: COLOR.bone,
        fontFamily: `${FAMILY}, ${EXTENDED}`,
      }}
    >
      <img src={GRID} {...PREVIEW_SIZE} alt="" style={{ position: 'absolute', left: 0, top: 0 }} />
      {/* The site card already shows the logo whole, and a battle's middle is its score. */}
      {card.kind === 'battle' || card.kind === 'site' ? null : (
        <img
          src={watermark}
          width={640}
          height={640}
          alt=""
          style={{ position: 'absolute', right: -170, top: -5, opacity: watermark === RING ? 0.045 : 0.09 }}
        />
      )}
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: PREVIEW_SIZE.width, height: 8 }}>
        <div style={{ display: 'flex', flexGrow: 1, backgroundColor: colours[0] }} />
        <div style={{ display: 'flex', flexGrow: 1, backgroundColor: colours[1] }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, height: 44 }}>
        {/* A list names its faction beside the icon in its body instead. */}
        {card.kind === 'roster' ? null : <FactionIcon mark={faction} size={40} />}
        {tag ? (
          <span
            style={{
              ...clip,
              maxWidth: 1056,
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: 4,
              textTransform: 'uppercase',
              color: COLOR.dim,
            }}
          >
            {tag}
          </span>
        ) : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center' }}>
        <Body card={card} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <img src={LOGO} width={48} height={48} alt="" />
        <span style={{ ...heading, fontSize: 28, letterSpacing: 6, textTransform: 'uppercase' }}>{SITE.name}</span>
      </div>
    </div>
  )
}

function Body({ card }: { card: PreviewCard }) {
  if (card.kind === 'battle') return <Battle card={card} />
  if (card.kind === 'roster')
    return (
      <Headline
        title={card.name}
        lead={card.faction}
        leadMark={card.mark}
        detail={card.detachments}
        figure={card.points}
        spent={card.spent}
      />
    )
  if (card.kind === 'player') return <Headline title={card.name} colour={card.colour} lead={card.record} detail={card.rank} />
  if (card.kind === 'reference') return <Headline title={card.name} figure={card.points} />
  if (card.kind === 'page') return <Headline title={card.title} detail={card.description} wrap />
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 56 }}>
      <img src={LOGO} width={200} height={200} alt="" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, width: 780 }}>
        <span style={{ ...heading, display: 'block', lineClamp: 3, fontSize: 68, lineHeight: 1.02 }}>{card.title}</span>
        <span style={{ display: 'block', lineClamp: 3, fontSize: 34, fontWeight: 500, color: COLOR.dim }}>{card.description}</span>
      </div>
    </div>
  )
}

const METER_WIDTH = 360

function Headline({
  title,
  colour = COLOR.bone,
  lead = null,
  leadMark = null,
  detail = null,
  figure = null,
  spent = null,
  wrap = false,
}: {
  title: string
  colour?: string
  lead?: string | null
  /** The faction `lead` names, drawn as its icon before it. */
  leadMark?: PreviewFaction | null
  /** Wrapped to two lines when `wrap`, else cut to one. */
  detail?: string | null
  figure?: string | null
  spent?: { points: number; limit: number } | null
  wrap?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 1000 }}>
      <span style={{ ...heading, display: 'block', lineClamp: 2, fontSize: 84, lineHeight: 1, letterSpacing: -1, color: colour }}>
        {title}
      </span>
      {lead ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 6 }}>
          <FactionIcon mark={leadMark} size={44} />
          <span style={{ ...clip, fontSize: 38, fontWeight: 500 }}>{lead}</span>
        </div>
      ) : null}
      {detail ? (
        <span style={{ ...(wrap ? { display: 'block', lineClamp: 2 } : clip), fontSize: 34, fontWeight: 500, color: COLOR.dim }}>
          {detail}
        </span>
      ) : null}
      {figure ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 24, marginTop: 10 }}>
          <span style={{ ...heading, fontSize: 48 }}>{figure}</span>
          {spent && spent.limit > 0 ? (
            <div style={{ display: 'flex', width: METER_WIDTH, height: 10, borderRadius: 5, backgroundColor: COLOR.edge }}>
              <div
                style={{
                  display: 'flex',
                  width: Math.round((METER_WIDTH * Math.min(spent.points, spent.limit)) / spent.limit),
                  borderRadius: 5,
                  backgroundColor: COLOR.bone,
                }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function Battle({ card }: { card: BattleCard }) {
  const [left, right] = card.sides
  const scored = card.sides.every((side) => side.score !== null)
  const pair = card.sides.some((side) => side.armies.length > 1)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: pair ? 10 : 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <Side side={left} index={0} />
        <Side side={right} index={1} />
      </div>
      {/* The score has a row of its own, so neither a long name nor a three-digit score can run into the other. */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: pair ? 110 : 124 }}>
        {scored ? (
          <>
            <span style={{ ...heading, fontSize: pair ? 110 : 124, lineHeight: 1, color: sideAccent(left, 0) }}>{left?.score ?? 0}</span>
            <span style={{ fontSize: 70, fontWeight: 700, lineHeight: 1, color: COLOR.faint, padding: '0 24px' }}>–</span>
            <span style={{ ...heading, fontSize: pair ? 110 : 124, lineHeight: 1, color: sideAccent(right, 1) }}>{right?.score ?? 0}</span>
          </>
        ) : (
          <span style={{ ...heading, fontSize: 80, lineHeight: 1, color: COLOR.faint }}>vs</span>
        )}
      </div>
      {card.status || card.footer ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          {card.status ? <span style={{ ...clip, maxWidth: 1056, fontSize: 36, fontWeight: 500 }}>{card.status}</span> : null}
          {card.footer ? (
            <span style={{ ...clip, maxWidth: 1056, fontSize: 28, fontWeight: 500, color: COLOR.faint }}>{card.footer}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const SIDE_WIDTH = 500

function Side({ side, index }: { side: BattleCard['sides'][number] | undefined; index: 0 | 1 }) {
  const armies = side?.armies ?? []
  const pair = armies.length > 1
  const align = index === 0 ? 'flex-start' : 'flex-end'
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: pair ? 6 : 2,
        width: SIDE_WIDTH,
        alignItems: align,
        borderTop: `4px solid ${sideAccent(side, index)}`,
        paddingTop: pair ? 10 : 16,
      }}
    >
      {armies.map((army) => (
        <div key={army.player} style={{ display: 'flex', flexDirection: 'column', alignItems: align }}>
          {/* A pair shares the height one player has, so each of them keeps to a line; a name with no spaces breaks inside the word. */}
          <span
            style={{
              ...(pair ? clip : { display: 'block', lineClamp: 2, wordBreak: 'break-word', textAlign: index === 0 ? 'left' : 'right' }),
              maxWidth: SIDE_WIDTH,
              ...heading,
              fontSize: pair ? 36 : 50,
              lineHeight: 1.05,
              color: army.colour ?? COLOR.sides[index],
            }}
          >
            {army.player}
          </span>
          {army.faction ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexDirection: index === 0 ? 'row' : 'row-reverse' }}>
              <FactionIcon mark={army.mark} size={pair ? 30 : 36} />
              <span style={{ ...clip, maxWidth: SIDE_WIDTH - 46, fontSize: pair ? 28 : 34, fontWeight: 500, color: COLOR.dim }}>
                {army.faction}
              </span>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}
