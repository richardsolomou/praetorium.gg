import type { CSSProperties } from 'react'
import type { PreviewFaction, PreviewScreen } from '../contracts/linkPreview'
import { COLOR, FactionIcon, LOGO, clip, column, heading, row, visible } from './previewParts'

/**
 * The phone a general or page card shows, with a made-up app screen as the App Store screenshots show the app.
 *
 * Every name and number on the battle, list and datasheet screens is invented; a faction's screen shows only that
 * faction's own name and icon, so a page about one army never shows another army's unit.
 */

/** The screens' own width, the width of the iPhone screenshots they copy. */
const SCREEN_WIDTH = 360
const BEZEL = 12

const [RED, BLUE] = COLOR.sides
const divider = `1px solid ${COLOR.edge}`
const between: CSSProperties = { ...row, justifyContent: 'space-between' }
const caption: CSSProperties = { fontSize: 12, letterSpacing: 2, color: COLOR.dim }

export function Phone({
  screen,
  faction,
  style,
}: {
  screen: PreviewScreen
  faction: { name: string; mark: PreviewFaction | null }
  style: CSSProperties
}) {
  return (
    <div
      style={{
        ...column,
        position: 'absolute',
        width: SCREEN_WIDTH + 2 * BEZEL,
        height: 760,
        padding: BEZEL,
        borderRadius: 52,
        backgroundColor: '#05070a',
        border: `2px solid ${COLOR.edge}`,
        ...style,
      }}
    >
      <div style={{ ...column, flexGrow: 1, borderRadius: 40, overflow: 'hidden', backgroundColor: COLOR.void, color: COLOR.bone }}>
        <div style={{ ...row, justifyContent: 'center', height: 34, flexShrink: 0 }}>
          <div style={{ width: 96, height: 24, borderRadius: 12, backgroundColor: '#05070a' }} />
        </div>
        <Masthead />
        {screen === 'battle' ? <Scoreboard /> : null}
        {screen === 'roster' ? <ArmyList /> : null}
        {screen === 'reference' ? <Datasheet /> : null}
        {screen === 'faction' ? <Faction {...faction} /> : null}
      </div>
    </div>
  )
}

function Masthead() {
  return (
    <div style={{ ...row, gap: 8, padding: '14px 16px', borderBottom: divider }}>
      <img src={LOGO} width={26} height={26} alt="" />
      <span style={{ ...heading, fontSize: 17, letterSpacing: 2 }}>PRAETORIUM</span>
    </div>
  )
}

const ROUNDS = [
  ['R1', '5'],
  ['R2', '7'],
  ['R3', '–'],
  ['R4', '–'],
  ['R5', '–'],
] as const
const CURRENT_ROUND = 1

