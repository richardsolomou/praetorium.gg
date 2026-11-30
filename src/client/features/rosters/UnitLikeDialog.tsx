import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { newHosts, newJoiners } from '../../../core/attachmentOptions'
import type { DiscoverCountsFilter } from '../../../core/discoverCounts'
import { ALONE, isLoadout, parseUnitLike, unitLikeText, type UnitLike } from '../../../core/fieldedUnits'
import { routeSlug } from '../../../core/slug'
import { countLabel } from '../../../core/text'
import { modelCountChoices } from '../../../core/unitSize'
import { wargearKey } from '../../../core/wargearNames'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog'
import { pressedClass } from '../../components/pressedClass'
import { SearchableSelect, type SearchableGroup } from '../../components/SearchableSelect'
import { Stepper } from '../../components/Stepper'
import { discoverCountsQuery, priceQuery } from '../../queries'
import { Loadout } from './builder/Loadout'
import { AttachMenu, type AttachChoice } from './builder/UnitCard'
import { pickEditor, usePicks } from './builder/usePicks'
import { unitOf, type OfferedUnit } from './loadoutDimensions'

/** A lone unit has no list to set a battle size, so it is priced as Strike Force, as the simulator prices one. */
const LIMIT = 2_000

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The Unit filter's choices. */
  units: SearchableGroup[]
  offered: readonly OfferedUnit[]
  /** The Detachments chosen for a faction, which offer its Enhancements. */
  detachmentsOf: (catalogueId: string) => string[]
  /** Discover's other filters, so the dialog can say how many lists the unit would find; absent on tabs without counts. */
  counting?: DiscoverCountsFilter
  /** The Unit filter value being refined: a datasheet, or a loadout of one to edit. */
  initial?: string
  /** The value to put in its place: the datasheet's ID when nothing beyond it is asked for. */
  onFind: (value: string) => void
}

/**
 * Builds a unit with the roster editor's own controls, then finds lists fielding one like it: one unit of the datasheet
 * holding everything changed from the unit as it is first added, each part of which the player can let go.
 */
