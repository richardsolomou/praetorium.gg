import { createContext, Fragment, useContext, type CSSProperties, type ReactNode } from 'react'
import {
  datasheetCharacteristicKindOf,
  datasheetProfileKindOf,
  datasheetProfilesByKind,
  invulnerableSaveOf,
  NON_STATLINE_KINDS,
  statlineValues,
} from '../../core/datasheetStructure'
import { cn } from '@/lib/utils'
import { groupBy } from '../../core/collections'
import { keywordCapitals } from '../../core/printedKeyword'
import { CUSTOM_MODIFIER } from '../../core/customUnits'
import type { Datasheet, DatasheetCharacteristicKind, StructuredDatasheetProfile } from '../../contracts/catalogue'
import { HoverTooltip } from './HoverTooltip'
import { KeywordList, type KeywordRule } from './Keyword'
import { SectionHeading } from './SectionHeading'
import {
  addedKeywords,
  removedKeywords,
  profileTableColumns,
  profileTableValue,
  weaponProfileGroupName,
  weaponProfileGroups,
  weaponProfileMode,
} from '../datasheet'
import { printedWeaponName, wargearKey } from '../../core/wargearNames'
import { fadeX } from '../scrollEdges'

type Profile = Datasheet['profiles'][number]

/** `invulnerable` false leaves the save to `InvulnerableSaves`, which shows VS Data's. */
function UnitProfile({ profile, invulnerable: showInvulnerable = true }: { profile: Profile; invulnerable?: boolean }) {
  const invulnerable = showInvulnerable ? invulnerableSaveOf(profile.values) : undefined
  const values = statlineValues(profile.values)
  return (
    // On a phone the rules run to the edge of the pane that names its padding as `--gutter`.
    <section data-slot="unit-profile" className="phone-bleed">
      <ProfileGrid values={values} />
      {invulnerable ? (
        <div className="flex items-center justify-between border-b border-edge bleed-px-2 py-2">
          <span className="text-xs font-semibold">Invulnerable save</span>
          <span className="readout text-base">
            <ProfileValue value={invulnerable} />
          </span>
        </div>
      ) : null}
    </section>
  )
}

/** The first of each group `characteristicProfileGroups` makes. */
export const distinctUnitLines = (sheet: Pick<Datasheet, 'profiles'>) =>
  characteristicProfileGroups(datasheetProfilesByKind(sheet).unit).map((group) => group[0]!)

/**
 * `profile` alone when its models read alike, else a row for each line that differs, as a Tomb Blade with Shieldvanes.
 */
export function UnitLines({
  profile,
  lines,
  keywordRules,
  renderFoot,
}: {
  profile: Profile
  lines: StructuredDatasheetProfile[]
  keywordRules: KeywordRule[]
  renderFoot?: TableFoot
}) {
  return lines.length > 1 ? (
    <ProfileTable statline="pane" profiles={lines} omit={NON_STATLINE_KINDS} keywordRules={keywordRules} renderFoot={renderFoot} />
  ) : (
    <UnitProfile profile={profile} invulnerable={false} />
  )
}

const BLED_OUTER_CELLS =
  'max-sm:first:pl-[max(--spacing(1),var(--phone-bleed,0px))] max-sm:last:pr-[max(--spacing(1),var(--phone-bleed,0px))]'

export function ProfileGrid({ values, columns = 6 }: { values: readonly DisplayValue[]; columns?: 5 | 6 }) {
  return (
    <div
      data-slot="profile-grid"
      className={`grid ${columns === 5 ? 'grid-cols-5' : 'grid-cols-6'} divide-x divide-edge border-y border-edge`}
    >
      {values.map((value) => (
        // Inside a `phone-bleed` the outer cells take the gutter as their outer padding, so the figures stay on it.
        <div key={value.name} data-characteristic={value.name} className={`min-w-0 px-1 py-2 text-center ${BLED_OUTER_CELLS}`}>
          <p className="eyebrow">{value.name}</p>
          <p className="readout mt-0.5 text-base">
            <ProfileValue value={value} />
          </p>
        </div>
      ))}
    </div>
  )
}

/** Carried by nobody standing, or held by the models a player asked to see. */
export type WeaponMark = (profiles: readonly Profile[]) => { fallen: boolean; sought: boolean; left?: number }

