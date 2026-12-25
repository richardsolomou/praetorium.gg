import { type KeyboardEvent, type MouseEvent, type ReactNode, useContext } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { ModelLine } from '../../../../core/battle'
import { RuleText, SummaryById, SummaryByName } from '../../../components/RuleText'
import { ownAbility } from '../../simulator/CombatRuleLabel'
import { DatasheetUnit, ownerCatalogueId } from '../../../components/UnitFromVsData'
import { Blocks, blocksText } from '../../../components/RuleSummaryText'
import type { RuleSummaryBlock } from '../../../../contracts/rules'
import { CountButton, Stepper } from '../../../components/Stepper'
import { type WeaponMark, WeaponProfiles } from '../../../components/DatasheetProfiles'
import { weaponProfileGroups } from '../../../datasheet'
import {
  changeBy,
  defaultFirst,
  increaseBlocked,
  type LoadoutChoice,
  type LoadoutOption,
  type SpreadCounts,
  type SpreadUpdate,
  spreadHandlers,
  profilesCarry,
  rowCarries,
  weaponProfilesFor,
  weaponProfileNames,
  weaponPieceMatches,
  optionNameMatches,
  sameName,
} from './loadoutModel'
import type { WeaponProfileData } from './loadoutModel'
import { upgradedBy, upgradedFrom } from '../../../../core/upgradedWeapon'
import { ReminderButton, type ReminderControls } from '../ReminderButton'
import { OUTLINE_TAG } from '../../../components/rosterSetup'
import { DisclosureChevron } from '../../../components/DisclosureChevron'
import { useCompactLoadout } from './compactLoadout'

/**
 * Rules prose inside the pane, at the size of the labels it sits between.
 *
 * A reference page is prose with headings; this is a control with a note attached, and
 * a note set larger than the option it explains reads as the louder of the two.
 */
const PROSE = 'text-xs'

/**
 * The controls the loadout pane is built from.
 *
 * Two kinds of choice, because the data holds two. A group with room for one is an
 * either-or — a captain's relic blade or his power sword — and reads as a choice. A
 * group with room for more is the squad dividing itself, eight blasters and two
 * carbines, which a single answer cannot say; that one gets a count against each
 * option. Nothing is typed either way: every option and every price is the data's.
 */

type Described = { abilities: Datasheet['abilities']; rules: Datasheet['keywordRules']; weapons: readonly WeaponProfileData[] }

/** A loadout answer is a moulded well; the one taken carries a cement hairline. */
/** A choice the player can change is the only thing in the loadout drawn as a card; what it only reads sits on hairlines. */
const OPTION = 'overflow-hidden rounded-lg border'
const PICKED = 'border-parchment/70 bg-parchment/5'

/**
 * A row's share of the bodies its kind of model has, given and taken one at a time.
 */
export function PoolStepper({
  name,
  count,
  editable,
  disabled = false,
  onAdd,
  onRemove,
  blocked,
}: {
  name: string
  count: number
  editable: boolean
  disabled?: boolean
  onAdd?: () => void
  onRemove?: () => void
  blocked?: string | null
}) {
  if (!editable) {
    return (
      <span className="chip readout" aria-label={`${name} count`}>
        {count}
      </span>
    )
  }
  return (
    <Stepper
      label={name}
      count={count}
      onAdd={disabled ? undefined : onAdd}
      onRemove={disabled ? undefined : onRemove}
      blocked={disabled ? null : blocked}
      reasonBeside
      countLabel={`${name} count`}
    />
  )
}

/**
 * Taken or not, for a row the whole squad answers together.
 *
 * Every model carries the same one, so there is no number here to change: a count
 * control on a row like this invites a split the datasheet does not allow, and only
 * says so once the player has made one.
 */
