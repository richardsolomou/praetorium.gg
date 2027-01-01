import { BookOpen } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ChoiceMark } from '../../components/SetupPicker'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { detachmentLimit, detachmentPointBudget, detachmentPointsError, enforces, isKotcLimit } from '../../../core/battle'
import { currentCatalogueFamilyId } from '../../../core/retiredCatalogueIds'
import { matchesSearch } from '../../text'
import { SearchField } from '../../components/SearchField'
import { FactionLabel } from '../../components/FactionMark'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { centreSelected, SearchableSelect, searchGroups } from '../../components/SearchableSelect'
import { Problem } from '../../components/Problem'
import { type DetachmentRefusal, detachmentRefusal, dispositionTag } from '../../components/rosterSetup'
import { useFavouriteFactions } from '../../favouriteFactions'
import { favouriteDetachmentsFirst, useFavouriteDetachments } from '../../favouriteDetachments'
import { DetachmentReference } from '../reference/factions/DetachmentReference'
import { FavouriteDetachmentToggle } from '../reference/factions/FavouriteDetachmentToggle'
import { FavouriteFactionToggle } from '../reference/factions/FavouriteFactionToggle'
import { factionSelectGroups } from './builder/factions'
import type { RosterSetup, RosterSetupFaction, RosterSetupFactionOption } from './RosterSetupDialog'

/** The detachment reference open over the picker, which a picker in a popover must not close along with it. */
export const DETACHMENT_REFERENCE_ID = 'detachment-reference-dialog'

type Detachment = RosterSetupFaction['detachments'][number]
type DetachmentSetup = Pick<RosterSetup, 'catalogueId' | 'detachmentIds' | 'limit' | 'waivedRules'>

/**
 * A faction's chosen Detachments at a list's size, where a waived restriction still shapes the choice: a size with no
 * cap on Detachments or their points offers a different set.
 */
export function detachmentChoice(faction: RosterSetupFaction | null | undefined, setup: Omit<DetachmentSetup, 'catalogueId'>) {
  const singleDetachment = isKotcLimit(setup.limit) && enforces(setup.waivedRules, 'detachments')
  const selected = faction?.detachments.filter((detachment) => setup.detachmentIds.includes(detachment.id)) ?? []
  const allowance = detachmentPointBudget(setup.limit, faction?.battleSizes)
  const spent = selected.reduce((sum, detachment) => sum + (detachment.points ?? 0), 0)
  return {
    singleDetachment,
    selected,
    /** What the list holds that the faction no longer offers. */
    unavailableIds: faction ? setup.detachmentIds.filter((id) => !faction.detachments.some((detachment) => detachment.id === id)) : [],
    allowance,
    spent,
    pointsError: detachmentPointsError(selected, allowance, setup.waivedRules),
    toggled: (id: string) =>
      setup.detachmentIds.includes(id)
        ? setup.detachmentIds.filter((candidate) => candidate !== id)
        : singleDetachment
          ? [id]
          : [...setup.detachmentIds, id].slice(0, detachmentLimit(setup.limit, setup.waivedRules)),
  }
}

type FactionChoice = {
  factionOptions: readonly RosterSetupFactionOption[]
  catalogueId: string
  onChange: (catalogueId: string) => void
}

/** The factions on offer under their headings, favourites first, and the one a list plays by its current rules version. */
function factionGroups({ factionOptions, catalogueId }: Omit<FactionChoice, 'onChange'>, favourites: ReadonlySet<string>) {
  const offered = factionOptions.filter((entry) => entry.isDefault !== false)
  return {
    groups: factionSelectGroups(offered, favourites),
    chosenId: offered.find((entry) => currentCatalogueFamilyId(entry.id) === currentCatalogueFamilyId(catalogueId))?.id ?? catalogueId,
  }
}