export function WeaponSummary({
  title,
  weapons,
  rules,
  mark,
  label = false,
}: {
  title: string
  weapons: Profile[]
  rules: Datasheet['keywordRules']
  mark?: WeaponMark
  label?: boolean
}) {
  const count = weaponProfileGroups(weapons).reduce((total, profiles) => total + carried(profiles[0]!, mark?.(profiles)), 0)
  return (
    <section>
      {label ? (
        <p className="eyebrow text-faint">{title}</p>
      ) : (
        <h2 className="rubric flex items-baseline justify-between">
          <span>{title}</span>
          <span className="readout text-faint">{count}</span>
        </h2>
      )}
      <div className="phone-bleed mt-2 border-t border-edge">
        <WeaponProfiles weapons={weapons} rules={rules} mark={mark} />
      </div>
    </section>
  )
}

export function WeaponProfiles({
  weapons,
  rules,
  showName = true,
  showCount = true,
  embedded = false,
  inCard = false,
  mark,
}: {
  weapons: readonly Profile[]
  rules: Datasheet['keywordRules']
  showName?: boolean
  showCount?: boolean
  embedded?: boolean
  /** Under a wargear card's own heading and control, which a lone weapon needs no name beside. */
  inCard?: boolean
  mark?: WeaponMark
}) {
  const groups = weaponProfileGroups(weapons)
  const names = groups.map((profiles) => wargearKey(weaponProfileGroupName(profiles)))
  // A weapon with ranged and melee profiles, as a Staff of light, lists both lines under its one name.
  const isDual = (profiles: readonly Profile[]) => {
    const at = groups.findIndex((group) => group[0] === profiles[0])
    return groups.some((other, index) => index !== at && names[index] === names[at] && other[0]!.type !== profiles[0]!.type)
  }
  // A customised figure's stepper needs the room a table's column hasn't.
  const customising = useContext(WeaponControl) !== null
  // A Staff of light's ranged line hits on BS and its melee one on WS, so each kind is under its own columns.
  const tables =
    embedded || customising
      ? []
      : [...groupBy(groups, ([first]) => first!.type).values()].map((each) => ({ each, columns: weaponColumns(each.flat()) }))
  if (tables.length && tables.every(({ columns }) => columns))
    return tables.map(({ each, columns }) => {
      const nameOf = (profiles: readonly Profile[]) => !inCard || (showName && !isDual(profiles))
      // With no name to stand beside, the figures take the card's whole width.
      const wide = each.every((profiles) => profiles.length === 1 && !nameOf(profiles))
      return (
        <div key={each[0]![0]!.type} className="@container">
          <div aria-hidden className={`${wide ? '' : WEAPON_ROW} ${inCard ? 'px-2.5' : 'border-b border-edge bleed-px-2 py-1.5'}`}>
            <div className={wide ? WIDE_FIGURES : WEAPON_FIGURES}>
              {columns!.map((name) => (
                <span key={name} className="eyebrow text-center">
                  {name}
                </span>
              ))}
            </div>
          </div>
          {each.map((profiles) => (
            <WeaponLines
              key={profiles[0]!.id}
              profiles={profiles}
              rules={rules}
              wide={wide}
              showName={nameOf(profiles)}
              showCount={showCount}
              inCard={inCard}
              state={mark?.(profiles)}
            />
          ))}
        </div>
      )
    })
  return groups.map((profiles) => {
    const first = profiles[0]!
    const state = mark?.(profiles)
    if (profiles.length === 1) {
      return (
        <WeaponProfile
          key={first.id}
          weapon={first}
          rules={rules}
          showName={showName && !isDual(profiles)}
          showCount={showCount}
          embedded={embedded}
          state={state}
        />
      )
    }
    const name = weaponProfileGroupName(profiles)
    return (
      <section
        key={first.id}
        aria-label={`${name} profiles`}
        {...marked(state)}
        className={`${embedded ? 'mx-2.5 my-1.5' : 'border-b border-edge bleed-px-2 py-2.5'} scroll-mt-2.5 ${state?.fallen ? 'opacity-50' : ''}`}
      >
        <h3 className="flex items-baseline justify-between gap-2 text-xs">
          {showName ? (
            <span className={state?.fallen ? 'line-through' : undefined}>
              {showCount && carried(first, state) > 1 ? `${carried(first, state)}× ${name}` : name}
              <SlotLabel name={name} />
            </span>
          ) : null}
          <span className="shrink-0 font-rules font-normal normal-case text-faint">{profiles.length} profiles</span>
        </h3>
        <div className="mt-1 ml-3 border-l-2 border-runner pl-3">
          {profiles.map((weapon) => (
            <WeaponProfile
              key={weapon.id}
              weapon={weapon}
              rules={rules}
              label={weaponProfileMode(weapon, profiles)}
              showCount={false}
              embedded
            />
          ))}
        </div>
      </section>
    )
  })
}

