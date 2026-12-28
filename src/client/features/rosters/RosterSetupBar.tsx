import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { BookOpen, ChevronDown, Dot } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '../../components/Drawer'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import {
  allowsPointsBudget,
  type BattleSize,
  battleSizeName,
  battleSizeOptionLabel,
  customPointsBudget,
  detachmentPointBudget,
  GAME_SIZES,
  listSizeLabel,
  optionalRules,
  pickedOptionalRules,
  pointsBudgetError,
} from '../../../core/battle'
import { COMBAT_PATROL, PATROL_LIMIT } from '../../../core/combatPatrol'
import { currentCatalogueFamilyId } from '../../../core/retiredCatalogueIds'
import { FactionLabel, type FactionPresentation } from '../../components/FactionMark'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { PointsTotalError, PointsTotalInput } from '../../components/PointsTotalInput'
import { Problem } from '../../components/Problem'
import { dispositionTag } from '../../components/rosterSetup'
import { factionQuery } from '../../queries'
import { countLabel } from '../../text'
import type { OnboardingTarget } from '../../onboardingTargets'
import { useMediaQuery } from '../../useMediaQuery'
import { ChoiceMark, DETACHMENT_REFERENCE_ID, DetachmentsField, detachmentChoice, FactionSelect } from './ArmyChoiceFields'
import { undoToast } from './builder/offerUndo'
import { advanceOnboarding } from '../onboarding/onboarding'
import { OptionalRulesDialog } from './OptionalRulesDialog'
import type { RosterDraft } from './rosterDraft'
import type { RosterSetup, RosterSetupFaction, RosterSetupFactionOption } from './RosterSetupDialog'
import { reviewRosterSetup, type RosterSetupReview } from './rosterSetupReview'
import {
  atBattleSize,
  detachmentsProblem,
  dispositionChoice,
  pickedSetup,
  savesWithoutReview,
  withOfferedDisposition,
  withOptionalRule,
} from './setupChanges'
import { SetupReviewDialog } from './SetupReviewDialog'

/** The picker a player has open on the bar, with the setup it would save. */
export type SetupPartDraft = { part: 'detachments' | 'disposition' | 'size'; setup: RosterSetup }

/** What a popover's and a sheet's own change details share. */
type DismissDetails = { cancel: () => void; allowPropagation: () => void }

const UNDO_TOAST = 'roster-setup-undo'
const PART =
  'flex min-h-9 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-xs text-bone outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset aria-expanded:bg-raised sm:min-h-7'
const CHOOSE_DETACHMENTS = 'Choose detachments'
/** One line that a phone swipes and a wider screen wraps. */
const BAR = 'flex items-center gap-x-1 text-xs text-dim max-sm:shrink-0 max-sm:*:shrink-0 sm:-ml-1.5 sm:min-w-0 sm:flex-wrap'
const CHOICE = 'flex min-h-11 min-w-0 flex-1 items-center gap-3 bleed-px-1.5 py-1.5 text-left hover:bg-raised disabled:opacity-60'

/**
 * What a list is, as the controls that change it: each fact opens its own picker. A change that costs the list nothing
 * saves at once, with a way back; any other is reviewed first.
 */