export function PickControl({
  name,
  count,
  editable,
  disabled = false,
  onPick,
}: {
  name: string
  count: number
  editable: boolean
  disabled?: boolean
  onPick?: () => void
}) {
  const taken = count > 0
  if (!editable) {
    return (
      <span className="chip readout" aria-label={`${name} count`}>
        {count}
      </span>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span className="readout text-sm tabular-nums" aria-label={`${name} count`}>
        {count}
      </span>
      <CountButton label={`${taken ? 'Remove' : 'Select'} ${name}`} decrease={taken} onClick={disabled ? undefined : onPick} />
    </span>
  )
}

/** Something to say beside one option of one choice; the roster builder says nothing. */
export type OptionNote = (choiceKey: string, optionId: string) => ReactNode

export function WargearRow({
  name,
  pieces,
  count,
  points,
  weapons,
  abilities,
  rules,
  control,
  annotation,
  highlightSelection = true,
  instructions,
  standing,
  optional = false,
  muted = false,
  each = true,
  split = false,
  skipAbilities,
  onSelect,
  pressed,
  title,
  improved,
}: Described & {
  name: string
  pieces?: readonly string[]
  count: number
  points?: number
  control?: ReactNode
  annotation?: ReactNode
  highlightSelection?: boolean
  /** What the options this row comes from allow, in Praetorium's words. */
  instructions?: readonly RuleSummaryBlock[][]
  standing?: StandingWargear
  /** A piece that only comes on top of others, drawn with a dashed edge. */
  optional?: boolean
  /** Taking the row by pressing anywhere on it, where a press has one meaning. */
  onSelect?: () => void
  /** Selected state for a row that toggles on and off. */
  pressed?: boolean
  /** A row its group's cap leaves no room for, until another is put down. */
  muted?: boolean
  /** Whether `points` is charged per model that takes the row; a one-model card says what the row costs outright. */
  each?: boolean
  /** Whether a name of three or more weapons is set one weapon to a line. */
  split?: boolean
  /** Abilities said once for the rows around this one, which it leaves out. */
  skipAbilities?: readonly string[]
  /** What the row's heading says in place of its name, which still finds its profiles and labels it. */
  title?: ReactNode
  /** The profiles of the one copy of the row's weapon an Enhancement improves, where this row holds it. */
  improved?: readonly WeaponProfileData[]
}) {
  const printed = weaponProfilesFor({ name, pieces }, weapons)
  const improvedOf = (profile: WeaponProfileData) => improved?.find((candidate) => upgradedFrom(candidate.id) === profile.id)
  // An only copy fires its improved numbers alone; one of several stands under the numbers the others keep.
  const matching = count === 1 ? printed.map((profile) => improvedOf(profile) ?? profile) : printed
  const base = printed.find(improvedOf)
  const improvement = base && `${count > 1 ? `1 of ${count} improved` : 'Improved'} by ${upgradedBy(improvedOf(base)!.name, base.name)}`
  const carries = (piece: string) => rowCarries({ name, pieces }, piece)
  const fallen = standing?.fallen(carries)
  const compact = useCompactLoadout()
  const kinds = [
    ...(matching.some((profile) => profile.type === 'Ranged Weapons') ? ['Ranged'] : []),
    ...(matching.some((profile) => profile.type === 'Melee Weapons') ? ['Melee'] : []),
  ]
  // Folded profiles would hide which weapon is improved, so a compact row says it beside its name.
  const improvementInLabel = compact || count === 1
  const improvementLine = improvement ? <span className="block font-rules text-2xs text-parchment">{improvement}</span> : null
  const profiles = (
    <>
      <WeaponProfiles weapons={matching} rules={rules} showName={weaponProfileGroups(matching).length > 1} showCount={false} embedded />
      {improvement && count > 1 ? (
        <div className="border-t border-edge">
          {improvementInLabel ? null : <div className="px-2.5 pt-1.5">{improvementLine}</div>}
          <WeaponProfiles
            weapons={printed.flatMap((profile) => improvedOf(profile) ?? [])}
            rules={rules}
            showName={false}
            showCount={false}
            embedded
          />
        </div>
      ) : null}
    </>
  )
  const label = (
    <span className="min-w-0 flex-1">
      <span className={`flex flex-wrap items-center gap-1.5 text-sm font-semibold ${fallen ? 'line-through' : ''}`}>
        {title ??
          (split && name.split(' and ').length > 2 ? (
            <span className="flex flex-col">
              {name.split(' and ').map((part) => (
                <span key={part}>{part}</span>
              ))}
            </span>
          ) : (
            <span>{name}</span>
          ))}
        {compact
          ? kinds.map((kind) => (
              <span key={kind} className={`${OUTLINE_TAG} border-runner text-dim`}>
                {kind}
              </span>
            ))
          : null}
      </span>
      {improvementInLabel ? improvementLine : null}
      {annotation}
    </span>
  )
  return (
    <li
      aria-label={name}
      data-fallen={fallen || undefined}
      data-taken={count > 0 || undefined}
      data-sought={standing?.sought(carries) || undefined}
      className={`${OPTION} scroll-mt-2.5 print:break-inside-avoid ${count && highlightSelection ? PICKED : 'border-edge'} ${fallen || muted ? 'opacity-50' : ''} ${optional ? 'border-dashed' : ''} ${onSelect ? 'cursor-pointer hover:bg-raised' : ''}`}
      {...(onSelect
        ? {
            role: 'button',
            'aria-pressed': pressed,
            tabIndex: 0,
            // A press on a control inside, such as a keyword's tooltip or the toggle that opens folded profiles, is that
            // control's alone.
            onClick: (event: MouseEvent<HTMLLIElement>) => {
              if ((event.target as Element).closest('a, button, input, label, summary, [role="button"]') === event.currentTarget) onSelect()
            },
            onKeyDown: (event: KeyboardEvent<HTMLLIElement>) => {
              if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
              event.preventDefault()
              onSelect()
            },
          }
        : {})}
    >
      {instructions?.map((instruction) => (
        <div
          key={blocksText(instruction)}
          data-option-instruction
          className="space-y-0.5 p-2.5 font-rules text-xs leading-[1.125rem] text-dim"
        >
          <Blocks blocks={instruction} />
        </div>
      ))}
      <div className="flex items-center gap-2 px-2.5 py-1.5" data-equipped={count > 0}>
        {label}
        {points ? <PointsBadge points={points} each={each} /> : null}
        {control ?? (
          <span className="chip readout" aria-label={`${name} count`}>
            {count}
          </span>
        )}
      </div>
      <div>
        {compact && matching.length ? (
          <details>
            <summary className="mx-2.5 mb-1.5 flex w-fit cursor-pointer list-none items-center gap-1 font-rules text-2xs text-dim [&::-webkit-details-marker]:hidden">
              <DisclosureChevron className="size-3.5" />
              {matching.length > 1 ? `${matching.length} profiles` : 'Profile'}
            </summary>
            {profiles}
          </details>
        ) : (
          profiles
        )}
        <OptionAbilities
          option={{ name, pieces: pieces ? [...pieces] : undefined }}
          abilities={abilities}
          rules={rules}
          skip={skipAbilities}
        />
      </div>
    </li>
  )
}

/** What a battle knows of a unit's models, asked of each row through whether the row carries a named piece. */
export type StandingWargear = {
  /**
   * For a split unit's half: its models, by kind where the list tells them apart, and whether a row carries what only the
   * other half holds, which its datasheet leaves out.
   */
  half?: {
    models: number
    lines?: readonly Pick<ModelLine, 'models' | 'wargear'>[] | undefined
    absent: (carries: (piece: string) => boolean) => boolean
  }
  /** Whether a piece the row carries is held by no model still standing. */
  fallen: (carries: (piece: string) => boolean) => boolean
  /** Whether the row carries what tells apart the models a player asked to see. */
  sought: (carries: (piece: string) => boolean) => boolean
  /** How many of a piece the row carries the models still standing hold, where the battle knows who holds it. */
  left: (carries: (piece: string) => boolean) => number | undefined
}

/** How a battle reads each weapon of a datasheet, from what it knows of the unit's models. */
export const standingMark =
  (standing: StandingWargear): WeaponMark =>
  (profiles) => {
    const carries = (piece: string) => profilesCarry(profiles, piece)
    return { fallen: standing.fallen(carries), sought: standing.sought(carries), left: standing.left(carries) }
  }

/** Waits for the complete loadout so its sections arrive together instead of in stages. */
export function LoadoutLoading() {
  return (
    <output className="block h-full" aria-label="Loading loadout">
      <div className="space-y-2 border-b border-edge p-2.5">
        <Skeleton className="h-4 w-32" />
        <div className="flex gap-2">
          <Skeleton className="h-6 w-14" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
      <div className="space-y-4 p-2.5">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="space-y-2 border-t border-edge pt-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-20" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading loadout…</span>
    </output>
  )
}

function ChoiceOption({
  option,
  selected,
  highlightSelection = true,
  disabled = false,
  onSelect,
  action,
  annotation,
  children,
}: {
  option: LoadoutOption
  selected: boolean
  highlightSelection?: boolean
  disabled?: boolean
  onSelect?: () => void
  action?: ReactNode
  annotation?: ReactNode
  children: ReactNode
}) {
  return (
    <article className={`relative ${OPTION} ${selected && highlightSelection ? PICKED : 'border-edge'}`}>
      {onSelect ? (
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`Select ${option.name}`}
          disabled={disabled}
          onClick={onSelect}
          className={`absolute inset-0 z-0 w-full ${disabled ? 'cursor-wait' : 'cursor-pointer hover:bg-raised'}`}
        />
      ) : null}
      <div className="pointer-events-none relative z-10 [&_button]:pointer-events-auto">
        <div className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-bone">{option.name}</span>
            {annotation}
          </span>
          {/* As tall as the reminder button a chosen option gains, so choosing one does not shift the rows below. */}
          <span className="flex min-h-6 shrink-0 items-center gap-1.5">
            {option.points ? <PointsBadge points={option.points} /> : null}
            {action}
          </span>
        </div>
        {children}
      </div>
    </article>
  )
}