/** A battle in its second round, as the first store screenshot shows one. */
function Scoreboard() {
  return (
    <div style={{ ...column }}>
      <div style={{ ...between, padding: '14px 16px', borderBottom: divider }}>
        <div style={{ ...column }}>
          <div style={{ ...row, gap: 6 }}>
            <span style={{ ...heading, fontSize: 40, lineHeight: 1, color: RED }}>17</span>
            <span style={{ fontSize: 13, color: COLOR.dim }}>3 CP</span>
          </div>
          <div style={{ width: 44, height: 3, marginTop: 4, backgroundColor: COLOR.fieldGreen }} />
        </div>
        <div style={{ ...column, alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: COLOR.dim }}>Round 2 of 5</span>
          <span style={{ ...heading, fontSize: 22 }}>Command</span>
          <span style={{ fontSize: 13, color: RED }}>Kaelen’s turn</span>
        </div>
        <div style={{ ...row, gap: 6 }}>
          <span style={{ fontSize: 13, color: COLOR.dim }}>2 CP</span>
          <span style={{ ...heading, fontSize: 40, lineHeight: 1, color: BLUE }}>12</span>
        </div>
      </div>
      <div style={{ ...row, margin: '12px 12px 0', padding: 4, borderRadius: 8, backgroundColor: COLOR.raised, fontSize: 14 }}>
        <SideTab colour={RED} label="Your side" selected />
        <div style={{ ...row, flexGrow: 1, justifyContent: 'center', color: COLOR.dim }}>Battle</div>
        <SideTab colour={BLUE} label="Opponent" />
      </div>
      <div style={{ height: 2, margin: '14px 12px 0', backgroundColor: RED }} />
      <span style={{ ...heading, fontSize: 24, color: RED, padding: '10px 12px 0' }}>Kaelen</span>
      <div style={{ ...between, padding: '14px 12px 8px', borderBottom: divider }}>
        <span style={{ fontSize: 15 }}>Primary mission</span>
        <span style={{ fontSize: 12, color: COLOR.mapGreen, border: `1px solid ${COLOR.mapGreen}`, borderRadius: 4, padding: '2px 6px' }}>
          Take and Hold
        </span>
      </div>
      <div style={{ ...between, padding: '10px 12px 6px' }}>
        <span style={{ fontSize: 15 }}>Primary</span>
        <span style={{ ...heading, fontSize: 18 }}>12/45</span>
      </div>
      <div style={{ ...row, padding: '0 12px', gap: 4 }}>
        {ROUNDS.map(([round, score], index) => (
          <div
            key={round}
            style={{
              ...column,
              alignItems: 'center',
              flexGrow: 1,
              padding: '6px 0',
              backgroundColor: index === CURRENT_ROUND ? COLOR.raised : 'transparent',
              borderBottom: `2px solid ${index === CURRENT_ROUND ? COLOR.fieldGreen : COLOR.edge}`,
            }}
          >
            <span style={{ ...heading, fontSize: 18, color: score === '–' ? COLOR.faint : COLOR.bone }}>{score}</span>
            <span style={{ fontSize: 11, color: index === CURRENT_ROUND ? COLOR.fieldGreen : COLOR.dim }}>{round}</span>
          </div>
        ))}
      </div>
      {[
        ['Secondary missions', '5'],
        ['Command points spent', '2'],
        ['Units destroyed', '3'],
      ].map(([name, figure]) => (
        <div key={name} style={{ ...between, padding: 12, borderBottom: divider }}>
          <span style={{ fontSize: 15 }}>{name}</span>
          <span style={{ ...heading, fontSize: 18 }}>{figure}</span>
        </div>
      ))}
    </div>
  )
}

function SideTab({ colour, label, selected = false }: { colour: string; label: string; selected?: boolean }) {
  return (
    <div
      style={{
        ...row,
        flexGrow: 1,
        justifyContent: 'center',
        gap: 6,
        padding: '6px 0',
        borderRadius: 6,
        color: selected ? COLOR.bone : COLOR.dim,
        ...(selected ? { backgroundColor: COLOR.panel, border: divider } : {}),
      }}
    >
      <div style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colour }} />
      {label}
    </div>
  )
}

const UNITS = [
  ['Captain', 'Warlord · Master-crafted sword', '80'],
  ['Lieutenant', 'Plasma pistol', '65'],
  ['Battleline squad ×10', '10x Bolt rifle', '90'],
  ['Infantry squad ×10', '10x Bolt rifle', '90'],
] as const

/** An army list nearly at its limit, with made-up unit names, so the screen belongs to no real army. */
function ArmyList() {
  return (
    <div style={{ ...column }}>
      <div style={{ ...column, padding: 12, gap: 4, borderBottom: divider }}>
        <span style={{ ...heading, fontSize: 20 }}>Tuesday night list</span>
        <span style={{ fontSize: 13, color: BLUE }}>Strike Force · 2,000 points</span>
      </div>
      <div style={{ ...between, padding: '12px 12px 6px', borderBottom: `1px solid ${COLOR.fieldGreen}` }}>
        <span style={{ ...heading, fontSize: 20 }}>Units</span>
        <span style={{ ...heading, fontSize: 18, color: COLOR.dim }}>325</span>
      </div>
      {UNITS.map(([name, gear, points]) => (
        <div key={name} style={{ ...between, padding: '9px 12px', borderBottom: divider }}>
          <div style={{ ...column }}>
            <span style={{ fontSize: 15 }}>{name}</span>
            <span style={{ fontSize: 12, color: COLOR.dim }}>{gear}</span>
          </div>
          <span style={{ ...heading, fontSize: 18 }}>{points}</span>
        </div>
      ))}
      <div style={{ ...between, padding: 12 }}>
        <div style={{ ...column, gap: 4 }}>
          <div style={{ ...row, alignItems: 'flex-end' }}>
            <span style={{ ...heading, fontSize: 32, lineHeight: 1 }}>1,825</span>
            <span style={{ ...heading, fontSize: 18, color: COLOR.dim }}>/2,000</span>
          </div>
          <span style={{ fontSize: 12, color: COLOR.mapGreen }}>Legal · 175 left</span>
          <div style={{ ...row, width: 200, height: 5, backgroundColor: COLOR.edge }}>
            <div style={{ width: 182, height: 5, backgroundColor: COLOR.fieldGreen }} />
          </div>
        </div>
        <div
          style={{
            ...row,
            padding: '10px 16px',
            borderRadius: 8,
            backgroundColor: COLOR.fieldGreen,
            color: COLOR.fieldGreenInk,
            fontSize: 15,
          }}
        >
          Add units
        </div>
      </div>
    </div>
  )
}

