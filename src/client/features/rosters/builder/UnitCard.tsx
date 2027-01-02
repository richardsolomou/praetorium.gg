import {
  BellRing,
  BookmarkPlus,
  Copy,
  Crown,
  EllipsisVertical,
  Eraser,
  Link,
  MessageSquareWarning,
  Plus,
  Sparkles,
  Unlink,
  Users,
  X,
} from 'lucide-react'
import { type ComponentProps, createContext, type ReactElement, type ReactNode, useContext, useId } from 'react'
import { DatasheetMatchReasons } from '../../../components/DatasheetMatchReasons'
import type { UnitMatch } from '../rosterFind'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Attachment } from '../../../../core/attach'
import { nicknamedUnit } from '../../../../core/unitNotes'
import { FactionLabel, type FactionPresentation } from '../../../components/FactionMark'
import { asSentence, countLabel } from '../../../text'
import type { EmbarkChoice, StartTag } from './startModel'
import { PointsChip } from './PointsChip'
import { CustomTag } from './CustomUnit'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLongSub,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/Menu'

type BuiltUnit = {
  entryId: string
  name: string
  /** Left out where the card shows a unit in play rather than what it costs. */
  points?: number
  modelCount?: number
  wargear: { name: string; count: number }[]
  attachment: Attachment | null
  enhancements: string[]
  upgrades: string[]
}

/** A unit already in the roster to attach, or a datasheet to add as a new unit and attach in the same edit. */
export type AttachChoice =
  | { kind: 'roster'; key: number; name: string }
  | { kind: 'new'; entryId: string; name: string; points: number | null; over: number | null; reason: string | null }

/** Who this unit is joined to, in whichever direction the card is showing. */
export type Joined = { label: string; name: string; action?: string; onAct?: () => void }

type Props = {
  unit: BuiltUnit
  warlord?: boolean
  /** The player's name for the unit, shown above the datasheet name. */
  nickname?: string
  /** Only present for readers allowed to see it. */
  note?: string
  /** What the owner should check on the unit, such as which model carries an item. */
  check?: string
  /** Why a search of the roster found the unit. */
  match?: UnitMatch
  alliedFaction?: FactionPresentation
  selected: boolean
  /** Omit when the card has no detail pane to open, such as a frozen battle snapshot. */
  onSelect?: () => void
  /** Told as a press on the card begins, which may yet become a scroll. */
  onPress?: () => void
  joined?: Joined[]
  /** Where its player plans to start it, for a unit not starting on the battlefield. */
  start?: StartTag
  /** A last row of the card's own: what a battle has done to this unit, and what can be done about it. */
  status?: ReactNode
  /** Quiet icon actions of the card's own, beside its points. */
  tools?: ReactNode
  alertCount?: number
  editable?: boolean
  /** Destroyed in a battle but still drawn, as a bodyguard unit beside the characters who joined it: its name is struck through. */
  fallen?: boolean
} & Partial<Editing>

/** Everything a card only has while its roster can still be changed. */
type Editing = {
  onRemove: () => void
  onDuplicate: () => void
  canDuplicate: boolean
  duplicateLimit: string | null
  /** The datasheet `PricedMenu` answers for, in place of `canDuplicate`, `duplicateLimit` and whether to offer saving. */
  pricedAs?: string
  /** Absent for a visitor, who has no account to keep a loadout in. */
  onSaveLoadout?: () => void
  /** Absent for a unit standing alone, which has nothing to save with it. */
  onSaveAttachedUnit?: () => void
  /** Present while this unit leads or supports another. */
  onDetach?: () => void
  onReport?: () => void
  /** Turns customise mode on for the unit, opening its pane; absent where the unit doesn't build. */
  onCustomise?: () => void
  /** Asks to put the customised unit back as its datasheet prints it; present only on a customised unit. */
  onRemoveCustom?: () => void
  custom?: boolean
  customAbilities?: readonly string[]
  canJoin: AttachChoice[]
  onJoin: (choice: AttachChoice) => void
  canHost: AttachChoice[]
  onHost: (choice: AttachChoice) => void
  /** The units a transport starts with. */
  carries: string[]
  canBoard: EmbarkChoice[]
  canCarry: EmbarkChoice[]
  onEmbark: (choice: EmbarkChoice) => void
  /** Present while `start` is a transport the player can take the unit out of. */
  onDisembark?: () => void
  /** The offers describe the list before an edit still being priced, so none can be pressed. */
  embarkBusy: boolean
}

