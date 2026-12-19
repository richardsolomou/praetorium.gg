/**
 * PROTOTYPE, throwaway: three directions for the general and page link-preview cards, styled after the
 * App Store screenshots. Renders PNGs to /tmp/og/proto. Run: pnpm tsx scripts/prototype-preview-cards.tsx
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { CSSProperties, ReactNode } from 'react'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import satori from 'satori'

const require = createRequire(import.meta.url)
const file = (id: string) => readFileSync(require.resolve(id))
const OUT = '/tmp/og/proto'
const W = 1200
const H = 630

const C = {
  void: '#0f1113',
  panel: '#141a1e',
  raised: '#1b2328',
  edge: '#28323a',
  bone: '#e7ece9',
  dim: '#a6b0ae',
  faint: '#86918f',
  red: '#f57a7a',
  blue: '#5fc8ea',
  green: '#9bd0a9',
  map: '#4fbf6a',
}
const heading = { fontFamily: 'Barlow', fontWeight: 700 } as const
const LOGO = `data:image/svg+xml;base64,${readFileSync('public/logo.svg').toString('base64')}`
const row: CSSProperties = { display: 'flex', alignItems: 'center' }
const col: CSSProperties = { display: 'flex', flexDirection: 'column' }

/* ---------- App screens, drawn at 360px wide like the iPhone screenshots ---------- */

function Masthead() {
  return (
    <div style={{ ...row, justifyContent: 'space-between', padding: '14px 16px', borderBottom: `1px solid ${C.edge}` }}>
      <div style={{ ...row, gap: 8 }}>
        <img src={LOGO} width={26} height={26} />
        <span style={{ ...heading, fontSize: 17, letterSpacing: 2 }}>PRAETORIUM</span>
      </div>
      <div style={{ ...row, justifyContent: 'center', width: 28, height: 28, borderRadius: 14, border: `1px solid ${C.edge}`, fontSize: 13 }}>K</div>
    </div>
  )
}

function ScoreboardScreen() {
  return (
    <div style={{ ...col, width: 360, backgroundColor: C.void, color: C.bone }}>
      <Masthead />
      <div style={{ ...row, justifyContent: 'space-between', padding: '14px 16px', borderBottom: `1px solid ${C.edge}` }}>
        <div style={{ ...col }}>
          <div style={{ ...row, gap: 6 }}>
            <span style={{ ...heading, fontSize: 40, lineHeight: 1, color: C.red }}>10</span>
            <span style={{ fontSize: 13, color: C.dim }}>3 CP</span>
          </div>
          <div style={{ width: 44, height: 3, marginTop: 4, backgroundColor: C.green }} />
        </div>
        <div style={{ ...col, alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: C.dim }}>Round 2 of 5</span>
          <span style={{ ...heading, fontSize: 22 }}>Command</span>
          <span style={{ fontSize: 13, color: C.red }}>Kaelen’s turn</span>
        </div>
        <div style={{ ...row, gap: 6 }}>
          <span style={{ fontSize: 13, color: C.dim }}>3 CP</span>
          <span style={{ ...heading, fontSize: 40, lineHeight: 1, color: C.blue }}>10</span>
        </div>
      </div>
      <div style={{ ...row, margin: '12px 12px 0', padding: 4, borderRadius: 8, backgroundColor: C.raised, fontSize: 14 }}>
        <div style={{ ...row, flexGrow: 1, justifyContent: 'center', gap: 6, padding: '6px 0', borderRadius: 6, backgroundColor: C.panel, border: `1px solid ${C.edge}` }}>
          <div style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.red }} />
          Your side
        </div>
        <div style={{ ...row, flexGrow: 1, justifyContent: 'center', color: C.dim }}>Battle</div>
        <div style={{ ...row, flexGrow: 1, justifyContent: 'center', gap: 6, color: C.dim }}>
          <div style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.blue }} />
          Opponent
        </div>
      </div>
      <div style={{ height: 2, margin: '14px 12px 0', backgroundColor: C.red }} />
      <span style={{ ...heading, fontSize: 24, color: C.red, padding: '10px 12px 0' }}>Kaelen</span>
      <div style={{ ...row, justifyContent: 'space-between', padding: '14px 12px 8px', borderBottom: `1px solid ${C.edge}` }}>
        <span style={{ fontSize: 15 }}>Primary mission</span>
        <span style={{ fontSize: 12, color: C.map, border: `1px solid ${C.map}`, borderRadius: 4, padding: '2px 6px' }}>Take and Hold</span>
      </div>
      <div style={{ ...row, justifyContent: 'space-between', padding: '10px 12px 6px' }}>
        <span style={{ fontSize: 15 }}>Immovable Object</span>
        <span style={{ ...heading, fontSize: 18 }}>12/45</span>
      </div>
      <div style={{ ...row, padding: '0 12px', gap: 4 }}>
        {['5', '7', '–', '–', '–'].map((score, round) => (
          <div
            key={round}
            style={{
              ...col,
              alignItems: 'center',
              flexGrow: 1,
              padding: '6px 0',
              backgroundColor: round === 1 ? C.raised : 'transparent',
              borderBottom: `2px solid ${round === 1 ? C.green : C.edge}`,
            }}
          >
            <span style={{ ...heading, fontSize: 18, color: score === '–' ? C.faint : C.bone }}>{score}</span>
            <span style={{ fontSize: 11, color: round === 1 ? C.green : C.dim }}>R{round + 1}</span>
          </div>
        ))}
      </div>
      {['A Grievous Blow', 'Assassination', 'Engage on All Fronts'].map((name) => (
        <div key={name} style={{ ...row, justifyContent: 'space-between', padding: '12px', borderBottom: `1px solid ${C.edge}` }}>
          <span style={{ fontSize: 15 }}>{name}</span>
          <span style={{ ...heading, fontSize: 18 }}>{name.length % 3 ? '4' : '0'}</span>
        </div>
      ))}
    </div>
  )
}