const STATS = [
  ['M', '6"'],
  ['T', '4'],
  ['SV', '3+'],
  ['W', '5'],
  ['LD', '6+'],
  ['OC', '1'],
] as const

const WEAPONS = [
  {
    heading: 'RANGED WEAPONS',
    columns: 'A · BS · S · AP · D',
    rows: [
      ['Master-crafted bolter', '2 · 2+ · 4 · -1 · 2'],
      ['Plasma pistol', '1 · 2+ · 8 · -3 · 2'],
    ],
  },
  {
    heading: 'MELEE WEAPONS',
    columns: 'A · WS · S · AP · D',
    rows: [
      ['Power sword', '6 · 2+ · 5 · -2 · 2'],
      ['Close combat weapon', '5 · 2+ · 4 · 0 · 1'],
    ],
  },
] as const

/** A made-up character's datasheet, its stat line and weapon tables laid out as the reference pages draw them. */
function Datasheet() {
  return (
    <div style={{ ...column }}>
      <div style={{ ...column, padding: 12, gap: 2 }}>
        <span style={caption}>DATASHEET · CHARACTER</span>
        <div style={between}>
          <span style={{ ...heading, fontSize: 24 }}>Captain</span>
          <span style={{ ...heading, fontSize: 20 }}>80 pts</span>
        </div>
      </div>
      <div style={{ ...row, gap: 6, padding: '0 12px 12px' }}>
        {STATS.map(([name, value]) => (
          <div
            key={name}
            style={{
              ...column,
              alignItems: 'center',
              flexGrow: 1,
              padding: '6px 0',
              borderRadius: 6,
              border: divider,
              backgroundColor: COLOR.panel,
            }}
          >
            <span style={{ fontSize: 11, color: COLOR.dim }}>{name}</span>
            <span style={{ ...heading, fontSize: 20 }}>{value}</span>
          </div>
        ))}
      </div>
      {WEAPONS.map((table) => (
        <div key={table.heading} style={{ ...column }}>
          <div style={{ ...between, padding: '8px 12px', fontSize: 11, color: COLOR.dim, borderTop: divider }}>
            <span>{table.heading}</span>
            <span>{table.columns}</span>
          </div>
          {table.rows.map(([name, line]) => (
            <div key={name} style={{ ...between, padding: '9px 12px', borderTop: divider }}>
              <span style={{ fontSize: 15 }}>{name}</span>
              <span style={{ fontSize: 13, color: COLOR.dim }}>{line}</span>
            </div>
          ))}
        </div>
      ))}
      <div style={{ ...column, padding: 12, gap: 6, borderTop: divider }}>
        <span style={{ fontSize: 11, color: COLOR.dim }}>ABILITIES</span>
        <span style={{ fontSize: 14 }}>Leader · Rites of Battle</span>
      </div>
    </div>
  )
}

const FACTION_ROWS = ['Army rules', 'Detachments', 'Datasheets', 'Points', 'Data updates'] as const

/** A faction's home screen in its own name, icon and colour, with the parts of it every faction page offers. */
function Faction({ name, mark }: { name: string; mark: PreviewFaction | null }) {
  const accent = mark ? visible(mark.colour) : COLOR.fieldGreen
  return (
    <div style={{ ...column }}>
      <div style={{ ...column, padding: '20px 12px 16px', gap: 12, borderBottom: `2px solid ${accent}` }}>
        <span style={caption}>FACTION</span>
        <div style={{ ...row, gap: 14 }}>
          <FactionIcon mark={mark} size={64} />
          <span style={{ ...heading, display: 'block', lineClamp: 2, fontSize: 30, lineHeight: 1.05, maxWidth: SCREEN_WIDTH - 102 }}>
            {name}
          </span>
        </div>
      </div>
      {FACTION_ROWS.map((label) => (
        <div key={label} style={{ ...between, padding: '16px 12px', borderBottom: divider }}>
          <span style={{ ...clip, fontSize: 17 }}>{label}</span>
          <span style={{ fontSize: 20, color: COLOR.faint }}>›</span>
        </div>
      ))}
    </div>
  )
}
