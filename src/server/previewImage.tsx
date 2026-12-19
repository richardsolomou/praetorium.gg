import type { CSSProperties, ReactNode } from 'react'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import satori, { init as initLayout, type Font } from 'satori/standalone'
import display500 from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-500-normal.woff?inline'
import display500Extended from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-ext-500-normal.woff?inline'
import display700 from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-700-normal.woff?inline'
import display700Extended from '@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-ext-700-normal.woff?inline'
import heading700 from '@fontsource/barlow/files/barlow-latin-700-normal.woff?inline'
import heading700Extended from '@fontsource/barlow/files/barlow-latin-ext-700-normal.woff?inline'
import { PREVIEW_SIZE, type PreviewCard, type PreviewFaction, type PreviewScreen, SITE } from '../contracts/linkPreview'
import { notFound } from './notFound'
import {
  clip,
  COLOR,
  column,
  drawable,
  EXTENDED,
  FactionIcon,
  FAMILY,
  heading,
  HEADING,
  HEADING_EXTENDED,
  LOGO,
  row,
  visible,
} from './previewParts'
import { Phone } from './previewScreens'

/** Renders at once, and renders waiting behind them, before a request is turned away. */
const RENDERS_AT_ONCE = 2
const RENDERS_WAITING = 16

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
  return satori(<Card card={card} />, { ...PREVIEW_SIZE, fonts: await prepare() })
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

const svgUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

/** The logo's arena ring in outline, drawn large behind a card as a watermark. */
const RING = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="${COLOR.bone}">
  <path stroke-width="2.2" stroke-linecap="round" d="M19.76 11.94a23.5 23.5 0 0 1 24.48 0m7.82 7.82a23.5 23.5 0 0 1 0 24.48m-7.82 7.82a23.5 23.5 0 0 1-24.48 0m-7.82-7.82a23.5 23.5 0 0 1 0-24.48"/>
  <path stroke-width="1.6" d="M16.5 25.5h9v-9m22 9h-9v-9m9 22h-9v9m-22-9h9v9"/>
  <circle cx="32" cy="32" r="4.6" stroke-width="1.4"/>