/** A weapon's name beside its figures, or on a line of its own above them where its longest word has no room there. */
const WEAPON_ROW = 'flex flex-wrap items-center justify-end gap-x-1'

/** As wide as its longest word needs, which is what decides whether the figures fit beside it, then as wide as there is room. */
const WEAPON_NAME = 'w-min grow'

/** The widest figures are a range and a damage of D6+3; they spread out where the pane has the room. */
const WEAPON_FIGURES =
  'grid shrink-0 grid-cols-[2.25rem_2.5rem_1.75rem_1.5rem_1.5rem_2.5rem] items-center gap-x-0.5 @[23rem]:grid-cols-[2.75rem_2.75rem_2.25rem_2rem_2rem_3.25rem]'

/** Six even columns, the first starting on the card's own left edge as its heading and abilities do. */
const WIDE_FIGURES = 'grid grid-cols-[3rem_repeat(5,minmax(0,1fr))] items-center [&>:first-child]:text-left'

const weaponFigures = (weapon: Profile) => weapon.values.filter((value) => datasheetCharacteristicKindOf(value) !== 'keywords')

/** The names over the figures; null where some weapon prints others, as a power with no Strength does. */
function weaponColumns(weapons: readonly Profile[]) {
  const [first, ...others] = weapons.map((weapon) => weaponFigures(weapon).map((value) => value.name))
  return first?.length === 6 && others.every((names) => names.join() === first.join()) ? first : null
}

/** A weapon as a printed datasheet's table has it: each profile's figures on one line, under one name where it has several. */
function WeaponLines({
  profiles,
  rules,
  wide,
  showName,
  showCount,
  inCard,
  state,
}: {
  profiles: readonly Profile[]
  rules: Datasheet['keywordRules']
  wide: boolean
  showName: boolean
  showCount: boolean
  inCard: boolean
  state?: ReturnType<WeaponMark>
}) {
  const several = profiles.length > 1
  const first = profiles[0]!
  const name = several ? weaponProfileGroupName(profiles) : printedWeaponName(first.name)
  const count = carried(first, state)
  const note = useContext(WeaponProfileNote)
  const title = showName ? (
    <h3 className={`text-xs ${state?.fallen ? 'line-through' : ''}`}>
      {showCount && count > 1 ? `${count}× ${name}` : name}
      <SlotLabel name={name} />
    </h3>
  ) : null
  return (
    <section
      aria-label={several ? `${name} profiles` : undefined}
      {...marked(state)}
      className={`scroll-mt-2.5 ${inCard ? 'px-2.5 pb-1.5' : 'border-b border-edge bleed-px-2 py-2'} ${state?.fallen ? 'opacity-50' : ''}`}
    >
      {several ? title : null}
      {profiles.map((weapon) => {
        return (
          <div key={weapon.id} className={`${wide ? '' : WEAPON_ROW} ${several ? 'mt-1 border-l-2 border-runner pl-2' : ''}`}>
            {wide ? null : (
              <div className={WEAPON_NAME}>
                {several ? (
                  <h3 className="font-rules text-xs font-medium text-dim">
                    <BreakingName name={weaponProfileMode(weapon, profiles)} />
                  </h3>
                ) : (
                  title
                )}
                {note?.(weapon)}
              </div>
            )}
            <div className={wide ? WIDE_FIGURES : WEAPON_FIGURES}>
              {weaponFigures(weapon).map((value) => (
                <p key={value.name} className={`readout text-center text-bone ${wide ? 'text-sm' : 'text-xs sm:text-sm'}`}>
                  <span className="sr-only">{value.name} </span>
                  <span>
                    <ProfileValue value={value} />
                  </span>
                </p>
              ))}
            </div>
            {wide ? note?.(weapon) : null}
            <WeaponAbilityLine weapon={weapon} rules={rules} className="basis-full" />
          </div>
        )
      })}
    </section>
  )
}