/** What an option costs or changes, as every wargear and Enhancement row shows it. */
function PointsBadge({ points, each = false }: { points: number; each?: boolean }) {
  return (
    <span className="chip shrink-0 text-info">
      {signedPoints(points)} {each ? 'each' : 'pts'}
    </span>
  )
}

/** Points an option adds or saves, as its row or menu writes them, with a true minus sign. */
export const signedPoints = (points: number) => (points < 0 ? `−${-points}` : `+${points}`)

/** Declining an optional group, which is itself one of the answers it offers. */
function DeclineButton({
  label,
  chosen,
  editable,
  disabled = false,
  onDecline,
}: {
  label: string
  chosen: boolean
  editable: boolean
  disabled?: boolean
  onDecline: () => void
}) {
  const cursor = disabled ? 'cursor-wait' : editable ? 'hover:bg-raised' : 'cursor-not-allowed'
  return (
    <button
      type="button"
      aria-pressed={!chosen}
      disabled={!editable || disabled}
      onClick={onDecline}
      className={`w-full ${OPTION} px-2.5 py-2 text-left text-xs font-semibold text-bone ${cursor} ${!chosen ? PICKED : 'border-edge'}`}
    >
      {label}
    </button>
  )
}

/** An enhancement or a unit upgrade: a choice with prose rather than a weapon profile. */
export function SpecialChoice({
  choice,
  unitName,
  labelled = true,
  editable,
  controlsDisabled = false,
  onChoose,
  showOptions = true,
  reminders,
  detachmentRuleOwners,
}: {
  choice: LoadoutChoice
  unitName: string
  /** Whether it names itself; alone in a section, the section's heading already does. */
  labelled?: boolean
  editable: boolean
  controlsDisabled?: boolean
  onChoose: (key: string, optionId: string) => void
  showOptions?: boolean
  reminders?: ReminderControls
  /** Whose rules each detachment's are, by detachment id, as `detachmentRuleOwners` names them. */
  detachmentRuleOwners?: Readonly<Record<string, string>>
}) {
  const heading = choice.kind === 'upgrade' ? 'Unit upgrades' : choice.name
  const options = showOptions ? defaultFirst(choice.options) : choice.options.filter((option) => choice.chosen === option.id)
  const subject = (option: LoadoutOption) => ({
    id: option.id,
    kind: choice.kind ?? 'upgrade',
    name: option.name,
    description: option.description,
    ...(option.reminder ? { reminder: option.reminder } : {}),
    ...(option.mergedIds ? { mergedIds: option.mergedIds } : {}),
  })
  const choose = (optionId: string) => onChoose(choice.key, optionId)
  if (!showOptions && !choice.chosen) return null
  return (
    <fieldset aria-label={`${unitName} ${heading}`} className="m-0 min-w-0 border-0">
      <legend className={labelled ? 'eyebrow mb-1.5' : 'sr-only'}>{heading}</legend>
      <div className="space-y-1.5">
        {choice.optional && showOptions ? (
          <DeclineButton
            label={`No ${choice.kind === 'upgrade' ? 'upgrade' : 'enhancement'}`}
            chosen={Boolean(choice.chosen)}
            editable={editable}
            disabled={controlsDisabled}
            onDecline={() => choose('')}
          />
        ) : null}
        {options.map((option) => {
          // An enhancement reads as its detachment's: by its VS Data id, as that detachment's page shows it; else by its text.
          const owner = option.detachment && detachmentRuleOwners?.[option.detachment]
          // Where the rules version publishes no record of its id, its detachment's record of its name stands in, never its
          // text's: with the owner's units unread, a text token takes the first record printing it, whichever detachment's.
          const text =
            option.vsDataId && owner ? (
              <SummaryById
                catalogueId={ownerCatalogueId(owner)}
                id={option.vsDataId}
                className={PROSE}
                fallback={<SummaryByName name={option.name} className={PROSE} />}
              />
            ) : option.description ? (
              <RuleText text={option.description} rules={option.keywordRules} className={PROSE} {...(owner ? { name: option.name } : {})} />
            ) : owner ? (
              <SummaryByName name={option.name} className={PROSE} />
            ) : null
          const reminder =
            reminders && choice.chosen === option.id ? <ReminderButton subject={subject(option)} controls={reminders} rule={text} /> : null
          return (
            <ChoiceOption
              key={option.id}
              option={option}
              selected={choice.chosen === option.id}
              highlightSelection={showOptions}
              disabled={controlsDisabled}
              onSelect={editable ? () => choose(option.id) : undefined}
              action={
                reminder && owner ? <DatasheetUnit.Provider value={owner}>{reminder}</DatasheetUnit.Provider> : (reminder ?? undefined)
              }
            >
              {text ? (
                <div className="border-t border-edge px-2.5 pb-2">
                  {owner ? <DatasheetUnit.Provider value={owner}>{text}</DatasheetUnit.Provider> : text}
                </div>
              ) : null}
            </ChoiceOption>
          )
        })}
      </div>
    </fieldset>
  )
}

