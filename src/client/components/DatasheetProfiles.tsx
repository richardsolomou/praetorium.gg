import { createContext, Fragment, useContext, type ReactNode } from 'react'
import {
  datasheetCharacteristicKindOf,
  datasheetProfileKindOf,
  datasheetProfilesByKind,
  invulnerableSaveOf,
  NON_STATLINE_KINDS,
  statlineValues,
} from '../../core/datasheetStructure'
import { groupBy } from '../../core/collections'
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

type Profile = Datasheet['profiles'][number]

/** `invulnerable` false leaves the save to `InvulnerableSaves`, which shows VS Data's. */
export function UnitProfile({ profile, invulnerable: showInvulnerable = true }: { profile: Profile; invulnerable?: boolean }) {
  const invulnerable = showInvulnerable ? invulnerableSaveOf(profile.values) : undefined
  const values = statlineValues(profile.values)
  return (
    // A unit's statline is read in a pane or dialog that names its padding as `--gutter`, so on a phone its rules run to
    // that pane's edges, its outer figures and the save's text kept on the padding.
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

/** A sheet's unit lines that read differently, base size aside: the first of each group `characteristicProfileGroups` makes. */
export const distinctUnitLines = (sheet: Pick<Datasheet, 'profiles'>) =>
  characteristicProfileGroups(datasheetProfilesByKind(sheet).unit).map((group) => group[0]!)

/**
 * A unit's statline in a builder pane, as its datasheet page prints it: `profile` alone when its models read alike, else
 * the Models table with a row for each line that differs (`distinctUnitLines`), as a Tomb Blade with Shieldvanes has its own.
 */
export function UnitLines({
  profile,
  lines,
  keywordRules,
}: {
  profile: Profile
  lines: StructuredDatasheetProfile[]
  keywordRules: KeywordRule[]
}) {
  return lines.length > 1 ? (
    <ProfileTable title="Models" profiles={lines} omit={NON_STATLINE_KINDS} keywordRules={keywordRules} />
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

/** How a battle reads a weapon, given every profile it has: carried by nobody standing, or held by the models a player asked to see. */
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
  /** Titled with a small label, as Ranged or Melee under a heading of its own, rather than as a heading. */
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
      {/* On a phone its rules run to the pane's edges, each weapon's text kept on the pane's padding. */}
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
  mark,
}: {
  weapons: readonly Profile[]
  rules: Datasheet['keywordRules']
  showName?: boolean
  showCount?: boolean
  embedded?: boolean
  mark?: WeaponMark
}) {
  const groups = weaponProfileGroups(weapons)
  const names = groups.map((profiles) => wargearKey(weaponProfileGroupName(profiles)))
  return groups.map((profiles, at) => {
    const first = profiles[0]!
    const state = mark?.(profiles)
    // A weapon with ranged and melee profiles, as a Staff of light, lists both lines under its one name; its Range and BS or WS tell them apart.
    const dual = groups.some((other, index) => index !== at && names[index] === names[at] && other[0]!.type !== first.type)
    if (profiles.length === 1) {
      return (
        <WeaponProfile
          key={first.id}
          weapon={first}
          rules={rules}
          showName={showName && !dual}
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
        className={`${embedded ? 'mx-2 my-1.5' : 'border-b border-edge bleed-px-2 py-2.5'} scroll-mt-2.5 ${state?.fallen ? 'opacity-50' : ''}`}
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

/** How many of a weapon the unit carries, or in a battle, how many its models still standing do. */
const carried = (weapon: Profile, state?: ReturnType<WeaponMark>) => state?.left ?? weapon.count ?? 1

const marked = (state?: ReturnType<WeaponMark>) => ({
  'data-fallen': state?.fallen || undefined,
  'data-sought': state?.sought || undefined,
})

/** Something to say under a weapon profile, such as its odds in a combat simulation; most screens say nothing. */
export const WeaponProfileNote = createContext<((weapon: Profile) => ReactNode) | null>(null)

/**
 * What stands in for a weapon's figure and for its abilities, such as customise mode's controls for them, the abilities'
 * shown even where it prints none; null keeps either as it reads.
 */
type WeaponControls = {
  figure: (weapon: Profile, value: Profile['values'][number]) => ReactNode
  abilities: (weapon: Profile) => ReactNode
}
export const WeaponControl = createContext<WeaponControls | null>(null)

/** The places a weapon is in, by its name, said after it; only a read loadout says them. */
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
  const keywords = weapon.values.find((value) => datasheetCharacteristicKindOf(value) === 'keywords')
  const keywordText = keywords?.value.trim()
  const listed = Boolean(keywordText && keywordText !== '-' && keywordText !== '—')
  const removed = keywords ? removedKeywords(keywords) : []
  const note = useContext(WeaponProfileNote)?.(weapon)
  const control = useContext(WeaponControl)
  return (
    <div
      {...marked(state)}
      className={`${embedded ? 'px-2 py-1.5' : 'border-b border-edge bleed-px-2 py-2.5'} scroll-mt-2.5 ${state?.fallen ? 'opacity-50' : ''}`}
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
        {weapon.values
          .filter((value) => datasheetCharacteristicKindOf(value) !== 'keywords')
          .map((value) => (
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
      {control?.abilities(weapon) ??
        (listed || removed.length ? (
          <p className="mt-1 text-xs text-bone">
            {listed ? (
              <KeywordList
                value={keywordText!}
                rules={rules}
                added={addedKeywords(keywords!)}
                note={addedBy(keywords!)}
                custom={onlyCustom(keywords!.modifiers)}
              />
            ) : null}
            {removed.map((keyword, index) => (
              <Fragment key={keyword}>
                {listed || index ? ', ' : null}
                <RemovedName name={keyword} />
              </Fragment>
            ))}
          </p>
        ) : null)}
    </div>
  )
}

/** An ability its player's customisation took away, as everyone else reads it: named, and struck through. */
export const RemovedName = ({ name }: { name: string }) => (
  <s className="text-faint decoration-custom">
    <span className="sr-only">Removed by Custom: </span>
    {name}
  </s>
)

type DisplayValue = Profile['values'][number]

/** What put a keyword on a weapon, in the words the tooltip footer says it in. */
const addedBy = (keywords: DisplayValue) => (keywords.modifiers?.length ? `Added by ${keywords.modifiers.join(', ')}` : undefined)

/** Whether only a customisation for narrative play changed a figure, which then reads in the customised colour. */
const onlyCustom = (sources: readonly string[] | undefined) =>
  Boolean(sources?.length) && sources!.every((source) => source === CUSTOM_MODIFIER)

function ProfileValue({ value }: { value: DisplayValue }) {
  if (value.baseValue === undefined || !value.modifiers?.length) return value.value
  const name = datasheetCharacteristicKindOf(value) === 'invulnerable-save' ? 'Invulnerable save' : value.name
  return <ModifiedMark name={name} value={value.value} from={value.baseValue || '—'} sources={value.modifiers} />
}

/**
 * A figure something changed, saying from what and by what. One only a customisation for narrative play changed reads in
 * the customised colour; one a bonus changes, on its own or on top of a customisation, reads as a bonus.
 */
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

/** A unit's lines grouped by the characteristics they print, base size aside, so lines that read alike show once. */
export function characteristicProfileGroups(profiles: StructuredDatasheetProfile[]) {
  return [
    ...groupBy(profiles, (profile) =>
      // What modified a value keys it too, so a line a modifier lands on another line's figures stays its own row, marked.
      JSON.stringify(
        profile.values
          .filter((value) => datasheetCharacteristicKindOf(value) !== 'base-size')
          .map(({ name, value, baseValue, modifiers }) => ({ name, value, baseValue, modifiers })),
      ),
    ).values(),
  ]
}

const noColumns: readonly DatasheetCharacteristicKind[] = []
/** A weapon's profiles hang off a runner, which on a phone would sit on the screen's very edge; there it is drawn on the gutter. */
const PHONE_RUNNER =
  'max-sm:relative max-sm:border-l-transparent max-sm:before:absolute max-sm:before:inset-y-0 max-sm:before:left-[calc(var(--phone-bleed,0px)-1px)] max-sm:before:w-px max-sm:before:bg-runner'
const noProfileAnchorIds: ReadonlyMap<string, readonly string[]> = new Map()

export function ProfileTable({
  title,
  profiles,
  omit = noColumns,
  keywordRules,
  anchorIds = noProfileAnchorIds,
}: {
  title: string
  profiles: StructuredDatasheetProfile[]
  omit?: readonly DatasheetCharacteristicKind[]
  keywordRules: KeywordRule[]
  anchorIds?: ReadonlyMap<string, readonly string[]>
}) {
  const columns = profileTableColumns(profiles).filter(
    ({ characteristic }) => !omit.includes(datasheetCharacteristicKindOf(characteristic)),
  )
  const groups =
    profiles[0] && ['ranged-weapon', 'melee-weapon'].includes(datasheetProfileKindOf(profiles[0]))
      ? weaponProfileGroups(profiles)
      : profiles.map((profile) => [profile])
  return (
    <section>
      <SectionHeading title={title} count={groups.length} />
      {/* On a phone the table runs to the screen's edges, and scrolls to them, with its first and last columns' text on the gutter. */}
      <div className="phone-bleed overflow-x-auto border-y border-edge">
        <table className="w-full min-w-max text-left text-sm">
          <thead className="eyebrow border-b border-edge">
            <tr>
              <th className="bleed-px-3 py-2">Name</th>
              {columns.map(({ key, characteristic }) => (
                <th key={key} className="px-3 py-2 text-center last:bleed-px-3">
                  {characteristic.name}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody
              key={group[0]!.id}
              aria-label={group.length > 1 ? `${weaponProfileGroupName(group)} profiles` : undefined}
              className="divide-y divide-edge border-t border-edge"
            >
              {group.length > 1 ? (
                <tr>
                  <th colSpan={columns.length + 1} className="bleed-px-3 py-2">
                    <span className="font-semibold">{weaponProfileGroupName(group)}</span>
                    <span className="ml-3 text-xs font-normal text-faint">{group.length} profiles</span>
                  </th>
                </tr>
              ) : null}
              {group.map((profile) => (
                <tr id={`profile-${profile.id}`} key={profile.id}>
                  <th
                    className={
                      group.length > 1
                        ? `border-l border-runner py-2 pr-3 pl-10 font-normal text-dim ${PHONE_RUNNER}`
                        : 'bleed-px-3 py-2 font-semibold'
                    }
                  >
                    <ReferenceAnchors prefix="profile" ids={(anchorIds.get(profile.id) ?? []).filter((id) => id !== profile.id)} />
                    {group.length > 1 ? weaponProfileMode(profile, group) : printedWeaponName(profile.name)}
                  </th>
                  {columns.map((column) => {
                    const value = profileTableValue(profile, column)
                    return (
                      <td key={column.key} className="readout px-3 py-2 text-center text-bone last:bleed-px-3">
                        {datasheetCharacteristicKindOf(column.characteristic) === 'keywords' && value?.value ? (
                          <KeywordList value={value.value} rules={keywordRules} className="text-bone" />
                        ) : value ? (
                          // The builder's sheets carry modifiers, such as a bearer's Shieldvanes, which keep their mark here.
                          <ProfileValue value={value} />
                        ) : (
                          '—'
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  )
}

export function ReferenceAnchors({ prefix, ids }: { prefix: 'ability' | 'profile'; ids: readonly string[] }) {
  return ids.map((id) => <span id={`${prefix}-${id}`} key={id} className="block scroll-mt-header" />)
}