function RosterScreen() {
  const units = [
    ['Overlord', 'Warlord · Overlord’s blade', '90'],
    ['Royal Warden', 'Relic gauss blaster', '50'],
    ['Skorpekh Lord', 'Enmitic annihilator', '95'],
    ['Immortals ×5', '5x Gauss blaster', '65'],
    ['Necron Warriors ×10', '10x Gauss flayer', '85'],
    ['Canoptek Wraiths ×3', 'Particle caster', '110'],
  ]
  return (
    <div style={{ ...col, width: 360, backgroundColor: C.void, color: C.bone }}>
      <Masthead />
      <div style={{ ...col, padding: '12px', gap: 4, borderBottom: `1px solid ${C.edge}` }}>
        <span style={{ ...heading, fontSize: 20 }}>Dynasty Ascendant</span>
        <span style={{ fontSize: 13, color: C.blue }}>Necrons · Awakened Dynasty</span>
      </div>
      <div style={{ ...row, justifyContent: 'space-between', padding: '12px 12px 6px', borderBottom: `1px solid ${C.green}` }}>
        <span style={{ ...heading, fontSize: 20 }}>Characters</span>
        <span style={{ ...heading, fontSize: 18, color: C.dim }}>235</span>
      </div>
      {units.map(([name, gear, points]) => (
        <div key={name} style={{ ...row, justifyContent: 'space-between', padding: '9px 12px', borderBottom: `1px solid ${C.edge}` }}>
          <div style={{ ...col }}>
            <span style={{ fontSize: 15 }}>{name}</span>
            <span style={{ fontSize: 12, color: C.dim }}>{gear}</span>
          </div>
          <span style={{ ...heading, fontSize: 18 }}>{points}</span>
        </div>
      ))}
      <div style={{ ...row, justifyContent: 'space-between', padding: '12px' }}>
        <div style={{ ...col, gap: 4 }}>
          <div style={{ ...row, alignItems: 'flex-end' }}>
            <span style={{ ...heading, fontSize: 32, lineHeight: 1 }}>1825</span>
            <span style={{ ...heading, fontSize: 18, color: C.dim }}>/2000</span>
          </div>
          <span style={{ fontSize: 12, color: C.map }}>Legal · 175 left</span>
          <div style={{ ...row, width: 200, height: 5, backgroundColor: C.edge }}>
            <div style={{ width: 182, height: 5, backgroundColor: C.green }} />
          </div>
        </div>
        <div style={{ ...row, padding: '10px 16px', borderRadius: 8, backgroundColor: C.green, color: '#0c2014', fontSize: 15 }}>Add units</div>
      </div>
    </div>
  )
}