/** A group that holds one thing: which one. */
export function EitherChoice({
  choice,
  unitName,
  labelled = true,
  editable,
  controlsDisabled = false,
  onChoose,
  weapons,
  abilities,
  rules,
  showOptions = true,
  optionNote,
}: Described & {
  choice: LoadoutChoice
  unitName: string
  /** Whether it names itself; alone in a section, the section's heading already does. */
  labelled?: boolean
  editable: boolean
  controlsDisabled?: boolean
  onChoose: (key: string, optionId: string) => void
  showOptions?: boolean
  optionNote?: OptionNote
}) {
  const options = showOptions ? defaultFirst(choice.options) : choice.options.filter((option) => choice.chosen === option.id)
  return (
    <fieldset
      aria-label={`${unitName} ${choice.slotLabel ? `${choice.slotLabel} ` : ''}${choice.name}`}
      className="m-0 min-w-0 border-0 p-0"
    >
      <legend className={labelled ? 'eyebrow p-0' : 'sr-only'}>
        {choice.slotLabel ? `${choice.slotLabel} · ` : null}
        {choice.name}
      </legend>
      <div className="mt-1.5 space-y-1.5">
        {choice.optional && showOptions ? (
          <DeclineButton
            label="None"
            chosen={Boolean(choice.chosen)}
            editable={editable}
            disabled={controlsDisabled}
            onDecline={() => onChoose(choice.key, '')}
          />
        ) : null}
        {options.map((option) => (
          <ChoiceOption
            key={option.id}
            option={option}
            selected={choice.chosen === option.id}
            highlightSelection={showOptions}
            disabled={controlsDisabled}
            onSelect={editable ? () => onChoose(choice.key, option.id) : undefined}
            annotation={optionNote?.(choice.key, option.id)}
          >
            <OptionProfiles option={option} weapons={weapons} rules={rules} showCount={Boolean(option.pieceCounts?.length)} />
            <OptionAbilities option={option} abilities={abilities} rules={rules} />
            {option.description ? (
              <div className="border-t border-edge px-2.5 pb-2">
                <RuleText text={option.description} rules={option.keywordRules ?? rules} className={PROSE} />
              </div>
            ) : null}
          </ChoiceOption>
        ))}
      </div>
    </fieldset>
  )
}