/** The faction a list plays, as a field of a form. */
export function FactionField({
  id,
  open,
  disabled,
  faction,
  onChange,
  ...choice
}: FactionChoice & { id: string; open: boolean; disabled?: boolean; faction: RosterSetupFaction | null }) {
  const { favourites } = useFavouriteFactions(open)
  const { groups, chosenId } = factionGroups(choice, favourites)
  return (
    <>
      <Label className="eyebrow block" htmlFor={id}>
        Faction
      </Label>
      <SearchableSelect
        id={id}
        disabled={disabled}
        groups={groups}
        selectedFaction={faction ?? undefined}
        value={chosenId}
        onValueChange={onChange}
        placeholder="Pick a faction"
        searchPlaceholder="Search factions…"
        className="mt-1 h-auto min-h-11 py-2"
      />
    </>
  )
}

/**
 * The factions as rows to press, each with its reference, laid out as the detachments beside it on a roster's bar. It opens
 * at the faction the list plays, so the search stays above what scrolls.
 */
export function FactionRows({ favourites, onChange, ...choice }: FactionChoice & { favourites: ReadonlySet<string> }) {
  const [query, setQuery] = useState('')
  const { groups, chosenId } = factionGroups(choice, favourites)
  const shown = searchGroups(groups, query)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // A popover takes its height from its place on the page, a frame after it mounts.
    const frame = requestAnimationFrame(() => centreSelected(list.current))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        const first = shown[0]?.items[0]
        if (query.trim() && first) onChange(first.value)
      }}
    >
      <div className="shrink-0 p-(--gutter) pb-0">
        <p className="rubric">Faction</p>
        <SearchField
          className="mt-2"
          value={query}
          onChange={(next) => {
            setQuery(next)
            list.current?.scrollTo({ top: 0 })
          }}
          placeholder="Find a faction"
          label="Find a faction"
          clearLabel="Empty the faction filter"
          inputClassName="h-11"
        />
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-(--gutter) pt-0">
        {shown.map((group) => (
          <fieldset key={group.label} className="mt-3 min-w-0">
            <legend className="eyebrow">{group.label}</legend>
            <div className="phone-bleed mt-1.5 grid border-t border-edge sm:grid-cols-2 sm:gap-x-4">
              {group.items.map(({ value, label, faction }) => {
                const chosen = value === chosenId
                const name = faction?.displayName ?? label
                return (
                  <div
                    key={value}
                    data-selected={chosen || undefined}
                    className={`flex items-center gap-1 border-b border-edge pr-1 transition-colors max-sm:bleed-px-0 ${chosen ? 'bg-parchment/6' : 'hover:bg-raised'}`}
                  >
                    <button
                      type="button"
                      aria-label={`Select ${name}`}
                      aria-pressed={chosen}
                      onClick={() => onChange(value)}
                      className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-2 text-left text-sm font-medium text-bone"
                    >
                      <ChoiceMark chosen={chosen} />
                      {faction ? <FactionLabel faction={faction} /> : <span className="truncate">{label}</span>}
                    </button>
                    {faction ? (
                      <FactionReferenceLink
                        to="/factions/$catalogueId"
                        params={{ catalogueId: faction.slug }}
                        aria-label={`${name} rules`}
                        title="Faction rules"
                        className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:text-bone"
                      >
                        <BookOpen className="size-4" aria-hidden />
                      </FactionReferenceLink>
                    ) : null}
                    <FavouriteFactionToggle catalogueId={value} name={name} />
                  </div>
                )
              })}
            </div>
          </fieldset>
        ))}
        {shown.length ? null : <p className="mt-2 text-sm text-dim">No factions match this search.</p>}
      </div>
    </form>
  )
}

/** Matches a disposition too, since "reconnaissance" is a reason to pick a detachment. */
function matchesQuery(detachment: Pick<Detachment, 'name' | 'dispositions'>, query: string) {
  return [detachment.name, ...detachment.dispositions.map((disposition) => disposition.name)].some((text) => matchesSearch(text, query))
}