export function UnitLikeDialog({ open, onOpenChange, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Unit loadout</DialogTitle>
          <DialogDescription>Build the unit you have in mind, then find lists that field one like it.</DialogDescription>
        </DialogHeader>
        {open ? <UnitLikeBuilder {...props} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

type Part = { id: string; label: string; like: Partial<UnitLike>; asked: boolean; ask: (asked: boolean) => void }

function UnitLikeBuilder({
  units,
  offered,
  detachmentsOf,
  counting,
  initial,
  onFind,
  onDone,
}: Omit<Props, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const [entryId, setEntryId] = useState(initial ? unitOf(initial) : '')
  // A loadout being edited is replayed through the edits a player makes, once the unit it starts from is priced.
  const [restoring, setRestoring] = useState(() => (initial && isLoadout(initial) ? parseUnitLike(initial) : null))
  const [alone, setAlone] = useState(false)
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set())
  // Whether the unit's size is asked for: by default only once it differs from the size the unit is added at.
  const [sizeAsked, setSizeAsked] = useState<boolean | null>(null)
  const chosen = offered.find((unit) => unit.id === entryId)
  const catalogueId = chosen?.catalogueId ?? ''
  const detachmentIds = useMemo(() => (catalogueId ? detachmentsOf(catalogueId) : []), [catalogueId, detachmentsOf])
  const picks = usePicks([])
  const { resetPicks } = picks
  // The empty list's limits say how many of each unit it may take and what a unit VS Data fields starts as.
  const empty = useQuery({ ...priceQuery(catalogueId, detachmentIds, null, LIMIT, [], [], null, [], true), enabled: Boolean(catalogueId) })
  const limits = useMemo(() => new Map(empty.data?.unitLimits?.map((unit) => [unit.id, unit.limit])), [empty.data])
  const firstPicks = useMemo(
    () => new Map(empty.data?.unitLimits?.flatMap((unit) => (unit.vs ? [[unit.id, unit.vs] as const] : []))),
    [empty.data],
  )
  const first = useMemo(
    () => (entryId && empty.data ? { entryId, catalogueId, ...(firstPicks.has(entryId) ? { vs: firstPicks.get(entryId)! } : {}) } : null),
    [catalogueId, empty.data, entryId, firstPicks],
  )
  useEffect(() => {
    resetPicks(first ? [first] : [])
    setDropped(new Set())
    setSizeAsked(null)
    setAlone(false)
  }, [first, resetPicks])
  const choose = (value: string) => {
    setRestoring(null)
    setEntryId(value)
  }
  const price = useQuery({
    ...priceQuery(catalogueId, detachmentIds, null, LIMIT, picks.positioned),
    enabled: picks.picks.length > 0,
    placeholderData: keepPreviousData,
  })
  const added = useQuery({ ...priceQuery(catalogueId, detachmentIds, null, LIMIT, first ? [first] : []), enabled: Boolean(first) })
  const priced = price.data?.units ?? []
  const unit = picks.picks.length && priced[0]?.entryId === entryId ? priced[0] : undefined
  const start = added.data?.units[0]
  const edit = useMemo(
    () => pickEditor(picks.setPicks, { catalogueId, units: priced, limits, firstPicks }, picks.allocateKey),
    [catalogueId, firstPicks, limits, picks.allocateKey, picks.setPicks, priced],
  )

  const partnerPick = picks.positioned[1]
  const partner = partnerPick && offered.find((other) => other.id === partnerPick.entryId)
  const candidates = offered.filter((other) => other.catalogueId === catalogueId && other.id !== entryId)
  const asChoice = (other: OfferedUnit): AttachChoice => ({
    kind: 'new',
    entryId: other.id,
    name: other.name,
    points: other.points,
    over: null,
    reason: null,
  })
  const hosts = unit && !partner ? newHosts(candidates, picks.picks, priced, 0).map(asChoice) : []
  const joiners = unit && !partner ? newJoiners(candidates, picks.picks, priced, 0).map(asChoice) : []
  const own = picks.picks[0]?.key

  const settled = Boolean(unit) && !price.isFetching
  useEffect(() => {
    if (!restoring || !unit || !settled || own === undefined) return
    // Size first, since it sets how much wargear the unit has room for.
    if (restoring.models !== undefined) {
      const models = restoring.models
      setSizeAsked(true)
      if (unit.size.models !== models) edit.resize(0, () => models)
      setRestoring({ ...restoring, models: undefined })
      return
    }
    const options = unit.choices.flatMap((choice) => choice.options.map((option) => ({ choice, option })))
    for (const [key, count] of Object.entries(restoring.wargear)) {
      const found = options.find(
        ({ choice, option }) => !choice.kind && (option.pieces ?? [option.name]).some((piece) => wargearKey(piece) === key),
      )
      if (!found) continue
      const { choice, option } = found
      if (choice.room > 1) edit.spread(0, choice.key, (counts) => ({ ...counts, [option.id]: Math.min(count, choice.room) }))
      else edit.choose(0, choice.key, option.id)
    }
    for (const slug of restoring.enhancements) {
      const found = options.find(({ choice, option }) => choice.kind && routeSlug(option.name) === slug)
      if (found) edit.choose(0, found.choice.key, found.option.id)
    }
    if (restoring.with === ALONE) setAlone(true)
    else if (restoring.with) {
      const partner = restoring.with
      if (hosts.some((choice) => choice.kind === 'new' && choice.entryId === partner)) edit.add(partner, { joinedBy: own })
      else if (joiners.some((choice) => choice.kind === 'new' && choice.entryId === partner)) edit.add(partner, { joins: own })
    }
    setRestoring(null)
  })

  const droppable = (id: string) => ({
    asked: !dropped.has(id),
    ask: (asked: boolean) => setDropped(new Set(asked ? [...dropped].filter((held) => held !== id) : [...dropped, id])),
  })
  const parts: Part[] = []
  if (unit && start) {
    if (modelCountChoices(unit.size).length)
      parts.push({
        id: 'models',
        label: countLabel(unit.size.models, 'model'),
        like: { models: unit.size.models },
        asked: sizeAsked ?? unit.size.models !== start.size.models,
        ask: setSizeAsked,
      })
    // Wargear the unit starts without is what was chosen; more of what it starts with only follows its size.
    const carried = new Set(start.wargear.map((piece) => wargearKey(piece.name)))
    const chosenWargear = new Map<string, { name: string; count: number }>()
    for (const piece of unit.wargear) {
      const key = wargearKey(piece.name)
      if (!carried.has(key)) chosenWargear.set(key, { name: piece.name, count: (chosenWargear.get(key)?.count ?? 0) + piece.count })
    }
    for (const [key, { name, count }] of chosenWargear)
      parts.push({ id: `w:${key}`, label: `${name} ×${count}`, like: { wargear: { [key]: count } }, ...droppable(`w:${key}`) })
    for (const name of [...unit.enhancements, ...unit.upgrades])
      parts.push({ id: `e:${name}`, label: name, like: { enhancements: [routeSlug(name)] }, ...droppable(`e:${name}`) })
    if (partner) parts.push({ id: 'with', label: `With ${partner.name}`, like: { with: partner.id }, ...droppable('with') })
    else if (alone) parts.push({ id: 'with', label: 'On its own', like: { with: ALONE }, ...droppable('with') })
  }
  const kept = parts.filter((part) => part.asked)
  const like = kept.reduce<UnitLike>(
    (whole, { like: part }) => ({
      ...whole,
      ...part,
      wargear: { ...whole.wargear, ...part.wargear },
      enhancements: [...whole.enhancements, ...(part.enhancements ?? [])],
    }),
    { entryId, wargear: {}, enhancements: [] },
  )
  const text = unitLikeText(like)
  const ready = Boolean(unit && start && !price.isPlaceholderData && !restoring)
  const value = kept.length ? text : entryId
  const counted = useQuery({
    ...discoverCountsQuery({ ...counting, unit: { in: [value], out: [] } }),
    enabled: Boolean(counting) && ready,
  })
  const found = counting && ready && !counted.isPlaceholderData ? counted.data?.unit?.[value] : undefined

  const steps = unit ? modelCountChoices(unit.size) : []
  const models = unit?.size.models ?? 0
  const fewer = steps.findLast((size) => size < models)
  const more = steps.find((size) => size > models)

  return (
    <>
      <DialogBody>
        <SearchableSelect
          ariaLabel="Unit"
          groups={units}
          value={entryId}
          onValueChange={choose}
          placeholder={units.length ? 'Choose a unit…' : 'Choose a faction first'}
          searchPlaceholder="Find unit…"
          disabled={!units.length}
        />
        {entryId ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {steps.length ? (
                <Stepper
                  label="models"
                  countLabel="Models"
                  count={unit ? models : null}
                  loading={!unit}
                  onRemove={fewer === undefined ? undefined : () => edit.resize(0, () => fewer)}
                  onAdd={more === undefined ? undefined : () => edit.resize(0, () => more)}
                  choices={steps}
                  onChoose={(count) => edit.resize(0, () => count)}
                />
              ) : null}
              {partner ? (
                <span className="chip inline-flex items-center gap-1">
                  With {partner.name}
                  <button
                    type="button"
                    aria-label={`Detach ${partner.name}`}
                    onClick={() => edit.drop(1)}
                    className="text-faint hover:text-bone"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </span>
              ) : hosts.length || joiners.length ? (
                <>
                  {hosts.length ? (
                    <AttachMenu
                      label="Attach to unit"
                      unit={chosen?.name ?? ''}
                      choices={hosts}
                      onChoose={(choice) => own !== undefined && choice.kind === 'new' && edit.add(choice.entryId, { joinedBy: own })}
                    />
                  ) : null}
                  {joiners.length ? (
                    <AttachMenu
                      label="Attach unit"
                      unit={chosen?.name ?? ''}
                      choices={joiners}
                      onChoose={(choice) => own !== undefined && choice.kind === 'new' && edit.add(choice.entryId, { joins: own })}
                    />
                  ) : null}
                  <ToggleGroup
                    value={[alone ? 'alone' : 'any']}
                    onValueChange={(value) => value[0] && setAlone(value[0] === 'alone')}
                    variant="outline"
                    size="sm"
                    spacing={1}
                    aria-label="Attached"
                  >
                    <ToggleGroupItem value="any" className={pressedClass}>
                      Attached or not
                    </ToggleGroupItem>
                    <ToggleGroupItem value="alone" className={pressedClass}>
                      On its own
                    </ToggleGroupItem>
                  </ToggleGroup>
                </>
              ) : null}
            </div>
            {detachmentIds.length || !unit?.keywords.some((keyword) => keyword.toLowerCase() === 'character') ? null : (
              <p className="text-xs text-dim">Choose a Detachment in the filters to pick an Enhancement for it.</p>
            )}
            <Loadout
              catalogueId={catalogueId}
              unit={unit ?? null}
              loading={!unit}
              detachmentIds={detachmentIds}
              picks={picks.positioned}
              pickIndex={0}
              embedded
              controlsOnly
              controlsDisabled={!ready}
              onChoose={(key, id) => edit.choose(0, key, id)}
              onSpread={(key, update) => edit.spread(0, key, update)}
            />
          </>
        ) : null}
      </DialogBody>
      <DialogFooter className="flex-col items-stretch gap-2 border-t border-edge p-4 sm:flex-col">
        {entryId ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-dim">Searching for</span>
            <span className="chip">{chosen?.name}</span>
            {parts.map((part) =>
              part.asked ? (
                <span key={part.id} className="chip inline-flex items-center gap-1">
                  {part.label}
                  <button
                    type="button"
                    aria-label={`Don't ask for ${part.label}`}
                    onClick={() => part.ask(false)}
                    className="text-faint hover:text-bone"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </span>
              ) : (
                <button
                  key={part.id}
                  type="button"
                  onClick={() => part.ask(true)}
                  className="chip inline-flex items-center gap-1 border-dashed text-dim hover:text-bone"
                >
                  <Plus className="size-3.5" aria-hidden />
                  {part.label}
                </button>
              ),
            )}
            {kept.length ? null : <span className="text-dim">any loadout</span>}
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          <Button
            disabled={!ready}
            onClick={() => {
              onFind(value)
              onDone()
            }}
          >
            {found === undefined ? 'Find lists' : found ? `Find ${countLabel(found, 'list')}` : 'No lists yet'}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}