/** A group the squad divides between its options: a count against each. */
export function SpreadChoice({
  choice,
  editable,
  controlsDisabled = false,
  onSpread,
  weapons,
  abilities,
  rules,
  showOptions = true,
  optionNote,
  saved,
}: Described & {
  choice: LoadoutChoice
  editable: boolean
  controlsDisabled?: boolean
  onSpread: (key: string, update: SpreadUpdate) => void
  showOptions?: boolean
  optionNote?: OptionNote
  saved?: SpreadCounts
}) {
  const { taken, more, less } = spreadHandlers(choice, saved)

  return (
    <div>
      <p className="eyebrow flex items-baseline justify-between gap-2">
        <span>
          {choice.slotLabel ? `${choice.slotLabel} · ` : null}
          {choice.name}
        </span>
        <span className="readout normal-case">
          {taken}/{choice.room}
        </span>
      </p>
      <ul className="mt-1.5 space-y-1">
        {(showOptions ? defaultFirst(choice.options) : choice.options.filter((option) => option.count)).map((option) => (
          <li key={option.id} className={`${OPTION} ${option.count && showOptions ? PICKED : 'border-edge'}`}>
            <div className="flex items-center gap-2 px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold">{option.name}</span>
                {option.points ? <span className="readout text-2xs text-info">+{option.points} each</span> : null}
                {optionNote?.(choice.key, option.id)}
              </span>
              <PoolStepper
                name={option.name}
                count={option.count}
                editable={editable}
                disabled={controlsDisabled}
                onAdd={changeBy(more(option), choice.key, onSpread)}
                onRemove={changeBy(less(option), choice.key, onSpread)}
                blocked={increaseBlocked(choice, option)}
              />
            </div>
            <OptionProfiles option={option} weapons={weapons} rules={rules} />
            <OptionAbilities option={option} abilities={abilities} rules={rules} />
          </li>
        ))}
      </ul>
    </div>
  )
}