</svg>`)

/** A colour faded towards nothing, for glows. */
const faded = (colour: string, percent: number) => `color-mix(in srgb, ${colour} ${percent}%, transparent)`
const glow = (colour: string, percent: number, at: string, reach: string) =>
  `radial-gradient(circle at ${at}, ${faded(colour, percent)} 0%, transparent ${reach})`

type BattleCard = Extract<PreviewCard, { kind: 'battle' }>
/** A card about one thing a page holds, drawn in the frame; the general card and the site's own pages show a phone instead. */
type FramedCard = Exclude<PreviewCard, { kind: 'site' }>

/** The faction a card is about, for a list, a reference card, or a faction's own page. */
const cardFaction = (card: PreviewCard): PreviewFaction | null =>
  card.kind === 'roster' || card.kind === 'reference' || card.kind === 'page' ? card.mark : null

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

const KIND_LABEL = { roster: 'Army list', player: 'Player' } as const

function label(card: FramedCard) {
  if (card.kind === 'battle') return card.stage
  if (card.kind === 'reference') return `${card.label} · ${card.faction}`
  if (card.kind === 'page') return card.section
  if (card.kind === 'player') return card.label ?? KIND_LABEL.player
  return KIND_LABEL[card.kind]
}

function Card({ card }: { card: PreviewCard }) {
  if (card.kind === 'site') return <PhoneFrame title={card.title} description={card.description} screen="battle" />
  if (card.kind === 'page' && card.screen)
    return <PhoneFrame section={card.section} title={card.title} description={card.description} screen={card.screen} mark={card.mark} />
  return <Frame card={card} />
}

function Frame({ card }: { card: FramedCard }) {
  const tag = label(card)
  const colours = accents(card)
  const faction = cardFaction(card)
  const watermark: CSSProperties = { position: 'absolute', right: -170, top: -5 }
  return (
    <div
      style={{
        ...PREVIEW_SIZE,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        padding: '64px 72px 56px',
        backgroundColor: COLOR.void,
        backgroundImage: backdrop(card, colours),
        position: 'relative',
        color: COLOR.bone,
        fontFamily: `${FAMILY}, ${EXTENDED}`,
      }}
    >
      {/* Each side's first army with an icon stands behind its own edge in its player's colour, clear of the score. */}
      {card.kind === 'battle'
        ? ([0, 1] as const).map((index) => (
            <FactionIcon
              key={index}
              mark={card.sides[index]?.armies.find((army) => drawable(army.mark))?.mark}
              size={520}
              style={{
                position: 'absolute',
                top: 55,
                ...(index === 0 ? { left: -190 } : { right: -190 }),
                opacity: 0.08,
                backgroundColor: sideAccent(card.sides[index], index),
              }}
            />
          ))
        : null}
      {card.kind === 'battle' ? null : drawable(faction) ? (
        <FactionIcon mark={faction} size={640} style={{ ...watermark, opacity: 0.09 }} />
      ) : (
        <img src={RING} width={640} height={640} alt="" style={{ ...watermark, opacity: 0.045 }} />
      )}
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: PREVIEW_SIZE.width, height: 8 }}>
        <div style={{ display: 'flex', flexGrow: 1, backgroundColor: colours[0] }} />
        <div style={{ display: 'flex', flexGrow: 1, backgroundColor: colours[1] }} />
      </div>
      <Wordmark />
      <div style={{ ...column, flexGrow: 1, justifyContent: 'center', gap: 20 }}>
        <div style={{ ...row, gap: 14, height: 40 }}>
          {/* A list names its faction beside the icon in its body instead. */}
          {card.kind === 'roster' ? null : <FactionIcon mark={faction} size={36} />}
          {tag ? <span style={{ ...clip, maxWidth: 1056, ...sectionLabel }}>{tag}</span> : null}
        </div>
        <Body card={card} />
      </div>
    </div>
  )
}

/** The logo and name every card opens with, where the app's own masthead puts them. */
function Wordmark() {
  return (
    <div style={{ ...row, gap: 16 }}>
      <img src={LOGO} width={44} height={44} alt="" />
      <span style={{ ...heading, fontSize: 26, letterSpacing: 6, textTransform: 'uppercase' }}>{SITE.name}</span>
    </div>
  )
}

/** What a card is, above its name, in the green the app marks its current section with. */
const sectionLabel: CSSProperties = { fontSize: 26, fontWeight: 700, letterSpacing: 4, textTransform: 'uppercase', color: COLOR.fieldGreen }

function Body({ card }: { card: FramedCard }) {
  if (card.kind === 'battle') return <Battle card={card} />
  if (card.kind === 'roster')
    return (
      <Headline
        title={card.name}
        lead={card.faction}
        leadMark={card.mark}
        detail={card.detachments}
        footer={card.spent && card.spent.limit > 0 ? <Points {...card.spent} /> : card.points ? <Chip>{card.points}</Chip> : null}
      />
    )
  if (card.kind === 'player')
    return <Headline title={card.name} colour={card.colour} footer={card.record || card.rank ? <PlayerStats {...card} /> : null} />
  if (card.kind === 'reference') return <Headline title={card.name} footer={card.points ? <Chip>{card.points}</Chip> : null} />
  return <Headline title={card.title} detail={card.description} wrap />
}

const TEXT_WIDTH = 620

/**
 * The general card, or a site page's, as the App Store screenshots show the app: words on the left, and a phone on the
 * right, tilted and cut off by the bottom edge, showing the screen the page is about.
 */
function PhoneFrame({
  section = null,
  title,
  description,
  screen,
  mark = null,
}: {
  section?: string | null
  title: string
  description: string
  screen: PreviewScreen
  mark?: PreviewFaction | null
}) {
  const [red, blue] = COLOR.sides
  // A faction's screen glows in its own colour; every other screen in the logo's blue and red.
  const [near, far] = screen === 'faction' && mark ? [visible(mark.colour), visible(mark.colour)] : [blue, red]
  return (
    <div
      style={{
        ...PREVIEW_SIZE,
        ...column,
        position: 'relative',
        overflow: 'hidden',
        padding: '64px 72px',
        backgroundColor: COLOR.void,
        backgroundImage: `${glow(near, 18, '78% 40%', '45%')}, ${glow(far, 16, '62% 100%', '45%')}`,
        color: COLOR.bone,
        fontFamily: `${FAMILY}, ${EXTENDED}`,
      }}
    >
      <Wordmark />
      <div style={{ ...column, flexGrow: 1, justifyContent: 'center', gap: 18, width: TEXT_WIDTH }}>
        {section ? <span style={{ ...clip, ...sectionLabel }}>{section}</span> : null}
        <span style={{ ...heading, display: 'block', lineClamp: 2, fontSize: 72, lineHeight: 1.02, letterSpacing: -1 }}>{title}</span>
        <span style={{ display: 'block', lineClamp: 2, fontSize: 32, fontWeight: 500, lineHeight: 1.2, color: COLOR.dim }}>
          {description}
        </span>
      </div>
      <Phone screen={screen} faction={{ name: title, mark }} style={{ left: 760, top: 70, transform: 'rotate(-6deg)' }} />
    </div>
  )
}

function Headline({
  title,
  colour = COLOR.bone,
  lead = null,
  leadMark = null,
  detail = null,
  footer = null,
  wrap = false,
}: {
  title: string
  colour?: string
  lead?: string | null
  /** The faction `lead` names, drawn as its icon before it. */
  leadMark?: PreviewFaction | null
  /** Wrapped to two lines when `wrap`, else cut to one. */
  detail?: string | null
  /** The figures under the words, drawn as the app draws them. */
  footer?: ReactNode
  wrap?: boolean
}) {
  return (
    <div style={{ ...column, gap: 12, width: 1000 }}>
      <span style={{ ...heading, display: 'block', lineClamp: 2, fontSize: 84, lineHeight: 1, letterSpacing: -1, color: colour }}>
        {title}
      </span>
      {lead ? (
        <div style={{ ...row, gap: 14, marginTop: 6 }}>
          <FactionIcon mark={leadMark} size={44} />
          <span style={{ ...clip, fontSize: 38, fontWeight: 500 }}>{lead}</span>
        </div>
      ) : null}
      {detail ? (
        <span style={{ ...(wrap ? { display: 'block', lineClamp: 2 } : clip), fontSize: 34, fontWeight: 500, color: COLOR.dim }}>
          {detail}
        </span>
      ) : null}
      {footer ? <div style={{ ...row, marginTop: 14 }}>{footer}</div> : null}
    </div>
  )
}

/** A figure in a raised box, as the app sets a datasheet's points. */
function Chip({ children }: { children: string }) {
  return (
    <span
      style={{
        ...heading,
        fontSize: 40,
        padding: '6px 18px',
        borderRadius: 10,
        border: `2px solid ${COLOR.edge}`,
        backgroundColor: COLOR.raised,
      }}
    >
      {children}
    </span>
  )
}

const METER_WIDTH = 420

/** A list's points as the army builder's footer shows them: spent over the limit, a meter, and what is left or over. */
function Points({ points, limit }: { points: number; limit: number }) {
  const over = points > limit
  const meter = over ? COLOR.rust : COLOR.fieldGreen
  return (
    <div style={{ ...column, gap: 10 }}>
      <div style={{ ...row, alignItems: 'flex-end' }}>
        <span style={{ ...heading, fontSize: 64, lineHeight: 1 }}>{points.toLocaleString('en')}</span>
        <span style={{ ...heading, fontSize: 36, lineHeight: 1.1, color: COLOR.dim }}>/{limit.toLocaleString('en')}</span>
      </div>
      <div style={{ ...row, width: METER_WIDTH, height: 10, borderRadius: 5, backgroundColor: COLOR.edge }}>
        <div
          style={{
            width: Math.round((METER_WIDTH * Math.min(points, limit)) / limit),
            height: 10,
            borderRadius: 5,
            backgroundColor: meter,
          }}
        />
      </div>
      <span style={{ fontSize: 26, fontWeight: 500, color: over ? COLOR.rust : COLOR.mapGreen }}>
        {over ? `${(points - limit).toLocaleString('en')} over` : `${(limit - points).toLocaleString('en')} left`}
      </span>
    </div>
  )
}

/** A player's record and leaderboard place as stat boxes, the way a datasheet's characteristics sit in the app. */
function PlayerStats({ record, rank }: Pick<Extract<PreviewCard, { kind: 'player' }>, 'record' | 'rank'>) {
  const stats = [
    ...(record ? ([['Won', record.won], ['Lost', record.lost], ...(record.drawn ? [['Drawn', record.drawn] as const] : [])] as const) : []),
    ...(rank ? [[`Rank of ${rank.of.toLocaleString('en')}`, `#${rank.place}`] as const] : []),
  ]
  return (
    <div style={{ ...row, gap: 14 }}>
      {stats.map(([name, value]) => (
        <div
          key={name}
          style={{
            ...column,
            alignItems: 'center',
            minWidth: 130,
            padding: '10px 20px',
            borderRadius: 12,
            border: `2px solid ${COLOR.edge}`,
            backgroundColor: COLOR.panel,
          }}
        >
          <span style={{ fontSize: 22, fontWeight: 500, color: COLOR.dim }}>{name}</span>
          <span style={{ ...heading, fontSize: 52, lineHeight: 1.05 }}>{value}</span>
        </div>
      ))}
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