export function RosterSetupBar({
  setup,
  faction,
  factions,
  draft,
  saving,
  guest,
  open,
  onOpen,
  onSave,
  onReviewed,
}: {
  setup: RosterSetup
  faction: RosterSetupFaction
  factions: readonly RosterSetupFactionOption[]
  draft: RosterDraft
  saving: boolean
  guest: boolean
  open: SetupPartDraft | null
  onOpen: (open: SetupPartDraft | null) => void
  onSave: (change: Partial<RosterSetup>) => void
  onReviewed: (review: RosterSetupReview) => Promise<void>
}) {
  const [review, setReview] = useState<RosterSetupReview | null>(null)
  const [choosingRules, setChoosingRules] = useState(false)

  // Units changed after a setup change may hold what it gave them, so the way back is offered only until then.
  const picks = JSON.stringify(draft.picks)
  const undoablePicks = useRef<string | null>(null)
  useEffect(() => {
    if (undoablePicks.current === null || undoablePicks.current === picks) return
    undoablePicks.current = null
    toast.dismiss(UNDO_TOAST)
  }, [picks])
  useEffect(() => () => void toast.dismiss(UNDO_TOAST), [])

  const save = (next: RosterSetup) => {
    onOpen(null)
    if (next.detachmentIds.length) advanceOnboarding('roster', 'roster-detachment', 'roster-size')
    if (next.limit !== setup.limit) advanceOnboarding('roster', 'roster-size', 'roster-picker')
    onSave(pickedSetup(next))
    // Only a list without units changes faction unreviewed, and units it takes next would not survive the way back.
    if (next.catalogueId !== setup.catalogueId) return
    const message =
      next.limit !== setup.limit
        ? `Battle size is now ${battleSizeName(next.limit)}`
        : next.pointsBudget !== setup.pointsBudget
          ? 'Points limit changed'
          : 'Detachments changed'
    const previous = pickedSetup(setup)
    undoablePicks.current = JSON.stringify(latest.current.picks)
    // At the top it would lie over the bar, and the choice a player makes next.
    undoToast(UNDO_TOAST, message, 'Undo the setup change', () => onSave(previous), 'bottom-center')
  }
  // A unit can still be added while a change is checked, so a check answers only for the units it read.
  const latest = useRef(draft)
  useEffect(() => {
    latest.current = draft
  }, [draft, latest])
  const checking = useMutation({ mutationFn: (next: RosterSetup) => reviewRosterSetup(latest.current, next) })
  const run = (next: RosterSetup) =>
    checking.mutate(next, {
      onSuccess: (checked) => {
        if (JSON.stringify(checked.source.picks) !== JSON.stringify(latest.current.picks)) run(next)
        else if (savesWithoutReview(checked)) save(next)
        else setReview(checked)
      },
    })
  /** Saves a change to the setup as it is now, or opens its review. Leaving the page or choosing again meanwhile drops it. */
  const check = (chosen: RosterSetup) => {
    const next = { ...setup, ...pickedSetup(chosen) }
    if (JSON.stringify(pickedSetup(next)) === JSON.stringify(pickedSetup(setup))) return show(null)
    run(next)
  }
  const show = (next: SetupPartDraft | null) => {
    checking.reset()
    // The way back would lie over the picker, and undo beneath what is being chosen in it.
    if (next) toast.dismiss(UNDO_TOAST)
    onOpen(next)
  }
  const opener = (part: SetupPartDraft['part']) => ({
    open: open?.part === part && !review,
    onOpenChange: (next: boolean, details: DismissDetails) => {
      if (checking.isPending) return
      // Escape or a press outside closes only the detachment reference open over the picker, which a popover can't tell is
      // there: it keeps itself open and hands the event on.
      if (!next && document.getElementById(DETACHMENT_REFERENCE_ID)) {
        details.cancel()
        details.allowPropagation()
        return
      }
      if (next) posthog.capture('roster_setup_opened', { part })
      show(next ? { part, setup } : null)
    },
  })
  const busy = saving || checking.isPending
  const problem = checking.isError ? <Problem error={checking.error} className="text-xs" /> : null

  const { selected } = detachmentChoice(faction, setup)
  const { dispositions, borrowable, borrowedError, chosenDisposition, shownDispositions, choosesDisposition } = shownDisposition(
    faction,
    setup,
  )
  const offeredRules = optionalRules(setup.limit)

  const chooseSize = (limit: number) => {
    const next = atBattleSize(setup, limit)
    if (limit === setup.limit) show(null)
    else if (next.detachmentIds.length && detachmentsProblem(faction, next)) show({ part: 'detachments', setup: next })
    else check(withOfferedDisposition(faction, next))
  }

  return (
    <div data-slot="roster-setup-bar" className={BAR}>
      <FactionSelect
        open
        ariaLabel="Faction"
        align="start"
        disabled={busy}
        factionOptions={factions}
        faction={faction}
        catalogueId={setup.catalogueId}
        className={cn(PART, 'h-auto w-auto border-0 bg-transparent hover:bg-raised data-popup-open:bg-raised')}
        trigger={
          <span className="flex min-w-0 items-center gap-1.5">
            <FactionLabel faction={faction} />
            <Chevron />
          </span>
        }
        header={
          <FactionReferenceLink
            to="/factions/$catalogueId"
            params={{ catalogueId: faction.slug }}
            className="flex min-h-9 items-center gap-1.5 border-b border-edge px-2.5 text-xs text-info hover:underline"
          >
            <BookOpen className="size-3.5" aria-hidden /> {faction.displayName} rules
          </FactionReferenceLink>
        }
        onChange={(catalogueId) => {
          if (currentCatalogueFamilyId(catalogueId) === currentCatalogueFamilyId(setup.catalogueId)) return
          show({
            part: 'detachments',
            setup: { ...setup, catalogueId, detachmentIds: [], disposition: null, borrowedDetachmentId: null },
          })
        }}
      />

      <SetupPicker
        {...opener('detachments')}
        label="Detachments"
        value={
          selected.map((detachment) => detachment.name).join(' + ') || (faction.withoutDetachments ? 'No detachment' : CHOOSE_DETACHMENTS)
        }
        onboarding="setup-detachments"
        className={cn(!setup.detachmentIds.length && !faction.withoutDetachments && 'font-semibold text-parchment')}
        wide
      >
        {open?.part === 'detachments' ? (
          <DetachmentsPicker
            draft={open.setup}
            initialFaction={faction}
            leaves={open.setup.catalogueId === setup.catalogueId ? 0 : draft.picks.length}
            busy={busy}
            checking={checking.isPending}
            problem={problem}
            onChange={(next) => show({ part: 'detachments', setup: next })}
            onCancel={() => show(null)}
            onDone={check}
          />
        ) : null}
      </SetupPicker>

      {choosesDisposition ? (
        <SetupPicker
          {...opener('disposition')}
          label="Force disposition"
          value={shownDispositions.map((entry) => entry.name).join(' or ')}
          shown={shownDispositions.map((entry) => (
            <span key={entry.id} className={dispositionTag(entry.id)}>
              {entry.name}
            </span>
          ))}
        >
          <div className="p-(--gutter)">
            <p className="rubric">Force disposition</p>
            <p className="mt-1 text-xs text-dim">
              You choose one before each battle, or when you seal the list for an event. Pick one now to have it chosen already.
            </p>
            <div className="phone-bleed mt-2 border-t border-edge">
              {dispositions.map((entry) => {
                const chosen = setup.disposition === entry.id
                return (
                  <div key={entry.id} className={cn('flex items-center border-b border-edge pr-1', chosen && 'bg-parchment/6')}>
                    <button
                      type="button"
                      aria-label={entry.name}
                      aria-pressed={chosen}
                      className={CHOICE}
                      onClick={() => {
                        onSave({ disposition: chosen ? null : entry.id })
                        show(null)
                      }}
                    >
                      <ChoiceMark chosen={chosen} />
                      <span className={dispositionTag(entry.id)}>{entry.name}</span>
                    </button>
                    <DispositionLink id={entry.id} className="grid size-9 place-items-center text-faint hover:text-bone">
                      <BookOpen className="size-4" aria-hidden />
                      <span className="sr-only">{entry.name} rules</span>
                    </DispositionLink>
                  </div>
                )
              })}
            </div>
          </div>
        </SetupPicker>
      ) : chosenDisposition ? (
        <OnlyDisposition disposition={chosenDisposition} />
      ) : null}

      <SetupPicker {...opener('size')} label="Battle size" value={listSizeLabel(setup)} onboarding="setup-size">
        <div className="p-(--gutter)">
          <p className="rubric">Battle size</p>
          <BattleSizeRows limit={setup.limit} sizes={faction.battleSizes} busy={busy} onChoose={chooseSize} />
          {allowsPointsBudget(setup.limit) ? (
            <PointsLimit key={setup.pointsBudget} setup={setup} busy={busy} onSet={(pointsBudget) => check({ ...setup, pointsBudget })} />
          ) : null}
          {offeredRules.length ? (
            <button
              type="button"
              className={cn(CHOICE, 'mt-3 w-full justify-between border-y border-edge')}
              onClick={() => {
                show(null)
                setChoosingRules(true)
              }}
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-bone">Optional rules</span>
                <span className="block text-xs text-dim">
                  {pickedOptionalRules(setup.limit, setup.optionalRules)
                    .map((rule) => rule.label)
                    .join(', ') || 'None'}
                </span>
              </span>
              <span className="text-xs text-info">Choose</span>
            </button>
          ) : null}
          {checking.isPending ? <output className="mt-2 block text-xs text-dim">Checking your list…</output> : null}
          {problem}
        </div>
      </SetupPicker>

      <OptionalRulesDialog
        open={choosingRules}
        onOpenChange={setChoosingRules}
        offered={offeredRules}
        picked={setup.optionalRules}
        onTogglePicked={(rule) => onSave(withOptionalRule(setup, rule.id))}
        borrowable={borrowable}
        borrowedDetachmentId={setup.borrowedDetachmentId}
        borrowedError={borrowedError}
        onChooseBorrowed={(borrowedDetachmentId) => onSave({ borrowedDetachmentId, disposition: null })}
      />
      {review ? (
        <SetupReviewDialog
          review={review}
          guest={guest}
          onBack={() => setReview(null)}
          onCancel={() => {
            setReview(null)
            show(null)
          }}
          onConfirm={async (confirmed) => {
            await onReviewed(confirmed)
            setReview(null)
            show(null)
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * The same facts while reading, as links to their rules. Each takes the box its picker has in Edit, with a dot where the
 * chevron was, so switching modes moves nothing.
 */
export function RosterReadBar({ setup, faction }: { setup: RosterSetup; faction: RosterSetupFaction }) {
  const { selected } = detachmentChoice(faction, setup)
  const { chosenDisposition, shownDispositions, choosesDisposition } = shownDisposition(faction, setup)
  return (
    <div data-slot="roster-setup-bar" className={BAR}>
      <ReadPart>
        <FactionReferenceLink
          to="/factions/$catalogueId"
          params={{ catalogueId: faction.slug }}
          className="flex min-w-0 items-center text-info underline-offset-2 hover:underline"
        >
          <FactionLabel faction={faction} />
        </FactionReferenceLink>
      </ReadPart>
      <ReadPart>
        <span className="min-w-0">
          {selected.map((detachment, index) => (
            <span key={detachment.id}>
              {index ? <span> + </span> : null}
              {detachment.referenceRoute === null ? (
                <span>{detachment.name}</span>
              ) : (
                <FactionReferenceLink
                  to="/factions/$catalogueId/detachments/$detachmentId"
                  params={{
                    catalogueId: detachment.referenceRoute?.catalogueId ?? faction.slug,
                    detachmentId: detachment.referenceRoute?.slug ?? detachment.slug,
                  }}
                  className="text-info underline-offset-2 hover:underline"
                >
                  {detachment.name}
                </FactionReferenceLink>
              )}
            </span>
          ))}
          {selected.length ? null : faction.withoutDetachments ? (
            <span className="text-dim">No detachment</span>
          ) : (
            // As wide as the prompt Edit has here, so what follows stays put.
            <span className="grid text-dim *:[grid-area:1/1]">
              <span className="invisible font-semibold" aria-hidden>
                {CHOOSE_DETACHMENTS}
              </span>
              <span>No detachment</span>
            </span>
          )}
        </span>
      </ReadPart>
      {choosesDisposition ? (
        <ReadPart>
          {shownDispositions.map((entry) => (
            <DispositionLink key={entry.id} id={entry.id} className={cn(dispositionTag(entry.id), 'hover:text-bone')}>
              {entry.name}
            </DispositionLink>
          ))}
        </ReadPart>
      ) : chosenDisposition ? (
        <OnlyDisposition disposition={chosenDisposition} />
      ) : null}
      <ReadPart last>
        <span className="min-w-0 text-dim">{listSizeLabel(setup)}</span>
      </ReadPart>
    </div>
  )
}

const ReadPart = ({ last = false, children }: { last?: boolean; children: ReactNode }) => (
  <span className={cn(PART, 'hover:bg-transparent')}>
    {children}
    {/* The last keeps the room without the dot, so it wraps where Edit's does. */}
    <span className="size-3.5 shrink-0 text-faint" aria-hidden>
      {last ? null : <Dot className="size-full" />}
    </span>
  </span>
)

/** The one disposition the detachments leave, which there is nothing to choose between. */
const OnlyDisposition = ({ disposition }: { disposition: { id: string; name: string } }) => (
  <DispositionLink id={disposition.id} className={cn(dispositionTag(disposition.id), 'mx-1.5 hover:text-bone')}>
    {disposition.name}
  </DispositionLink>
)

function shownDisposition(faction: RosterSetupFaction, setup: RosterSetup) {
  const { dispositions, borrowable, borrowedError } = dispositionChoice(faction, setup)
  const chosenDisposition = dispositions.find(
    (entry) => entry.id === (setup.disposition ?? (dispositions.length === 1 && dispositions[0]!.id)),
  )
  return {
    dispositions,
    borrowable,
    borrowedError,
    chosenDisposition,
    shownDispositions: chosenDisposition ? [chosenDisposition] : dispositions,
    choosesDisposition: dispositions.length > 1,
  }
}

const Chevron = () => <ChevronDown className="size-3.5 shrink-0 text-faint print:hidden" aria-hidden />

function DispositionLink({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  return (
    <Link to="/force-dispositions/$dispositionId" params={{ dispositionId: id }} className={className}>
      {children}
    </Link>
  )
}

/** A Combat Patrol's bar: its force is fixed, so its faction and patrol change together in the setup dialog. */
export function PatrolSetupBar({ faction, patrolName, onOpen }: { faction: FactionPresentation; patrolName?: string; onOpen: () => void }) {
  return (
    <div data-slot="roster-setup-bar" className="-ml-1.5 flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-dim">
      <FactionReferenceLink
        to="/factions/$catalogueId"
        params={{ catalogueId: faction.slug }}
        className="flex items-center px-1.5 text-info underline-offset-2 hover:underline"
      >
        <FactionLabel faction={faction} />
      </FactionReferenceLink>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Combat Patrol: ${patrolName ?? 'Choose a Combat Patrol'}`}
        className={PART}
        onClick={() => {
          posthog.capture('roster_setup_opened', { part: 'patrol' })
          onOpen()
        }}
      >
        <span className="min-w-0">{patrolName ?? 'Choose a Combat Patrol'}</span>
        <Chevron />
      </button>
      <span className="px-1.5">{COMBAT_PATROL}</span>
    </div>
  )
}

/** The battle sizes to choose from, and Combat Patrol where a new list can still be one. */
export function BattleSizeRows({
  limit,
  sizes,
  patrols = false,
  busy = false,
  onChoose,
}: {
  limit: number
  /** What the faction's rules version records; a list without a faction yet reads the usual allowances. */
  sizes?: readonly BattleSize[]
  patrols?: boolean
  busy?: boolean
  onChoose: (limit: number) => void
}) {
  const row = (size: number, name: string, facts: string, label: string) => {
    const chosen = size === limit
    return (
      <button
        key={size}
        type="button"
        aria-label={label}
        aria-pressed={chosen}
        disabled={busy}
        className={cn(CHOICE, 'w-full border-b border-edge', chosen && 'bg-parchment/6')}
        onClick={() => onChoose(size)}
      >
        <ChoiceMark chosen={chosen} />
        <span className="min-w-0 flex-1 text-sm font-medium text-bone">{name}</span>
        <span className="readout shrink-0 text-xs text-dim">{facts}</span>
      </button>
    )
  }
  return (
    <div className="phone-bleed mt-2 border-t border-edge">
      {patrols ? row(PATROL_LIMIT, COMBAT_PATROL, 'A fixed force', COMBAT_PATROL) : null}
      {GAME_SIZES.map((size) => {
        const allowance = detachmentPointBudget(size.limit, sizes)
        const facts = `${size.limit.toLocaleString('en')} pts${allowance === null ? '' : ` · ${allowance} DP`}`
        return row(size.limit, size.name, facts, battleSizeOptionLabel(size))
      })}
    </div>
  )
}

/** One fact on the bar and the picker behind it: a popover beside it, or a sheet from the foot of a phone. */
export function SetupPicker({
  label,
  value,
  shown,
  wide = false,
  onboarding,
  className,
  open,
  onOpenChange,
  children,
}: {
  label: string
  value: string
  shown?: ReactNode
  wide?: boolean
  onboarding?: OnboardingTarget
  className?: string
  open: boolean
  onOpenChange: (open: boolean, details: DismissDetails) => void
  children: ReactNode
}) {
  const phone = useMediaQuery('(max-width: 639px)')
  const trigger = <button type="button" aria-label={`${label}: ${value}`} data-onboarding={onboarding} className={cn(PART, className)} />
  const face = (
    <>
      {shown ?? <span className="min-w-0">{value}</span>}
      <Chevron />
    </>
  )
  return phone ? (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerTrigger render={trigger}>{face}</DrawerTrigger>
      <DrawerContent>
        <DrawerTitle className="sr-only">{label}</DrawerTitle>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)] [--gutter:--spacing(4)]">
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  ) : (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger}>{face}</PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          'flex max-h-(--available-height) max-w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-y-auto p-0 [--gutter:--spacing(3)]',
          wide ? 'w-2xl' : 'w-88',
        )}
      >
        <PopoverTitle className="sr-only">{label}</PopoverTitle>
        {children}
      </PopoverContent>
    </Popover>
  )
}

function DetachmentsPicker({
  draft,
  initialFaction,
  leaves,
  busy,
  checking,
  problem,
  onChange,
  onCancel,
  onDone,
}: {
  draft: RosterSetup
  initialFaction: RosterSetupFaction
  /** The units another faction leaves behind. */
  leaves: number
  busy: boolean
  checking: boolean
  problem: ReactNode
  onChange: (next: RosterSetup) => void
  onCancel: () => void
  onDone: (next: RosterSetup) => void
}) {
  const known = initialFaction.id === draft.catalogueId
  const { data, error } = useQuery({ ...factionQuery(draft.catalogueId), enabled: !known })
  const faction = known ? initialFaction : (data ?? null)
  const { selected, toggled, pointsError } = detachmentChoice(faction, draft)
  // The disposition is settled on Done, so one a swap drops for a moment is still the list's when it is offered again.
  const hold = (detachmentIds: string[]) => onChange({ ...draft, detachmentIds })
  const blocked = faction ? detachmentsProblem(faction, draft) : null
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-(--gutter)">
        {known ? null : (
          <p className="mb-3 text-sm text-discarded">
            {faction ? `Changing to ${faction.displayName}` : 'Changing faction'}
            {leaves ? ` removes ${countLabel(leaves, 'unit')} from this list.` : '.'}
          </p>
        )}
        {error ? <Problem error={error} /> : null}
        <DetachmentsField
          key={draft.catalogueId}
          open
          faction={faction}
          setup={draft}
          onToggle={(id) => hold(toggled(id))}
          onRemoveUnavailable={() => hold(selected.map((detachment) => detachment.id))}
        />
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-edge bg-sunken p-(--gutter)">
        <div className="mr-auto min-w-0 flex-1 text-xs text-dim">
          {/* The field already explains its own points. */}
          {problem ?? (blocked && blocked !== pointsError ? blocked : null)}
        </div>
        <Button variant="outline" disabled={checking} onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={busy || !faction || Boolean(blocked)} onClick={() => onDone(withOfferedDisposition(faction, draft))}>
          {checking ? 'Checking…' : 'Done'}
        </Button>
      </div>
    </>
  )
}

/** The points agreed in place of the battle size's own, typed and then set. */
function PointsLimit({ setup, busy, onSet }: { setup: RosterSetup; busy: boolean; onSet: (budget: number | null) => void }) {
  const [text, setText] = useState(setup.pointsBudget == null ? '' : String(setup.pointsBudget))
  const typed = text.trim() ? Number(text) : null
  const error = pointsBudgetError(setup.limit, typed)
  const budget = error ? null : customPointsBudget(setup.limit, typed)
  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!error && !busy && budget !== setup.pointsBudget) onSet(budget)
      }}
    >
      <Label className="eyebrow block" htmlFor="bar-points-limit">
        Points limit
      </Label>
      <div className="mt-1 flex items-center gap-2">
        <PointsTotalInput
          id="bar-points-limit"
          className="min-w-0 flex-1"
          limit={setup.limit}
          value={text}
          error={error}
          onChange={setText}
        />
        <Button type="submit" variant="outline" className="h-11" disabled={busy || Boolean(error) || budget === setup.pointsBudget}>
          Set limit
        </Button>
      </div>
      <PointsTotalError id="bar-points-limit" error={error} />
    </form>
  )
}