const NONE: readonly string[] = []
const everyName = () => true

/** The datasheet's abilities an option's name or pieces name, as a Storm Shield's. */
export function optionAbilities(option: Pick<LoadoutOption, 'name' | 'pieces'>, abilities: Datasheet['abilities']) {
  const names = [option.name, ...(option.pieces ?? [])]
  return abilities.filter(
    (ability) =>
      (ability.kind === 'datasheet' || ability.kind === 'upgrade' || ability.kind === 'wargear') &&
      names.some((name) => optionNameMatches(name, ability.name)),
  )
}

export function OptionAbilities({
  option,
  abilities,
  rules,
  skip = NONE,
}: {
  option: Pick<LoadoutOption, 'name' | 'pieces'>
  abilities: Datasheet['abilities']
  rules: Datasheet['keywordRules']
  skip?: readonly string[]
}) {
  const matching = optionAbilities(option, abilities).filter((ability) => !skip.includes(ability.id))
  return matching.length ? (
    <div data-slot="option-abilities" className="space-y-2 border-t border-edge px-2.5 pb-2">
      <AbilityNotes matching={matching} rules={rules} named={(ability) => !sameName(ability.name, option.name)} />
    </div>
  ) : null
}

/** Each ability's rule, under its name where `named` says the reader needs it. */
export function AbilityNotes({
  matching,
  rules,
  named = everyName,
}: {
  matching: Datasheet['abilities']
  rules: Datasheet['keywordRules']
  named?: (ability: Datasheet['abilities'][number]) => boolean
}) {
  // The owner's rules version, whose records its abilities' VS Data ids name.
  const catalogueId = useContext(DatasheetUnit)?.split('#')[0]
  return (
    <>
      {matching.map((ability) => {
        const byText = ability.description ? (
          <RuleText
            text={ability.description}
            rules={rules}
            className={PROSE}
            // The unit's own ability reads its record by id, as the datasheet's does; an upgrade is its detachment's.
            {...(ownAbility(ability) ? { name: ability.name, abilityId: ability.id } : {})}
          />
        ) : null
        return (
          <div key={ability.id}>
            {named(ability) ? <p className="eyebrow pt-2">{ability.name}</p> : null}
            {ability.vsDataId && catalogueId ? (
              // Its VS Data record first, in the owner's rules version: its text's token or profile id can name another
              // record of the same name. The text stands in only where that version publishes no record of the id.
              <SummaryById catalogueId={catalogueId} id={ability.vsDataId} className={PROSE} fallback={byText} />
            ) : (
              byText
            )}
          </div>
        )
      })}
    </>
  )
}

function OptionProfiles({
  option,
  weapons,
  rules,
  showCount = false,
}: {
  option: Pick<LoadoutOption, 'name' | 'pieces' | 'pieceCounts'>
  weapons: readonly WeaponProfileData[]
  rules: Datasheet['keywordRules']
  showCount?: boolean
}) {
  const matching = weaponProfilesFor(option, weapons)
  const counted = showCount
    ? matching.map((profile) => ({
        ...profile,
        count: option.pieceCounts?.find((piece) => weaponProfileNames(profile).some((name) => weaponPieceMatches(piece.name, name)))?.count,
      }))
    : matching
  return matching.length ? (
    <div className="border-t border-edge">
      <WeaponProfiles weapons={counted} rules={rules} showName={weaponProfileGroups(matching).length > 1} showCount={showCount} embedded />
    </div>
  ) : null
}