function DatasheetScreen() {
  const stats = [
    ['M', '5"'],
    ['T', '5'],
    ['SV', '2+'],
    ['W', '4'],
    ['LD', '6+'],
    ['OC', '1'],
  ]
  return (
    <div style={{ ...col, width: 360, backgroundColor: C.void, color: C.bone }}>
      <Masthead />
      <div style={{ ...col, padding: '12px', gap: 2 }}>
        <span style={{ fontSize: 12, color: C.dim, letterSpacing: 2 }}>DATASHEET · NECRONS</span>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={{ ...heading, fontSize: 24 }}>Overlord</span>
          <span style={{ ...heading, fontSize: 20 }}>90 pts</span>
        </div>
      </div>
      <div style={{ ...row, gap: 6, padding: '0 12px 12px' }}>
        {stats.map(([name, value]) => (
          <div key={name} style={{ ...col, alignItems: 'center', flexGrow: 1, padding: '6px 0', borderRadius: 6, border: `1px solid ${C.edge}`, backgroundColor: C.panel }}>
            <span style={{ fontSize: 11, color: C.dim }}>{name}</span>
            <span style={{ ...heading, fontSize: 20 }}>{value}</span>
          </div>
        ))}
      </div>
      <div style={{ ...row, justifyContent: 'space-between', padding: '8px 12px', fontSize: 11, color: C.dim, borderTop: `1px solid ${C.edge}` }}>
        <span>RANGED WEAPONS</span>
        <span>A · BS · S · AP · D</span>
      </div>
      {[
        ['Tachyon arrow', 'D3 · 2+ · 16 · -5 · D6+2'],
        ['Staff of light', '3 · 2+ · 5 · -2 · 1'],
      ].map(([name, line]) => (
        <div key={name} style={{ ...row, justifyContent: 'space-between', padding: '9px 12px', borderTop: `1px solid ${C.edge}` }}>
          <span style={{ fontSize: 15 }}>{name}</span>
          <span style={{ fontSize: 13, color: C.dim }}>{line}</span>
        </div>
      ))}
      <div style={{ ...row, justifyContent: 'space-between', padding: '8px 12px', fontSize: 11, color: C.dim, borderTop: `1px solid ${C.edge}` }}>
        <span>MELEE WEAPONS</span>
        <span>A · WS · S · AP · D</span>
      </div>
      {[
        ['Overlord’s blade', '4 · 2+ · 8 · -3 · 2'],
        ['Voidscythe', '3 · 3+ · 12 · -3 · 3'],
      ].map(([name, line]) => (
        <div key={name} style={{ ...row, justifyContent: 'space-between', padding: '9px 12px', borderTop: `1px solid ${C.edge}` }}>
          <span style={{ fontSize: 15 }}>{name}</span>
          <span style={{ fontSize: 13, color: C.dim }}>{line}</span>
        </div>
      ))}
      <div style={{ ...col, padding: '12px', gap: 6, borderTop: `1px solid ${C.edge}` }}>
        <span style={{ fontSize: 11, color: C.dim }}>ABILITIES</span>
        <span style={{ fontSize: 14 }}>My Will Be Done · Implacable Resilience</span>
      </div>
    </div>
  )
}

type Screen = 'battle' | 'roster' | 'datasheet'
const SCREENS: Record<Screen, () => ReactNode> = { battle: ScoreboardScreen, roster: RosterScreen, datasheet: DatasheetScreen }

/** A phone body around a screen, scaled; the screen's top is the app's own masthead. */
function Phone({ screen, scale = 1, style }: { screen: Screen; scale?: number; style?: CSSProperties }) {
  const Screen = SCREENS[screen]
  return (
    <div
      style={{
        ...col,
        position: 'absolute',
        width: 384,
        height: 760,
        padding: 12,
        borderRadius: 52,
        backgroundColor: '#05070a',
        border: `2px solid ${C.edge}`,
        overflow: 'hidden',
        transform: `scale(${scale})`,
        ...style,
      }}
    >
      <div style={{ ...col, borderRadius: 40, overflow: 'hidden', backgroundColor: C.void, height: 736 }}>
        <div style={{ ...row, justifyContent: 'center', height: 34 }}>
          <div style={{ width: 96, height: 24, borderRadius: 12, backgroundColor: '#05070a' }} />
        </div>
        <Screen />
      </div>
    </div>
  )
}