/** Drawn inside a dialog, it nests the reference, so Escape closes the reference first and leaves the dialog open beneath. */
export function DetachmentsField({
  open,
  faction,
  setup,
  onToggle,
  onRemoveUnavailable,
}: {
  open: boolean
  faction: RosterSetupFaction | null
  setup: DetachmentSetup
  onToggle: (detachmentId: string) => void
  onRemoveUnavailable: () => void
}) {
  // Its callers key it by the faction's catalogue, so another faction or rules version starts the search again.
  const [detachmentQuery, setDetachmentQuery] = useState('')
  const [reference, setReference] = useState<{ catalogueId: string; detachmentId: string; slug: string; name: string } | null>(null)
  const { favourites: favouriteDetachments } = useFavouriteDetachments(open)
  const { singleDetachment, selected, unavailableIds, allowance, spent, pointsError } = detachmentChoice(faction, setup)

  useEffect(() => {
    if (!reference) return
    const reset = () => document.getElementById(DETACHMENT_REFERENCE_ID)?.scrollTo({ top: 0 })
    reset()
    requestAnimationFrame(reset)
  }, [reference])

  const takesNone = faction?.withoutDetachments
  const showAllowance = allowance !== null && (selected.length !== 1 || spent <= allowance)
  // Choosing another detachment replaces a single-detachment list's only one, so nothing taken stands in its way.
  const refusals = new Map(
    (faction?.detachments ?? []).flatMap((detachment) => {
      const refusal = setup.detachmentIds.includes(detachment.id)
        ? null
        : detachmentRefusal(detachment, singleDetachment ? [] : selected, setup.limit, setup.waivedRules, faction?.battleSizes)
      return refusal ? [[detachment.id, refusal] as const] : []
    }),
  )
  // A refused detachment keeps its place, greyed, so choosing or dropping one never moves the rest.
  const offeredDetachments = favouriteDetachmentsFirst(faction?.detachments ?? [], faction?.id ?? '', favouriteDetachments)
  // A bought detachment stays whatever is typed: the shelf is the only place to give it back.
  const availableDetachments = offeredDetachments.filter(
    (detachment) => setup.detachmentIds.includes(detachment.id) || matchesQuery(detachment, detachmentQuery),
  )
  return (
    <fieldset>
      <div className="flex items-end justify-between gap-3">
        <legend className="rubric">Detachments</legend>
        {takesNone ? null : (
          <span className={`readout text-xs ${pointsError ? 'text-destructive' : 'text-dim'}`}>
            {spent}
            {showAllowance ? `/${allowance}` : ''} DP used
          </span>
        )}
      </div>
      {takesNone ? <p className="mt-2 text-sm text-dim">{faction.displayName} armies take no detachment.</p> : null}
      {unavailableIds.length ? (
        <Problem className="mt-2 rounded-lg border border-destructive/60 bg-destructive/10 p-3">
          {takesNone
            ? `This roster has ${unavailableIds.length === 1 ? 'a detachment' : 'detachments'}, which this army cannot take.`
            : `This roster has ${unavailableIds.length === 1 ? 'a detachment' : 'detachments'} that this faction no longer offers.`}
          <Button
            variant="ghost"
            size="xs"
            className="ml-2 h-auto p-0 text-destructive underline hover:text-destructive"
            onClick={onRemoveUnavailable}
          >
            Remove unavailable
          </Button>
        </Problem>
      ) : null}
      {offeredDetachments.length ? (
        <SearchField
          className="mt-2"
          value={detachmentQuery}
          onChange={setDetachmentQuery}
          placeholder="Find a detachment"
          label="Find a detachment"
          clearLabel="Empty the detachment filter"
          inputClassName="h-11"
        />
      ) : null}
      <div className="phone-bleed mt-2 grid border-t border-edge sm:grid-cols-2 sm:gap-x-4">
        {availableDetachments.map((detachment) => {
          const chosen = setup.detachmentIds.includes(detachment.id)
          const refusal = refusals.get(detachment.id)
          return (
            <div
              key={detachment.id}
              className={`flex items-center gap-1 border-b border-edge pr-1 transition-colors max-sm:bleed-px-0 ${chosen ? 'bg-parchment/6' : refusal ? '' : 'hover:bg-raised'}`}
            >
              {refusal ? (
                <UnavailableDetachment detachment={detachment} refusal={refusal} />
              ) : (
                <button
                  type="button"
                  aria-label={`Select ${detachment.name}`}
                  aria-pressed={chosen}
                  onClick={() => onToggle(detachment.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-2 text-left"
                >
                  <ChoiceMark chosen={chosen} />
                  <DetachmentSummary detachment={detachment} />
                  <span className={`readout shrink-0 text-xs ${chosen ? 'text-parchment' : 'text-dim'}`}>
                    {detachment.points ?? '—'} DP
                  </span>
                </button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`View ${detachment.name} detachment reference`}
                title="Detachment reference"
                className="shrink-0 text-faint hover:text-bone"
                onClick={() => {
                  if (!faction) return
                  setReference({
                    catalogueId: faction.id,
                    detachmentId: detachment.id,
                    slug: detachment.slug,
                    name: detachment.name,
                  })
                }}
              >
                <BookOpen />
              </Button>
              {faction ? <FavouriteDetachmentToggle catalogueId={faction.id} detachmentId={detachment.id} name={detachment.name} /> : null}
            </div>
          )
        })}
      </div>
      {setup.catalogueId ? null : <p className="mt-2 text-sm text-dim">Choose a faction to see its detachments.</p>}
      {offeredDetachments.length && !availableDetachments.length ? (
        <p className="mt-2 text-sm text-dim">No detachments match this search.</p>
      ) : null}
      {pointsError ? <Problem className="mt-2 text-xs">{pointsError}</Problem> : null}
      <Dialog sheet="tall" open={Boolean(reference)} onOpenChange={(next) => !next && setReference(null)}>
        <DialogContent id={DETACHMENT_REFERENCE_ID} initialFocus={false} size="lg">
          <DialogHeader className="sr-only">
            <DialogTitle>{reference?.name ?? 'Detachment reference'}</DialogTitle>
            <DialogDescription>Detachment rules, enhancements, and stratagems.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {reference ? (
              <DetachmentReference
                catalogueId={reference.catalogueId}
                detachmentId={reference.detachmentId}
                slug={reference.slug}
                faction={faction?.id === reference.catalogueId ? faction : undefined}
              />
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </fieldset>
  )
}

function DetachmentSummary({ detachment, refused = false }: { detachment: Detachment; refused?: boolean }) {
  return (
    <span className={`min-w-0 flex-1 ${refused ? 'opacity-60' : ''}`}>
      <span className="block text-sm leading-tight font-medium text-bone">{detachment.name}</span>
      <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
        {detachment.dispositions.map((entry) => (
          <span key={entry.id} className={dispositionTag(entry.id)}>
            {entry.name}
          </span>
        ))}
      </span>
    </span>
  )
}

/** It stays focusable, and its DP turns amber when the points are what refuse it. */
function UnavailableDetachment({ detachment, refusal }: { detachment: Detachment; refusal: DetachmentRefusal }) {
  const [open, setOpen] = useState(false)
  const reasonId = useId()
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        closeOnClick={false}
        render={
          <button
            type="button"
            aria-disabled="true"
            aria-label={`Select ${detachment.name}, unavailable`}
            aria-describedby={reasonId}
            onClick={() => setOpen(true)}
            className="flex min-w-0 flex-1 cursor-not-allowed items-center gap-3 py-2.5 pl-2 text-left"
          />
        }
      >
        <span className="opacity-60">
          <ChoiceMark chosen={false} />
        </span>
        <DetachmentSummary detachment={detachment} refused />
        <span className={`readout shrink-0 text-xs ${refusal.kind === 'points' ? 'text-discarded' : 'text-faint'}`}>
          {detachment.points ?? '—'} DP
        </span>
        <span id={reasonId} className="sr-only">
          {refusal.reason}
        </span>
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom" className="max-w-60 text-xs">
        {refusal.reason}
      </TooltipContent>
    </Tooltip>
  )
}