export function UnitCard({
  unit,
  warlord,
  nickname,
  note,
  check,
  match,
  alliedFaction,
  selected,
  onSelect,
  onPress,
  onRemove = noop,
  onDuplicate = noop,
  canDuplicate = true,
  duplicateLimit = null,
  pricedAs,
  onSaveLoadout,
  onSaveAttachedUnit,
  onDetach,
  onReport,
  onCustomise,
  onRemoveCustom,
  custom = false,
  customAbilities = NONE,
  joined = NONE,
  canJoin = NONE,
  onJoin = noop,
  canHost = NONE,
  onHost = noop,
  carries = NONE,
  canBoard = NONE,
  canCarry = NONE,
  onEmbark = noop,
  onDisembark,
  embarkBusy = false,
  start,
  status,
  tools,
  alertCount = 0,
  editable = true,
  fallen = false,
}: Props) {
  // Inside a `phone-bleed` shelf the row's padding grows by the bleed so what it holds stays put, and a row indented
  // under another sets `--phone-bleed-start` to keep its own left edge.
  const rowClassName = `relative min-w-0 max-w-full border-b border-edge ${BLEED_PX_2} transition-colors [contain:layout_style] ${
    selected ? 'bg-raised' : 'hover:bg-panel/60'
  }`
  const gate = selected ? 'current' : undefined
  const actions = {
    editable,
    onDuplicate,
    canDuplicate,
    duplicateLimit,
    pricedAs,
    onSaveLoadout,
    onSaveAttachedUnit,
    onDetach,
    onReport,
    onCustomise,
    onRemoveCustom,
    onRemove,
  }
  // A reader keeps what only touches their own library or a report: saving the loadout and saying something is wrong.
  const hasActions = hasUnitMenu(actions)
  const menu = [{ index: 0, name: unit.name, actions }]
  // A row naming no unit only says the role this datasheet plays, so it is set as a tag before the name; its undoing is
  // the menu's Detach from unit whenever the menu offers that.
  const roles = joined.filter((row) => !row.name)
  const rows = joined.filter((row) => row.name)
  const looseRoleActions = roles.filter((row) => editable && row.action && !onDetach)
  const attaches = canJoin.length > 0 || canHost.length > 0
  const aboard = editable && onDisembark !== undefined

  // One target over the whole row, under everything on it, so the lines about an enhancement or a joined unit open it
  // too, while buttons that do something else take their clicks back.
  const card = (
    <>
      {onSelect ? (
        <Button
          variant="ghost"
          className="absolute inset-0 h-full w-full rounded-none hover:bg-transparent dark:hover:bg-transparent"
          data-print-hide
          onPointerDown={onPress}
          onClick={onSelect}
          aria-pressed={selected}
          aria-label={nicknamedUnit(unit.name, nickname)}
        />
      ) : null}
      <div data-onboarding="roster-unit-card" className="flex items-start gap-2.5 py-2.5">
        <div className="pointer-events-none min-w-0 flex-1 text-left">
          <span className="block text-[1.0625rem] leading-snug font-semibold wrap-anywhere text-bone">
            {roles.map((row) => (
              <span key={row.label} className={`${TAG} mr-1.5 align-[0.1em]`}>
                {row.label}
              </span>
            ))}
            <span className={fallen ? 'line-through opacity-75' : undefined}>{nickname ?? unit.name}</span>
            <ModelCount models={unit.modelCount} />
            {custom ? <CustomTag className="ml-1.5 align-[0.1em]" /> : null}
            {alertCount ? <UnitAlertMarker count={alertCount} unitName={unit.name} /> : null}
          </span>
          {nickname ? <span className="mt-0.5 block text-xs text-dim">{unit.name}</span> : null}
          {match ? <DatasheetMatchReasons {...match} /> : null}
          {alliedFaction ? (
            <span className="eyebrow mt-1 flex items-center gap-1 text-info">
              Allied unit · <FactionLabel faction={alliedFaction} />
            </span>
          ) : null}
          {warlord || unit.wargear.length ? (
            // One run of wargear rather than a line each; a separator is held to the piece before it, so no line starts with a dot.
            <ul className="mt-0.5 w-full min-w-0 text-xs text-dim">
              {warlord ? (
                <li className="inline">
                  <span className="font-semibold text-parchment" title="Warlord">
                    <Crown className="mr-1 inline size-3.5 fill-current align-[-0.15em]" aria-hidden />
                    Warlord
                  </span>
                  {unit.wargear.length ? <span aria-hidden>{'\u00a0· '}</span> : null}
                </li>
              ) : null}
              {unit.wargear.map((piece, at) => (
                <li key={piece.name} className="inline">
                  {piece.count === 1 ? null : <span className="readout">{piece.count}x </span>}
                  {piece.name}
                  {at < unit.wargear.length - 1 ? <span aria-hidden>{'\u00a0· '}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {unit.enhancements.map((enhancement) => (
            <span key={enhancement} className="mt-0.5 block text-xs font-semibold text-achieved">
              <span className="sr-only">Enhancement: </span>
              <span>{enhancement}</span>
            </span>
          ))}
          {unit.upgrades.map((upgrade) => (
            <span key={upgrade} className="mt-0.5 block text-xs font-semibold text-achieved">
              <span className="sr-only">Upgrade: </span>
              <span>{upgrade}</span>
            </span>
          ))}
          {customAbilities.map((ability, at) => (
            // The player names abilities freely, so two can share a name.
            // eslint-disable-next-line react/no-array-index-key
            <span key={`${at}:${ability}`} className="mt-0.5 block text-xs font-semibold text-achieved">
              <span className="sr-only">Custom ability: </span>
              <span>{ability}</span>
            </span>
          ))}
        </div>
        <span className="pointer-events-none relative z-10 flex shrink-0 items-center gap-0.5 [&_button]:pointer-events-auto">
          {tools}
          {unit.points === undefined ? null : <PointsChip points={unit.points} />}
          {hasActions ? (
            <UnitActionMenu name={unit.name} className="[&>button]:-my-1">
              <UnitMenuItems members={menu} />
            </UnitActionMenu>
          ) : null}
        </span>
      </div>

      {check ? (
        <div className={`${ROW} pointer-events-none items-start gap-2`} data-unit-check>
          <span className="eyebrow shrink-0 text-discarded">Check</span>
          <span className="min-w-0 flex-1 text-xs break-words">{check}</span>
        </div>
      ) : null}

      {note ? (
        <div className={`${ROW} ph-no-capture pointer-events-none items-start gap-2`} data-unit-note>
          <span className="eyebrow shrink-0 text-dim">Note</span>
          <span className="min-w-0 flex-1 text-xs break-words whitespace-pre-line line-clamp-3 print:line-clamp-none">{note}</span>
        </div>
      ) : null}

      {looseRoleActions.map((row) => (
        <div key={row.label} className={`${ROW} pointer-events-none relative z-10 justify-end [&_button]:pointer-events-auto`}>
          <QuietAction onClick={row.onAct}>{row.action}</QuietAction>
        </div>
      ))}

      {rows.map((row) => (
        <JoinedRow key={`${row.label}-${row.name}`} row={row} editable={editable} />
      ))}

      {start && !aboard ? <StartRow start={start} /> : null}

      {editable && (attaches || aboard || carries.length || canBoard.length || canCarry.length) ? (
        <div
          data-print-hide
          data-onboarding={attaches ? 'roster-unit-attach' : undefined}
          className={`${ROW} pointer-events-none relative z-10 flex-wrap gap-x-3 gap-y-1 [&_button]:pointer-events-auto [&>div]:m-0 [&>div]:p-0`}
        >
          {canJoin.length ? <AttachMenu label="Attach to unit" unit={unit.name} choices={canJoin} onChoose={onJoin} /> : null}
          {canHost.length ? <AttachMenu label="Attach unit" unit={unit.name} choices={canHost} onChoose={onHost} /> : null}
          {start && aboard ? <StartRow start={start} onRemove={onDisembark} busy={embarkBusy} /> : null}
          <BoardAction unit={unit.name} choices={canBoard} busy={embarkBusy} onEmbark={onEmbark} />
          {carries.map((name) => (
            <CarriesRow key={name} name={name} />
          ))}
          <CarryAction unit={unit.name} choices={canCarry} busy={embarkBusy} onEmbark={onEmbark} />
        </div>
      ) : null}

      {/* A wider gap than the rows above it: two counters side by side put one's `+` next to the other's `-`. */}
      {status ? (
        <div
          data-print-hide
          data-unit-status
          className={`${ROW} pointer-events-none relative z-10 flex-wrap gap-x-4 gap-y-1.5 [&_button]:pointer-events-auto`}
        >
          {status}
        </div>
      ) : null}
    </>
  )

  if (!hasActions) {
    return (
      <div data-unit={unit.name} data-gate={gate} className={rowClassName}>
        {card}
      </div>
    )
  }

  return (
    <UnitContextMenu members={menu} row={<div data-unit={unit.name} data-gate={gate} className={rowClassName} />}>
      {card}
    </UnitContextMenu>
  )
}

/** How many models a unit has, after its name; a single model says nothing. */
export function ModelCount({ models }: { models?: number }) {
  return models !== undefined && models > 1 ? (
    <span className="ml-1.5 font-medium text-faint">
      <span aria-hidden>×</span>
      <span className="sr-only">, </span>
      {models}
      <span className="sr-only"> models</span>
    </span>
  ) : null
}

const noop = () => undefined
const NONE: never[] = []

/** A line under the unit's name: who it is standing with, or what can be done with it. */
const ROW = 'flex items-center -mt-1.5 pb-1.5'
/** `px-2`, widened on each side by the bleed of a `phone-bleed` shelf the row sits in. */
const BLEED_PX_2 = 'pr-[calc(--spacing(2)+var(--phone-bleed,0px))] pl-[calc(--spacing(2)+var(--phone-bleed-start,var(--phone-bleed,0px)))]'
// As wide as its longest item, up to 16rem or the screen's width, past which a long item such as a limit's reason wraps.
const MENU = 'w-max max-w-[min(16rem,calc(100vw-1rem))]'

export function UnitActionMenu({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <span data-print-hide className={className}>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" className="text-faint hover:text-bone" aria-label={`Unit actions for ${name}`} />}
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={MENU}>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}
/** A small outlined caps label naming the part a datasheet plays. */
const TAG = 'inline-block rounded-sm border border-edge px-1.5 text-xs leading-5 font-medium text-dim'

/** A text button that stays out of the way of the row it acts on. */
function QuietAction({ onClick, disabled, children }: { onClick?: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Button
      data-print-hide
      variant="ghost"
      size="xs"
      className="!px-1 text-xs text-dim hover:bg-transparent hover:text-bone"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/** A row naming who a unit is joined to, and the button undoing it while the roster can be edited. */
function JoinedRow({ row, editable }: { row: Joined; editable: boolean }) {
  return (
    <div className={`${ROW} pointer-events-none relative z-10 flex-wrap gap-x-2 [&_button]:pointer-events-auto`}>
      <span className={`${TAG} shrink-0`}>{row.label}</span>
      <span className="min-w-24 flex-1 text-xs break-words text-dim">{row.name}</span>
      {editable && row.action ? <QuietAction onClick={row.onAct}>{row.action}</QuietAction> : null}
    </div>
  )
}

/**
 * Where a planned unit starts. Plan reserves changes it, and `onRemove` takes an embarked unit back out. A page can be handed over printed,
 * so it leaves a plan out.
 */
export function StartRow({ start, onRemove, busy }: { start: StartTag; onRemove?: () => void; busy?: boolean }) {
  return (
    <div
      className={`${ROW} ph-no-capture pointer-events-none relative z-10 flex-wrap gap-x-2`}
      data-unit-start
      data-print-hide={start.planned ? '' : undefined}
    >
      <span className={`${TAG} shrink-0`}>{start.label}</span>
      {start.name ? <span className="min-w-0 flex-1 text-xs wrap-anywhere text-dim">{start.name}</span> : null}
      {onRemove ? (
        <QuietAction onClick={onRemove} disabled={busy}>
          Remove
        </QuietAction>
      ) : null}
    </div>
  )
}

/** A unit a transport starts with, shown only while its player edits the list, and as private as the unit's own start. */
function CarriesRow({ name }: { name: string }) {
  return (
    <div className="ph-no-capture flex flex-wrap items-center gap-x-2" data-unit-carries>
      <span className={`${TAG} shrink-0`}>Carries</span>
      <span className="min-w-0 flex-1 text-xs wrap-anywhere text-dim">{name}</span>
    </div>
  )
}

type EmbarkProps = { unit: string; choices: readonly EmbarkChoice[]; busy?: boolean; onEmbark: (choice: EmbarkChoice) => void }

/** One press where a single transport can take the unit; a menu where there is a choice to make, or a reason to read. */
export function BoardAction({ unit, choices, busy, onEmbark }: EmbarkProps) {
  const [only, ...others] = choices
  if (!only) return null
  if (!others.length && only.reason === null) {
    const label = `Embark in ${only.name}`
    return (
      // The player names their transports, so a long name wraps inside the card.
      <Button
        {...QUIET_ADD}
        className={`${QUIET_ADD.className} ph-no-capture h-auto min-h-6 max-w-full shrink text-left whitespace-normal`}
        disabled={busy}
        aria-label={`${label}: ${unit}`}
        onClick={() => onEmbark(only)}
      >
        <Plus className="size-3.5" aria-hidden />
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </Button>
    )
  }
  return (
    <EmbarkMenu
      label="Embark in transport"
      unit={unit}
      items={choices.map((choice) => ({ choice, name: choice.name, detail: choice.load }))}
      busy={busy}
      onEmbark={onEmbark}
    />
  )
}

/** A transport nobody else fits in offers nothing. */
export function CarryAction({ unit, choices, busy, onEmbark }: EmbarkProps) {
  if (choices.every((choice) => choice.reason !== null)) return null
  return (
    <EmbarkMenu
      label="Embark unit"
      unit={unit}
      items={choices.map((choice) => ({ choice, name: choice.unit, detail: null }))}
      busy={busy}
      onEmbark={onEmbark}
    />
  )
}

function EmbarkMenu({
  label,
  unit,
  items,
  busy,
  onEmbark,
}: {
  label: string
  unit: string
  items: { choice: EmbarkChoice; name: string; detail: string | null }[]
  busy?: boolean
  onEmbark: (choice: EmbarkChoice) => void
}) {
  const id = useId()
  return (
    <CardMenu label={label} unit={unit} disabled={busy} className="ph-no-capture">
      {items.map(({ choice, name, detail }, at) => (
        <DropdownMenuItem
          key={`${choice.passenger}-${choice.transport}`}
          aria-label={`Embark ${choice.unit} in ${choice.name}`}
          aria-describedby={choice.reason ? `${id}-${at}` : undefined}
          disabled={busy || choice.reason !== null}
          className="items-start data-disabled:opacity-100"
          onClick={() => onEmbark(choice)}
        >
          <span className="min-w-0 flex-1 wrap-anywhere">
            <span className={choice.reason ? 'block text-faint' : 'block'}>{name}</span>
            {detail ? <span className="readout mt-0.5 block text-2xs text-dim">{detail}</span> : null}
            {choice.reason ? (
              <span id={`${id}-${at}`} className="mt-0.5 block text-2xs text-discarded">
                {asSentence(choice.reason)}
              </span>
            ) : null}
          </span>
        </DropdownMenuItem>
      ))}
    </CardMenu>
  )
}

export function AttachMenu({
  label,
  unit,
  choices,
  onChoose,
}: {
  label: string
  unit: string
  choices: AttachChoice[]
  onChoose: (choice: AttachChoice) => void
}) {
  return (
    <CardMenu label={label} unit={unit}>
      <AttachChoices choices={choices} onChoose={onChoose} />
    </CardMenu>
  )
}

function AttachChoices({ choices, onChoose }: { choices: AttachChoice[]; onChoose: (choice: AttachChoice) => void }) {
  const id = useId()
  const roster = choices.filter((choice) => choice.kind === 'roster')
  const added = choices.filter((choice) => choice.kind === 'new')
  return (
    <>
      {roster.length ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>In this roster</DropdownMenuLabel>
          {roster.map((choice) => (
            <DropdownMenuItem key={choice.key} onClick={() => onChoose(choice)}>
              {choice.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ) : null}
      {roster.length && added.length ? <DropdownMenuSeparator /> : null}
      {added.length ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>Add a new unit</DropdownMenuLabel>
          {added.map((choice) => (
            <DropdownMenuItem
              key={choice.entryId}
              aria-label={`Add new ${choice.name} and attach`}
              aria-describedby={choice.reason ? `${id}-${choice.entryId}` : undefined}
              disabled={Boolean(choice.reason)}
              className="items-start data-disabled:opacity-100"
              onClick={() => onChoose(choice)}
            >
              <Plus className={`mt-0.5 ${choice.reason ? 'text-faint' : 'text-info'}`} aria-hidden />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className={choice.reason ? 'block text-faint' : 'block'}>{choice.name}</span>
                {choice.reason ? (
                  <span id={`${id}-${choice.entryId}`} className="mt-0.5 block text-2xs text-discarded">
                    {choice.reason}
                  </span>
                ) : null}
              </span>
              <PointsChip points={choice.points} over={choice.over} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ) : null}
    </>
  )
}

/** How a card's quiet text actions that add something look. */
const QUIET_ADD = {
  'data-print-hide': true,
  variant: 'ghost',
  size: 'xs',
  className: '-ml-1 !px-1 text-2xs text-faint hover:bg-transparent hover:text-bone aria-expanded:text-bone',
} as const

/** A quiet text action opening a menu of what the unit can be paired with, named by its visible label first so speech input can reach it. */
function CardMenu({
  label,
  unit,
  disabled,
  className = '',
  children,
}: {
  label: string
  unit: string
  disabled?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={<Button {...QUIET_ADD} className={`${QUIET_ADD.className} ${className}`} aria-label={`${label}: ${unit}`} />}
      >
        <Plus className="size-3.5" aria-hidden />
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={`w-72 max-w-[calc(100vw-1rem)] ${className}`}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function UnitAlertMarker({ count, unitName }: { count: number; unitName: string }) {
  const summary = `${countLabel(count, 'alert')} set for ${unitName}`
  return (
    <Tooltip>
      <TooltipTrigger
        closeOnClick={false}
        render={<output aria-label={summary} className="pointer-events-auto relative z-10 ml-1 inline-flex align-middle text-parchment" />}
      >
        <BellRing className="size-3" aria-hidden />
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        {summary}
      </TooltipContent>
    </Tooltip>
  )
}

const DROPDOWN_PARTS = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator }
const CONTEXT_PARTS = { Item: ContextMenuItem, Separator: ContextMenuSeparator }

export type UnitMenuActions = Pick<
  Editing,
  | 'onDuplicate'
  | 'canDuplicate'
  | 'duplicateLimit'
  | 'pricedAs'
  | 'onSaveLoadout'
  | 'onSaveAttachedUnit'
  | 'onDetach'
  | 'onReport'
  | 'onCustomise'
  | 'onRemoveCustom'
  | 'onRemove'
> & {
  editable: boolean
  /** For a row with no attach buttons of its own, as a card has. */
  attach?: Pick<Editing, 'canJoin' | 'onJoin' | 'canHost' | 'onHost'>
}

/** Only an open menu reads it: every edit prices the list again, and handing the answer to each card would redraw them all. */
export const PricedMenu = createContext<
  (entryId: string) => Pick<UnitMenuActions, 'canDuplicate' | 'duplicateLimit'> & { canSave: boolean }
>(() => ({ canDuplicate: true, duplicateLimit: null, canSave: true }))

type MenuMember = { index: number; name: string; actions: UnitMenuActions }

export function hasUnitMenu(actions: UnitMenuActions) {
  return actions.editable || Boolean(actions.onSaveLoadout || actions.onSaveAttachedUnit || actions.onReport)
}

export function UnitContextMenu({ members, row, children }: { members: MenuMember[]; row: ReactElement; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={row}>{children}</ContextMenuTrigger>
      <ContextMenuContent className={MENU}>
        <UnitMenuItems members={members} context />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** An attached unit's menu names its units first, each opening its own actions: every unit's actions in one list run off the screen. */
export function UnitMenuItems({ members: given, context = false }: { members: MenuMember[]; context?: boolean }) {
  const priced = useContext(PricedMenu)
  const members = given.map((member) => {
    if (member.actions.pricedAs === undefined) return member
    const { canSave, ...duplicating } = priced(member.actions.pricedAs)
    const saving = canSave ? {} : { onSaveLoadout: undefined, onSaveAttachedUnit: undefined }
    return { ...member, actions: { ...member.actions, ...duplicating, ...saving } }
  })
  const parts = context ? CONTEXT_PARTS : DROPDOWN_PARTS
  const { Separator } = parts
  const [only, ...others] = members
  if (!only) return null
  if (!others.length) return <UnitActions parts={parts} {...only.actions} />
  const onSaveAttachedUnit = members.find(({ actions }) => actions.onSaveAttachedUnit)?.actions.onSaveAttachedUnit
  return (
    <>
      {members.map(({ index, name, actions }) => (
        <DropdownMenuLongSub key={index} label={<span className="min-w-0 wrap-anywhere">{name}</span>} className={MENU}>
          <UnitActions parts={parts} {...actions} onSaveAttachedUnit={undefined} />
        </DropdownMenuLongSub>
      ))}
      {onSaveAttachedUnit ? (
        <>
          <Separator />
          <SaveAttachedUnit Item={parts.Item} onSave={onSaveAttachedUnit} />
        </>
      ) : null}
    </>
  )
}

function SaveAttachedUnit({ Item, onSave }: { Item: typeof DropdownMenuItem; onSave: () => void }) {
  return (
    <Item opens onClick={onSave}>
      <Users /> <span>Save attached unit</span>
    </Item>
  )
}

/** A context menu takes it too, as both kinds of menu are built from the same parts. */
function AttachSub({ label, ...choices }: { label: string } & ComponentProps<typeof AttachChoices>) {
  return (
    <DropdownMenuLongSub
      label={
        <>
          <Link /> <span>{label}</span>
        </>
      }
      className="w-72 max-w-[calc(100vw-1rem)]"
    >
      <AttachChoices {...choices} />
    </DropdownMenuLongSub>
  )
}

function UnitActions({
  parts: { Item, Separator },
  editable,
  onDuplicate,
  canDuplicate,
  duplicateLimit,
  onSaveLoadout,
  onSaveAttachedUnit,
  onDetach,
  onReport,
  onCustomise,
  onRemoveCustom,
  onRemove,
  attach,
}: UnitMenuActions & {
  parts: typeof DROPDOWN_PARTS | typeof CONTEXT_PARTS
}) {
  const limitId = useId()
  const limit = canDuplicate ? null : duplicateLimit
  const saving = Boolean(onSaveLoadout || onSaveAttachedUnit)
  const saves = (
    <>
      {onSaveLoadout ? (
        <Item opens onClick={onSaveLoadout}>
          <BookmarkPlus /> <span>Save loadout</span>
        </Item>
      ) : null}
      {onSaveAttachedUnit ? <SaveAttachedUnit Item={Item} onSave={onSaveAttachedUnit} /> : null}
    </>
  )
  const reporting = onReport ? (
    <Item opens onClick={onReport}>
      <MessageSquareWarning /> <span>Something wrong?</span>
    </Item>
  ) : null
  if (!editable)
    return (
      <>
        {saves}
        {saving && onReport ? <Separator /> : null}
        {reporting}
      </>
    )
  return (
    <>
      <Item
        className="items-start data-disabled:opacity-100"
        aria-label="Duplicate unit"
        disabled={!canDuplicate}
        aria-describedby={limit ? limitId : undefined}
        onClick={onDuplicate}
      >
        <Copy className={`mt-0.5 ${canDuplicate ? '' : 'text-faint'}`} />
        <span className="min-w-0 flex-1">
          <span className={canDuplicate ? 'block' : 'block text-faint'}>Duplicate unit</span>
          {limit ? (
            <span id={limitId} className="mt-0.5 block text-2xs text-discarded">
              {limit}
            </span>
          ) : null}
        </span>
      </Item>
      {onCustomise ? (
        <Item onClick={onCustomise}>
          <Sparkles /> <span>Customise unit</span>
        </Item>
      ) : null}
      {onRemoveCustom ? (
        <Item opens onClick={onRemoveCustom}>
          <Eraser /> <span>Remove customisation</span>
        </Item>
      ) : null}
      {saving ? <Separator /> : null}
      {saves}
      {attach?.canJoin.length || attach?.canHost.length || onDetach ? <Separator /> : null}
      {attach?.canJoin.length ? <AttachSub label="Attach to unit" choices={attach.canJoin} onChoose={attach.onJoin} /> : null}
      {attach?.canHost.length ? <AttachSub label="Attach unit" choices={attach.canHost} onChoose={attach.onHost} /> : null}
      {onDetach ? (
        <Item onClick={onDetach}>
          <Unlink /> <span>Detach from unit</span>
        </Item>
      ) : null}
      {onReport ? <Separator /> : null}
      {reporting}
      <Separator />
      <Item variant="destructive" onClick={onRemove}>
        <X /> <span>Delete unit</span>
      </Item>
    </>
  )
}