/** Lets a Hunter profile's MONSTER/VEHICLE wrap after its slash, as it is wider than a phone's name column. */
const BreakingName = ({ name }: { name: string }) =>
  name.split('/').map((part, at) => (
    // The parts of one name keep their order, and two can read alike.
    // oxlint-disable-next-line react/no-array-index-key
    <Fragment key={at}>
      {at ? (
        <>
          /<wbr />
        </>
      ) : null}
      {part}
    </Fragment>
  ))

/** Null for a weapon with none. */
function weaponAbilities(weapon: Profile) {
  const keywords = weapon.values.find((value) => datasheetCharacteristicKindOf(value) === 'keywords')
  if (!keywords) return null
  const text = keywords.value.trim()
  const listed = Boolean(text && text !== '-' && text !== '—')
  const removed = removedKeywords(keywords)
  return listed || removed.length ? { keywords, text, listed, removed } : null
}

/** A weapon's abilities in the one pair of brackets a printed datasheet has them in, with those a customisation took away struck. */
function WeaponAbilityLine({ weapon, rules, className }: { weapon: Profile; rules: Datasheet['keywordRules']; className?: string }) {
  const abilities = weaponAbilities(weapon)
  if (!abilities) return null
  const { keywords, text, listed, removed } = abilities
  return (
    <p className={cn('text-xs text-dim', className)}>
      {listed ? (
        <KeywordList
          value={text}
          rules={rules}
          className="text-left"
          start="["
          added={addedKeywords(keywords)}
          note={addedBy(keywords)}
          custom={onlyCustom(keywords.modifiers)}
          end={removed.length ? ',' : ']'}
        />
      ) : null}
      {removed.map((keyword, index) => (
        <Fragment key={keyword}>
          {listed || index ? ' ' : null}
          <span className="inline-block max-w-full">
            {listed || index ? null : <span>[</span>}
            <RemovedName name={keywordCapitals(keyword)} />
            <span>{index < removed.length - 1 ? ',' : ']'}</span>
          </span>
        </Fragment>
      ))}
    </p>
  )
}

const carried = (weapon: Profile, state?: ReturnType<WeaponMark>) => state?.left ?? weapon.count ?? 1

const marked = (state?: ReturnType<WeaponMark>) => ({
  'data-fallen': state?.fallen || undefined,
  'data-sought': state?.sought || undefined,
})

export const WeaponProfileNote = createContext<((weapon: Profile) => ReactNode) | null>(null)

/** Null keeps the figure or abilities as they read; the abilities' control shows even where the weapon prints none. */
type WeaponControls = {
  figure: (weapon: Profile, value: Profile['values'][number]) => ReactNode
  abilities: (weapon: Profile) => ReactNode
}
export const WeaponControl = createContext<WeaponControls | null>(null)

export const WeaponSlotLabel = createContext<((name: string) => string | undefined) | null>(null)

function SlotLabel({ name }: { name: string }) {
  const label = useContext(WeaponSlotLabel)?.(name)
  return label ? <span className="font-rules font-medium text-dim"> · {label}</span> : null
}

function WeaponProfile({
  weapon,
  rules,
  label,
  showName = true,
  showCount = true,
  embedded = false,
  state,
}: {
  weapon: Profile
  rules: Datasheet['keywordRules']
  label?: string
  showName?: boolean
  showCount?: boolean
  embedded?: boolean
  state?: ReturnType<WeaponMark>
}) {
  const note = useContext(WeaponProfileNote)?.(weapon)
  const control = useContext(WeaponControl)
  return (
    <div
      {...marked(state)}
      className={`${embedded ? 'px-2.5 py-1.5' : 'border-b border-edge bleed-px-2 py-2.5'} scroll-mt-2.5 ${state?.fallen ? 'opacity-50' : ''}`}
    >
      {showName ? (
        <h3
          className={`${label ? 'font-rules text-xs font-medium normal-case text-dim' : 'text-xs'} ${state?.fallen ? 'line-through' : ''}`}
        >
          {showCount && carried(weapon, state) > 1
            ? `${carried(weapon, state)}× ${printedWeaponName(weapon.name)}`
            : (label ?? printedWeaponName(weapon.name))}
          {label ? null : <SlotLabel name={weapon.name} />}
        </h3>
      ) : null}
      {note}
      <div className={`${showName ? 'mt-1 ' : ''}flex flex-wrap gap-1`}>
        {weaponFigures(weapon).map((value) => (
          <div key={value.name} className="flex-1 text-center">
            {control?.figure(weapon, value) ?? (
              <>
                <p className="eyebrow">{value.name}</p>
                <p className="readout text-base text-bone">
                  <ProfileValue value={value} />
                </p>
              </>
            )}
          </div>
        ))}
      </div>
      {control?.abilities(weapon) ?? <WeaponAbilityLine weapon={weapon} rules={rules} className="mt-1" />}
    </div>
  )
}

export const RemovedName = ({ name }: { name: string }) => (
  <s className="text-faint decoration-custom">
    <span className="sr-only">Removed by Custom: </span>
    {name}
  </s>
)

type DisplayValue = Profile['values'][number]

const addedBy = (keywords: DisplayValue) => (keywords.modifiers?.length ? `Added by ${keywords.modifiers.join(', ')}` : undefined)

const onlyCustom = (sources: readonly string[] | undefined) =>
  Boolean(sources?.length) && sources!.every((source) => source === CUSTOM_MODIFIER)

function ProfileValue({ value }: { value: DisplayValue }) {
  if (value.baseValue === undefined || !value.modifiers?.length) return value.value
  const name = datasheetCharacteristicKindOf(value) === 'invulnerable-save' ? 'Invulnerable save' : value.name
  return <ModifiedMark name={name} value={value.value} from={value.baseValue || '—'} sources={value.modifiers} />
}

/** A figure a bonus changes reads as a bonus even on top of a customisation. */
export function ModifiedMark({ name, value, from, sources }: { name: string; value: string; from: string; sources: readonly string[] }) {
  const tone = onlyCustom(sources) ? 'text-custom' : 'text-info'
  const by = sources.join(', ')
  return (
    <HoverTooltip
      className={`font-semibold ${tone}`}
      label={`${name} ${value}, modified from ${from} by ${by}`}
      title={`Modified ${name}`}
      body={
        <>
          {from} → <span className={tone}>{value}</span>
        </>
      }
      note={`Modified by ${by}`}
    >
      {value}
    </HoverTooltip>
  )
}

/** Base size is left out, so lines that read alike show once. */
export function characteristicProfileGroups(profiles: StructuredDatasheetProfile[]) {
  return [
    ...groupBy(profiles, (profile) =>
      // Keyed by modifiers too, so a line modified to match another keeps its own marked row.
      JSON.stringify(
        profile.values
          .filter((value) => datasheetCharacteristicKindOf(value) !== 'base-size')
          .map(({ name, value, baseValue, modifiers }) => ({ name, value, baseValue, modifiers })),
      ),
    ).values(),
  ]
}

// One width for every weapon table, so ranged and melee figures line up; attacks and damage can be as wide as D6+3.
const WEAPON_COLUMN: Partial<Record<DatasheetCharacteristicKind, string>> = {
  range: '@min-[640px]/profiles:w-16',
  attacks: '@min-[640px]/profiles:w-14',
  'ballistic-skill': '@min-[640px]/profiles:w-14',
  'weapon-skill': '@min-[640px]/profiles:w-14',
  strength: '@min-[640px]/profiles:w-14',
  'armour-penetration': '@min-[640px]/profiles:w-14',
  damage: '@min-[640px]/profiles:w-16',
}

type ColumnWidths = Partial<Record<DatasheetCharacteristicKind, number>>
/** In a narrow table, in rem. */
const NARROW_COLUMNS: Record<'weapon' | 'page' | 'pane', ColumnWidths> = {
  weapon: {
    range: 2.625,
    attacks: 2.875,
    'ballistic-skill': 2,
    'weapon-skill': 2,
    strength: 1.75,
    'armour-penetration': 1.75,
    damage: 2.75,
  },
  page: { movement: 2.75, toughness: 1.75, save: 2.625, wounds: 2.375, leadership: 2.25, 'objective-control': 1.875 },
  pane: { movement: 2.5, toughness: 1.75, save: 2, wounds: 1.75, leadership: 2, 'objective-control': 1.75 },
}

/** A table's row on a phone, or in a tablet's column: its name beside its figures, or above them where the name's longest word has no room there. */
export const NARROW_ROW =
  '@max-[640px]/profiles:flex @max-[640px]/profiles:flex-wrap @max-[640px]/profiles:items-center @max-[640px]/profiles:gap-y-0.5 @max-[640px]/profiles:pr-[max(--spacing(1),var(--phone-bleed,0px))]'
export const NARROW_NAME = '@max-[640px]/profiles:w-min @max-[640px]/profiles:grow @max-[640px]/profiles:py-0 @max-[640px]/profiles:pr-1'
export const NARROW_FIGURE =
  '@max-[640px]/profiles:ml-(--figure-start) @max-[640px]/profiles:w-(--figure-width) @max-[640px]/profiles:shrink-0 @max-[640px]/profiles:px-0 @max-[640px]/profiles:py-0 @max-[640px]/profiles:pr-(--figure-rest)'

/**
 * Keeps a row's figures on one line together, though a table can't hold them in a box of their own: the first is as wide
 * as all of them, so only it can wrap, and the second is pulled back to stand beside it. Each of `cells` is the columns
 * it covers.
 */
export function narrowFigures(look: keyof typeof NARROW_COLUMNS, cells: readonly (readonly DatasheetCharacteristicKind[])[]) {
  const widths = cells.map((kinds) => kinds.reduce((total, kind) => total + (NARROW_COLUMNS[look][kind] ?? 3), 0))
  const rest = widths.slice(1).reduce((total, width) => total + width, 0)
  return widths.map(
    (width, at) =>
      ({
        '--figure-width': `${at ? width : width + rest}rem`,
        '--figure-rest': `${at ? 0 : rest}rem`,
        '--figure-start': at === 0 ? 'auto' : at === 1 ? `${-rest}rem` : '0rem',
      }) as CSSProperties,
  )
}
const noColumns: readonly DatasheetCharacteristicKind[] = []
/** On a phone the runner would sit on the screen's very edge, so it is drawn on the gutter. */
const NARROW_RUNNER =
  '@max-[640px]/profiles:relative @max-[640px]/profiles:before:absolute @max-[640px]/profiles:before:inset-y-0 @max-[640px]/profiles:before:left-[max(0px,calc(var(--phone-bleed,0px)-1px))] @max-[640px]/profiles:before:w-px @max-[640px]/profiles:before:bg-runner'
const noProfileAnchorIds: ReadonlyMap<string, readonly string[]> = new Map()

const STATLINE_FIGURES = {
  page: 'figure px-1 text-2xl leading-none font-semibold sm:px-3 sm:text-3xl',
  pane: 'readout px-1 text-base sm:px-3',
}

/** Rows under a table's profiles, told the columns after the name. */
type TableFoot = (columns: readonly DatasheetCharacteristicKind[]) => ReactNode

export function ProfileTable({
  title,
  statline,
  profiles,
  omit = noColumns,
  keywordRules,
  anchorIds = noProfileAnchorIds,
  renderFoot,
}: {
  title?: string
  /** Shows a unit's models, with figures the size its view gives a unit of one model, and no heading. */
  statline?: keyof typeof STATLINE_FIGURES
  profiles: StructuredDatasheetProfile[]
  omit?: readonly DatasheetCharacteristicKind[]
  keywordRules: KeywordRule[]
  anchorIds?: ReadonlyMap<string, readonly string[]>
  renderFoot?: TableFoot
}) {
  // A weapon's abilities follow its name, as a printed datasheet has them.
  const columns = profileTableColumns(profiles).filter(
    ({ characteristic }) => ![...omit, 'keywords'].includes(datasheetCharacteristicKindOf(characteristic)),
  )
  const weapon = profiles[0] !== undefined && ['ranged-weapon', 'melee-weapon'].includes(datasheetProfileKindOf(profiles[0]))
  const groups = weapon ? weaponProfileGroups(profiles) : profiles.map((profile) => [profile])
  const narrow = narrowFigures(
    weapon ? 'weapon' : (statline ?? 'pane'),
    columns.map(({ characteristic }) => [datasheetCharacteristicKindOf(characteristic)]),
  )
  return (
    <section>
      {title ? <SectionHeading title={title} count={groups.length} /> : null}
      {/* Models have the page's or the pane's whole width, which only a phone leaves too narrow. */}
      <div
        ref={fadeX}
        className={cn('phone-bleed overflow-x-auto border-y border-edge', weapon ? '@container/profiles' : 'max-sm:@container/profiles')}
      >
        <table
          aria-label={statline && 'Models'}
          className={cn('w-full text-left text-sm @max-[640px]/profiles:block', weapon && 'table-fixed')}
        >
          <thead className="eyebrow border-b border-edge @max-[640px]/profiles:block">
            <tr className={cn(NARROW_ROW, '@max-[640px]/profiles:py-2')}>
              <th className={cn('bleed-px-3 py-2', NARROW_NAME)}>Name</th>
              {columns.map(({ key, characteristic }, at) => (
                <th
                  key={key}
                  style={narrow[at]}
                  className={cn(
                    'px-2 py-2 text-center',
                    NARROW_FIGURE,
                    // One width for every weapon table, so ranged and melee figures line up.
                    weapon && WEAPON_COLUMN[datasheetCharacteristicKindOf(characteristic)],
                  )}
                >
                  {characteristic.name}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody
              key={group[0]!.id}
              aria-label={group.length > 1 ? `${weaponProfileGroupName(group)} profiles` : undefined}
              className="border-t border-edge @max-[640px]/profiles:block"
            >
              {group.length > 1 ? (
                <tr className="@max-[640px]/profiles:block">
                  <th colSpan={columns.length + 1} className="bleed-px-3 py-2 @max-[640px]/profiles:block">
                    <span className="font-semibold">{weaponProfileGroupName(group)}</span>
                    <span className="ml-3 text-xs font-normal text-faint">{group.length} profiles</span>
                  </th>
                </tr>
              ) : null}
              {group.map((profile, index) => {
                const several = group.length > 1
                const nested = 'border-runner pl-7 pr-3 text-xs font-normal @min-[640px]/profiles:border-l sm:text-sm sm:pl-10 text-dim'
                const abilities = weapon && weaponAbilities(profile) !== null
                return (
                  <Fragment key={profile.id}>
                    <tr
                      id={`profile-${profile.id}`}
                      className={cn(
                        (several || index) && 'border-t border-edge',
                        NARROW_ROW,
                        '@max-[640px]/profiles:pt-2',
                        abilities ? '@max-[640px]/profiles:pb-0.5' : '@max-[640px]/profiles:pb-2',
                        several && NARROW_RUNNER,
                      )}
                    >
                      <th
                        className={cn(
                          weapon && 'break-words',
                          'pt-2',
                          abilities ? 'pb-0.5' : 'pb-2',
                          several ? nested : 'bleed-px-3 font-semibold',
                          NARROW_NAME,
                        )}
                      >
                        <ReferenceAnchors prefix="profile" ids={(anchorIds.get(profile.id) ?? []).filter((id) => id !== profile.id)} />
                        <BreakingName name={several ? weaponProfileMode(profile, group) : printedWeaponName(profile.name)} />
                      </th>
                      {columns.map((column, at) => {
                        const value = profileTableValue(profile, column)
                        return (
                          <td
                            key={column.key}
                            style={narrow[at]}
                            className={cn(
                              statline
                                ? STATLINE_FIGURES[statline]
                                : 'readout px-2 text-xs whitespace-nowrap @min-[640px]/profiles:text-sm',
                              'pt-2 text-center text-bone',
                              abilities ? 'pb-0.5' : 'pb-2',
                              NARROW_FIGURE,
                            )}
                          >
                            {value ? <ProfileValue value={value} /> : '—'}
                          </td>
                        )
                      })}
                    </tr>
                    {abilities ? (
                      // Its own line across the table, as a phone has no room for them beside the figures.
                      <tr className={cn('@max-[640px]/profiles:block', several && NARROW_RUNNER)}>
                        <td
                          colSpan={columns.length + 1}
                          className={cn('pb-2 @max-[640px]/profiles:block', several ? nested : 'bleed-px-3')}
                        >
                          <WeaponAbilityLine weapon={profile} rules={keywordRules} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          ))}
          {renderFoot ? (
            <tfoot className="@max-[640px]/profiles:block">
              {renderFoot(columns.map(({ characteristic }) => datasheetCharacteristicKindOf(characteristic)))}
            </tfoot>
          ) : null}
        </table>
      </div>
    </section>
  )
}

export function ReferenceAnchors({ prefix, ids }: { prefix: 'ability' | 'profile'; ids: readonly string[] }) {
  return ids.map((id) => <span id={`${prefix}-${id}`} key={id} className="block scroll-mt-header" />)
}