/* ---------- Card frame pieces ---------- */

type Card = { section: string | null; title: string; description: string; screen: Screen }

const SITE_CARD: Card = {
  section: null,
  title: 'Build your army. Track every battle.',
  description: 'Free Warhammer 40,000 army builder and battle tracker.',
  screen: 'battle',
}
const PAGE_CARDS: Card[] = [
  {
    section: 'Battles',
    title: 'Battle tracker',
    description: 'Track phases, scores and command points with friends.',
    screen: 'battle',
  },
  {
    section: 'Army lists',
    title: 'Army builder',
    description: 'Build lists, check points and legality, share them.',
    screen: 'roster',
  },
  {
    section: 'Faction',
    title: 'Necrons',
    description: 'Army rules, detachments, datasheets, loadouts and points.',
    screen: 'datasheet',
  },
]

function Wordmark({ size = 40 }: { size?: number }) {
  return (
    <div style={{ ...row, gap: size * 0.35 }}>
      <img src={LOGO} width={size} height={size} />
      <span style={{ ...heading, fontSize: size * 0.6, letterSpacing: size * 0.13 }}>PRAETORIUM</span>
    </div>
  )
}

function Canvas({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        ...col,
        width: W,
        height: H,
        position: 'relative',
        overflow: 'hidden',
        color: C.bone,
        fontFamily: 'Sofia Sans Semi Condensed',
        backgroundColor: C.void,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

/** A: one phone on the right, cut off by the bottom edge, words on the left. */
function VariantA({ card }: { card: Card }) {
  return (
    <Canvas
      style={{
        backgroundImage: `radial-gradient(circle at 78% 40%, rgba(95,200,234,0.18) 0%, transparent 45%), radial-gradient(circle at 62% 100%, rgba(245,122,122,0.16) 0%, transparent 45%)`,
      }}
    >
      <div style={{ ...col, position: 'absolute', left: 72, top: 64, width: 620, height: 502, justifyContent: 'space-between' }}>
        <Wordmark size={44} />
        <div style={{ ...col, gap: 18 }}>
          {card.section ? <span style={{ fontSize: 26, fontWeight: 700, letterSpacing: 4, color: C.green }}>{card.section.toUpperCase()}</span> : null}
          <span style={{ ...heading, fontSize: card.section ? 84 : 72, lineHeight: 1, letterSpacing: -1 }}>{card.title}</span>
          <span style={{ fontSize: 32, fontWeight: 500, color: C.dim, lineHeight: 1.2 }}>{card.description}</span>
        </div>
        <div style={{ ...row, gap: 12, fontSize: 22, color: C.faint }}>
          <span>praetorium.gg</span>
          <span>·</span>
          <span>iPhone · Android · Web</span>
        </div>
      </div>
      <Phone screen={card.screen} style={{ left: 760, top: 70, transform: 'rotate(-6deg)' }} />
    </Canvas>
  )
}

/** B: the card is the app on a wide screen: masthead across the top, the screen's content as a wide band, words beneath. */
function VariantB({ card }: { card: Card }) {
  return (
    <Canvas style={{ backgroundColor: C.panel }}>
      <div style={{ ...row, justifyContent: 'space-between', padding: '22px 48px', borderBottom: `1px solid ${C.edge}`, backgroundColor: C.void }}>
        <Wordmark size={40} />
        <div style={{ ...row, gap: 28, fontSize: 24, color: C.dim }}>
          {['Rosters', 'Battles', 'Factions', 'Rules'].map((item) => (
            <span key={item} style={{ color: card.section && item.startsWith(card.section.slice(0, 4)) ? C.bone : C.dim }}>
              {item}
            </span>
          ))}
        </div>
      </div>
      <WideBand screen={card.screen} />
      <div style={{ ...col, padding: '30px 48px 0', gap: 10 }}>
        <div style={{ ...row, gap: 16 }}>
          {card.section ? (
            <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3, color: C.void, backgroundColor: C.green, padding: '4px 10px', borderRadius: 6 }}>
              {card.section.toUpperCase()}
            </span>
          ) : null}
          <span style={{ ...heading, fontSize: 62, lineHeight: 1 }}>{card.title}</span>
        </div>
        <span style={{ fontSize: 30, fontWeight: 500, color: C.dim }}>{card.description}</span>
      </div>
      <div style={{ ...row, gap: 12, position: 'absolute', left: 48, bottom: 32, fontSize: 22, color: C.faint }}>
        <span>praetorium.gg · iPhone · Android · Web</span>
      </div>
    </Canvas>
  )
}

function WideBand({ screen }: { screen: Screen }) {
  const band: CSSProperties = { ...row, height: 300, padding: '0 48px', backgroundColor: C.void, borderBottom: `1px solid ${C.edge}` }
  if (screen === 'battle')
    return (
      <div style={{ ...band, justifyContent: 'space-between', borderTop: `6px solid ${C.red}` }}>
        <div style={{ ...col, gap: 4 }}>
          <span style={{ ...heading, fontSize: 40, color: C.red }}>Kaelen</span>
          <span style={{ fontSize: 24, color: C.dim }}>Necrons · 3 CP</span>
          <span style={{ ...heading, fontSize: 150, lineHeight: 1, color: C.red }}>62</span>
        </div>
        <div style={{ ...col, alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 26, color: C.dim }}>Round 4 of 5</span>
          <span style={{ ...heading, fontSize: 54 }}>Shooting</span>
          <div style={{ ...row, gap: 8, marginTop: 10 }}>
            {[1, 2, 3, 4, 5].map((round) => (
              <div key={round} style={{ width: 56, height: 8, borderRadius: 4, backgroundColor: round <= 3 ? C.green : round === 4 ? C.bone : C.edge }} />
            ))}
          </div>
        </div>
        <div style={{ ...col, gap: 4, alignItems: 'flex-end' }}>
          <span style={{ ...heading, fontSize: 40, color: C.blue }}>Mira</span>
          <span style={{ fontSize: 24, color: C.dim }}>Aeldari · 1 CP</span>
          <span style={{ ...heading, fontSize: 150, lineHeight: 1, color: C.blue }}>58</span>
        </div>
      </div>
    )
  if (screen === 'roster')
    return (
      <div style={{ ...band, gap: 48 }}>
        <div style={{ ...col, gap: 10, width: 420 }}>
          <span style={{ ...heading, fontSize: 40 }}>Dynasty Ascendant</span>
          <span style={{ fontSize: 24, color: C.blue }}>Necrons · Awakened Dynasty</span>
          <div style={{ ...row, alignItems: 'flex-end', marginTop: 16 }}>
            <span style={{ ...heading, fontSize: 96, lineHeight: 1 }}>1825</span>
            <span style={{ ...heading, fontSize: 40, color: C.dim }}>/2000</span>
          </div>
          <div style={{ ...row, width: 380, height: 10, borderRadius: 5, backgroundColor: C.edge }}>
            <div style={{ width: 346, height: 10, borderRadius: 5, backgroundColor: C.green }} />
          </div>
          <span style={{ fontSize: 22, color: C.map }}>Legal · 175 left</span>
        </div>
        <div style={{ ...col, flexGrow: 1 }}>
          {[
            ['Overlord', '90'],
            ['Skorpekh Lord', '95'],
            ['Immortals ×5', '65'],
            ['Necron Warriors ×10', '85'],
            ['Canoptek Wraiths ×3', '110'],
          ].map(([name, points]) => (
            <div key={name} style={{ ...row, justifyContent: 'space-between', padding: '9px 0', borderBottom: `1px solid ${C.edge}` }}>
              <span style={{ fontSize: 26 }}>{name}</span>
              <span style={{ ...heading, fontSize: 28 }}>{points}</span>
            </div>
          ))}
        </div>
      </div>
    )
  return (
    <div style={{ ...band, gap: 40 }}>
      <div style={{ ...col, gap: 14, width: 470 }}>
        <span style={{ fontSize: 20, color: C.dim, letterSpacing: 3 }}>DATASHEET · NECRONS</span>
        <span style={{ ...heading, fontSize: 52 }}>Overlord</span>
        <div style={{ ...row, gap: 8 }}>
          {[
            ['M', '5"'],
            ['T', '5'],
            ['SV', '2+'],
            ['W', '4'],
            ['LD', '6+'],
            ['OC', '1'],
          ].map(([name, value]) => (
            <div key={name} style={{ ...col, alignItems: 'center', width: 66, padding: '8px 0', borderRadius: 8, border: `1px solid ${C.edge}`, backgroundColor: C.panel }}>
              <span style={{ fontSize: 16, color: C.dim }}>{name}</span>
              <span style={{ ...heading, fontSize: 30 }}>{value}</span>
            </div>
          ))}
        </div>
      </div>
      <div style={{ ...col, flexGrow: 1 }}>
        {[
          ['Tachyon arrow', 'D3 · 16 · -5 · D6+2'],
          ['Staff of light', '3 · 5 · -2 · 1'],
          ['Overlord’s blade', '4 · 8 · -3 · 2'],
          ['Voidscythe', '3 · 12 · -3 · 3'],
        ].map(([name, line]) => (
          <div key={name} style={{ ...row, justifyContent: 'space-between', padding: '11px 0', borderBottom: `1px solid ${C.edge}` }}>
            <span style={{ fontSize: 26 }}>{name}</span>
            <span style={{ fontSize: 22, color: C.dim }}>{line}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** C: three phones fanned across the lower half, the page's own screen in the middle, a short headline above. */
function VariantC({ card }: { card: Card }) {
  const order: Screen[] = ['battle', 'roster', 'datasheet']
  const others = order.filter((screen) => screen !== card.screen)
  const scale = 0.78
  return (
    <Canvas
      style={{
        backgroundImage: `linear-gradient(90deg, rgba(245,122,122,0.16) 0%, transparent 35%, transparent 65%, rgba(95,200,234,0.16) 100%)`,
      }}
    >
      <div style={{ ...col, alignItems: 'center', paddingTop: 40, gap: 8 }}>
        <div style={{ ...row, gap: 16 }}>
          <img src={LOGO} width={44} height={44} />
          {card.section ? (
            <span style={{ fontSize: 26, fontWeight: 700, letterSpacing: 4, color: C.green }}>{card.section.toUpperCase()}</span>
          ) : (
            <span style={{ ...heading, fontSize: 26, letterSpacing: 6 }}>PRAETORIUM</span>
          )}
        </div>
        <span style={{ ...heading, fontSize: 60, lineHeight: 1.05 }}>{card.title}</span>
        <span style={{ fontSize: 28, fontWeight: 500, color: C.dim }}>{card.description}</span>
      </div>
      <Phone screen={others[0]} scale={scale} style={{ left: 150, top: 230, transform: `rotate(-10deg) scale(${scale})`, opacity: 0.9 }} />
      <Phone screen={others[1]} scale={scale} style={{ left: 670, top: 230, transform: `rotate(10deg) scale(${scale})`, opacity: 0.9 }} />
      <Phone screen={card.screen} scale={0.86} style={{ left: 408, top: 220, transform: 'scale(0.86)' }} />
    </Canvas>
  )
}

async function main() {
  await initWasm(file('@resvg/resvg-wasm/index_bg.wasm'))
  const font = (path: string) => file(`@fontsource/${path}`)
  const fonts = [
    { name: 'Sofia Sans Semi Condensed', data: font('sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-500-normal.woff'), weight: 500 as const },
    { name: 'Sofia Sans Semi Condensed', data: font('sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-700-normal.woff'), weight: 700 as const },
    { name: 'Barlow', data: font('barlow/files/barlow-latin-700-normal.woff'), weight: 700 as const },
  ].map((entry) => ({ ...entry, style: 'normal' as const }))
  mkdirSync(OUT, { recursive: true })
  const variants = { A: VariantA, B: VariantB, C: VariantC }
  for (const [key, Variant] of Object.entries(variants))
    for (const [index, card] of [SITE_CARD, ...PAGE_CARDS].entries()) {
      const svg = await satori(<Variant card={card} />, { width: W, height: H, fonts })
      const png = new Resvg(svg).render().asPng()
      writeFileSync(`${OUT}/${key}-${index}.png`, png)
    }
  console.log('wrote', OUT)
}

void main()
