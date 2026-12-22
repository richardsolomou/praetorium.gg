import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { Plus, Settings, X } from 'lucide-react'
import { type ComponentProps, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { newHosts, newJoiners } from '../../../core/attachmentOptions'
import type { DiscoverCountsFilter } from '../../../core/discoverCounts'
import { ALONE, isLoadout, parseUnitLike, unitLikeText, type Fielded, type UnitLike } from '../../../core/fieldedUnits'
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
import { ControlTooltip } from '../../components/ControlTooltip'
import { FactionMark } from '../../components/FactionMark'
import { SearchableSelect } from '../../components/SearchableSelect'
import { UnitPicker } from '../../components/UnitPicker'
import { factionFor } from '../../factions'
import { showsOptionalDatasheet, useHiddenDatasheetSources } from '../../datasheetSources'
import { PICKER_POPUP } from '../simulator/CombatControls'
import { Stepper } from '../../components/Stepper'
import { wholeTally } from './discoveryFilters'
import { discoverCountsQuery, factionIndexQuery, priceQuery, type QueryData } from '../../queries'
import { Loadout } from './builder/Loadout'
import { pricedFrom } from './builder/pricePlaceholder'
import { UnitSizeStepper } from './builder/UnitSizeStepper'
import { pickEditor, usePicks } from './builder/usePicks'
import { useStartingPicks, useStartOver } from './unitLikeStart'
import { unitOf, type OfferedUnit } from './loadoutDimensions'

/** A lone unit has no list to set a battle size, so it is priced as Strike Force, as the simulator prices one. */
const LIMIT = 2_000

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Each chosen army's datasheets, any of which the loadout can be of. */
  books: ComponentProps<typeof UnitPicker>['index']
  offered: readonly OfferedUnit[]
  /** The Detachments chosen for a faction, which offer its Enhancements. */
  detachmentsOf: (catalogueId: string) => string[]
  /** Discover's other filters, so the dialog can say how many lists the unit would find; absent on tabs without counts. */
  counting?: DiscoverCountsFilter
  /** The Unit filter value being refined: a datasheet, or a loadout of one to edit. */
  initial: string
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
        <DialogHeader className="py-3">
          <DialogTitle>Loadout</DialogTitle>
          <DialogDescription>Lists match when they field a unit with what you change here.</DialogDescription>
        </DialogHeader>
        {open ? <UnitLikeBuilder {...props} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

/** One thing the dialog can ask a list for, which the player can drop or add back. */
type Part = {
  id: string
  label: string
  asked: boolean
  ask: (asked: boolean) => void
  /** What it asks of the unit, of the unit joined to it, or of the whole unit. */
  own?: Partial<Fielded>
  partner?: Partial<Fielded>
  like?: Pick<UnitLike, 'with' | 'copies'>
}

type PricedUnit = NonNullable<QueryData<typeof priceQuery>>['units'][number]

const merged = <T extends Fielded>(whole: T, part: Partial<Fielded> = {}): T => ({
  ...whole,
  ...part,
  wargear: { ...whole.wargear, ...part.wargear },
  enhancements: [...whole.enhancements, ...(part.enhancements ?? [])],
})

// An option naming no pieces is its own piece.
const piecesOf = (option: { name: string; pieces?: readonly string[] }) => option.pieces ?? [option.name]

function UnitLikeBuilder({
  books,
  offered,
  detachmentsOf,
  counting,
  initial,
  onFind,
  onDone,
}: Omit<Props, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  // The unit the loadout starts from, until the player picks another; its first member is whichever datasheet stays.
  const [base, setBase] = useState(() => unitOf(initial))
  // A loadout being edited is replayed through the edits a player makes, once each unit it starts from is priced.
  const [restoring, setRestoring] = useState<(UnitLike & { applied?: boolean }) | null>(() =>
    isLoadout(initial) ? parseUnitLike(initial) : null,
  )
  const [alone, setAlone] = useState(false)
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set())
  // A size is asked for once it differs from the size the unit is added at, or when the player adds it.
  const [sizeAsked, setSizeAsked] = useState<Record<number, boolean>>({})
  // How many units like this a list fields, asked for once it is not one, or when the player adds it.
  const [copies, setCopies] = useState(1)
  const [copiesAsked, setCopiesAsked] = useState<boolean | null>(null)
  /** Whose loadout the panel shows: the unit, or the unit joined to it. */
  const [shown, setShown] = useState(0)
  const picks = usePicks([])
  const entryId = picks.positioned[0]?.entryId ?? base
  const chosen = offered.find((unit) => unit.id === entryId)
  const catalogueId = chosen?.catalogueId ?? ''
  const detachmentIds = catalogueId ? detachmentsOf(catalogueId) : []
  const { resetPicks } = picks
  // The empty list's limits say how many of each unit it may take and what a unit VS Data fields starts as.
  const empty = useQuery({ ...priceQuery(catalogueId, detachmentIds, null, LIMIT, [], [], null, [], true), enabled: Boolean(catalogueId) })
  const limits = useMemo(() => new Map(empty.data?.unitLimits?.map((unit) => [unit.id, unit.limit])), [empty.data])
  const firstPicks = useMemo(
    () => new Map(empty.data?.unitLimits?.flatMap((unit) => (unit.vs ? [[unit.id, unit.vs] as const] : []))),
    [empty.data],
  )
  const firstOf = (id: string) => ({ entryId: id, catalogueId, ...(firstPicks.has(id) ? { vs: firstPicks.get(id)! } : {}) })
  const startingPicks = useStartingPicks(firstOf)
  const restart = () => {
    setDropped(new Set())
    setSizeAsked({})
    setAlone(false)
    setShown(0)
  }
  const startable = Boolean(empty.data)
  // Once per unit and catalogue, and as their pricing first arrives; a refetch that rebuilds the first picks keeps the
  // player's edits, and only units added after it take the refreshed defaults (`firstOf`).
  useStartOver(
    () => {
      resetPicks(startable ? [{ entryId: base, catalogueId, ...(firstPicks.has(base) ? { vs: firstPicks.get(base)! } : {}) }] : [])
      startingPicks.startOver(startable ? [base] : [])
      restart()
    },
    base,
    catalogueId,
    startable,
  )
  const price = useQuery({
    ...priceQuery(catalogueId, detachmentIds, null, LIMIT, picks.positioned),
    enabled: picks.picks.length > 0,
    placeholderData: keepPreviousData,
  })
  const priced = price.data?.units ?? []
  const edit = pickEditor(
    picks.setPicks,
    // Kept as the last price with no record of what it was priced from, so every pick counts as changed since: these picks
    // start from this device's own first picks, so none holds a `vs` its VS Data can't read.
    { catalogueId, units: priced, limits, firstPicks, repricing: pricedFrom(price.data, price.isPlaceholderData) },
    picks.allocateKey,
  )

  // Each member as it is now and as it was added, which says what the player changed.
  const partnerPick = picks.positioned[1]
  const partner = partnerPick && offered.find((other) => other.id === partnerPick.entryId)
  const memberIds = [entryId, ...(partner ? [partner.id] : [])]
  const starts = useQueries({
    queries: memberIds.map((id) => ({
      ...priceQuery(catalogueId, detachmentIds, null, LIMIT, [startingPicks.startOf(id)]),
      enabled: Boolean(empty.data),
    })),
  })
  const members = memberIds.map((id, index) => ({
    index,
    name: offered.find((other) => other.id === id)?.name ?? id,
    unit: priced[index]?.entryId === id ? priced[index] : undefined,
    start: starts[index]?.data?.units[0],
  }))
  const unit = members[0]!.unit
  const partnerUnit = members[1]?.unit

  const hidden = useHiddenDatasheetSources()
  const candidates = offered.filter((other) => other.catalogueId === catalogueId && other.id !== entryId)
  // What the first member could be joined to, or joined by, were it on its own, which the second member is chosen from.
  const alonePicks = picks.picks.slice(0, 1).map(({ key }) => ({ key }))
  const hosts = unit ? newHosts(candidates, alonePicks, priced.slice(0, 1), 0) : []
  const joiners = unit ? newJoiners(candidates, alonePicks, priced.slice(0, 1), 0) : []
  const own = picks.picks[0]?.key
  const attach = (id: string) => {
    if (own === undefined) return
    const link = hosts.some((other) => other.id === id)
      ? { joinedBy: own }
      : joiners.some((other) => other.id === id)
        ? { joins: own }
        : null
    if (!link) return
    startingPicks.add(id)
    edit.add(id, link)
  }
  /** Starts the loadout over from another datasheet. */
  const chooseUnit = (id: string) => {
    setRestoring(null)
    setBase(id)
    resetPicks([firstOf(id)])
    startingPicks.startOver([id])
    restart()
  }
  /** Takes a member out; without its first member the loadout is its other one's. */
  const remove = (index: number) => {
    edit.drop(index)
    restart()
  }
  const replacePartner = (id: string) => {
    edit.drop(1)
    attach(id)
    // The first member keeps whether its size is asked for; the new one starts over.
    setSizeAsked(sizeAsked[0] === undefined ? {} : { 0: sizeAsked[0] })
  }
  const factions = useQuery(factionIndexQuery())
  const factionIcon = (id: string) => {
    const faction = factionFor(factions.data, id)
    return faction ? <FactionMark faction={faction} size="sm" /> : undefined
  }
  // The members the first one can take, grouped as the simulator groups them.
  const memberGroups = [
    { label: 'Squads', units: hosts },
    { label: 'Leaders', units: joiners.filter((other) => other.attachment?.kind === 'leader') },
    { label: 'Support', units: joiners.filter((other) => other.attachment?.kind === 'support') },
  ].map(({ label, units }) => ({
    label,
    items: units
      .filter((other) => showsOptionalDatasheet(other, hidden))
      .map((other) => ({ value: other.id, label: other.name, icon: factionIcon(other.catalogueId) })),
  }))
  const memberOptions = memberGroups.reduce((total, group) => total + group.items.length, 0)

  /** Replays what a loadout asks of one member through the edits its own controls make. */
  const replay = (index: number, member: PricedUnit, fielded: Fielded) => {
    const options = member.choices.flatMap((choice) => choice.options.map((option) => ({ choice, option })))
    for (const [key, count] of Object.entries(fielded.wargear)) {
      const found = options.find(({ choice, option }) => !choice.kind && piecesOf(option).some((piece) => wargearKey(piece) === key))
      if (!found) continue
      const { choice, option } = found
      if (choice.room > 1) edit.spread(index, choice.key, (counts) => ({ ...counts, [option.id]: Math.min(count, choice.room) }))
      else edit.choose(index, choice.key, option.id)
    }
    for (const slug of fielded.enhancements) {
      const found = options.find(({ choice, option }) => choice.kind && routeSlug(option.name) === slug)
      if (found) edit.choose(index, found.choice.key, found.option.id)
    }
  }
  const settled = !price.isFetching
  // Each step waits for the price of the last; listing every value it reads would re-run it just the same.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!restoring || !unit || !settled || own === undefined) return
    // Size first, since it sets how much wargear a unit has room for.
    if (restoring.models !== undefined) {
      const models = restoring.models
      // Each step of the restore runs once the price of the last has settled, an async query this effect waits on.
      // eslint-disable-next-line react/set-state-in-effect
      setSizeAsked((asked) => ({ ...asked, 0: true }))
      if (unit.size.models !== models) edit.resize(0, () => models)
      setRestoring({ ...restoring, models: undefined })
      return
    }
    if (!restoring.applied) {
      replay(0, unit, restoring)
      if (restoring.copies !== undefined) {
        setCopies(restoring.copies)
        setCopiesAsked(true)
      }
      if (restoring.with === ALONE) setAlone(true)
      else if (restoring.with) attach(restoring.with)
      setRestoring(restoring.partner && restoring.with !== ALONE ? { ...restoring, applied: true } : null)
      return
    }
    if (!partnerPick) return setRestoring(null)
    if (!partnerUnit || !restoring.partner) return
    if (restoring.partner.models !== undefined) {
      const models = restoring.partner.models
      setSizeAsked((asked) => ({ ...asked, 1: true }))
      if (partnerUnit.size.models !== models) edit.resize(1, () => models)
      setRestoring({ ...restoring, partner: { ...restoring.partner, models: undefined } })
      return
    }
    replay(1, partnerUnit, restoring.partner)
    setRestoring(null)
  })

  const copyLimit = chosen?.limit ?? 3
  const droppable = (id: string) => ({
    asked: !dropped.has(id),
    ask: (asked: boolean) => setDropped(new Set(asked ? [...dropped].filter((held) => held !== id) : [...dropped, id])),
  })
  /** What a member was changed to: a size, wargear it starts without (more of what it starts with only follows its size), Enhancements. */
  const memberParts = (index: number, member: PricedUnit, start: PricedUnit, scope: 'own' | 'partner'): Part[] => {
    const of = (fielded: Partial<Fielded>) => ({ [scope]: fielded })
    const prefix = scope === 'own' ? '' : `${member.name}: `
    const parts: Part[] = []
    if (modelCountChoices(member.size).length)
      parts.push({
        id: `${index}:models`,
        label: prefix + countLabel(member.size.models, 'model'),
        ...of({ models: member.size.models }),
        asked: sizeAsked[index] ?? member.size.models !== start.size.models,
        ask: (asked) => setSizeAsked({ ...sizeAsked, [index]: asked }),
      })
    const carried = new Set(start.wargear.map((piece) => wargearKey(piece.name)))
    const chosenWargear = new Map<string, { name: string; count: number }>()
    for (const piece of member.wargear) {
      const key = wargearKey(piece.name)
      if (!carried.has(key)) chosenWargear.set(key, { name: piece.name, count: (chosenWargear.get(key)?.count ?? 0) + piece.count })
    }
    for (const [key, { name, count }] of chosenWargear)
      parts.push({
        id: `${index}:w:${key}`,
        label: `${prefix}${name} ×${count}`,
        ...of({ wargear: { [key]: count } }),
        ...droppable(`${index}:w:${key}`),
      })
    for (const name of [...member.enhancements, ...member.upgrades])
      parts.push({
        id: `${index}:e:${name}`,
        label: prefix + name,
        ...of({ enhancements: [routeSlug(name)] }),
        ...droppable(`${index}:e:${name}`),
      })
    return parts
  }
  const parts: Part[] = []
  const starting = members[0]!.start
  if (unit && starting) {
    parts.push(...memberParts(0, unit, starting, 'own'))
    if (partner) parts.push({ id: 'with', label: `With ${partner.name}`, like: { with: partner.id }, ...droppable('with') })
    else if (alone) parts.push({ id: 'with', label: 'On its own', like: { with: ALONE }, ...droppable('with') })
    const partnerStart = members[1]?.start
    if (partnerUnit && partnerStart && !dropped.has('with')) parts.push(...memberParts(1, partnerUnit, partnerStart, 'partner'))
    if (copyLimit > 1)
      parts.push({
        id: 'copies',
        label: countLabel(copies, 'unit'),
        like: { copies },
        asked: copiesAsked ?? copies !== 1,
        ask: setCopiesAsked,
      })
  }
  const kept = parts.filter((part) => part.asked)
  const asked = kept.reduce<UnitLike>((whole, part) => ({ ...merged(whole, part.own), ...part.like }), {
    entryId,
    wargear: {},
    enhancements: [],
  })
  const partnerAsked = kept.filter((part) => part.partner)
  const like: UnitLike = partnerAsked.length
    ? { ...asked, partner: partnerAsked.reduce<Fielded>((whole, part) => merged(whole, part.partner), { wargear: {}, enhancements: [] }) }
    : asked
  const text = unitLikeText(like)
  const ready = Boolean(unit && starting && !price.isPlaceholderData && !restoring)
  const value = kept.length ? text : entryId
  const counted = useQuery({
    ...discoverCountsQuery({ ...counting, unit: { in: [value], out: [] } }),
    enabled: Boolean(counting) && ready,
  })
  // A partial tally gives no count, as Discover's choices read it (`wholeTally`), never an undercount.
  const found = counting && ready && !counted.isPlaceholderData ? wholeTally(counted.data)?.unit?.[value] : undefined
  const showing = members[shown] ?? members[0]!

  return (
    <>
      <DialogBody className="gap-3 py-3">
        {/* The simulator's unit: a heading whose plus adds a member, then a row per datasheet that plays as the unit. */}
        <div className="flex min-h-8 items-center gap-2">
          <h2 className="rubric">Unit</h2>
          <ControlTooltip
            label={
              partner
                ? 'A loadout holds one unit member; remove it to choose another'
                : memberOptions
                  ? 'Add a leader, bodyguard squad or support unit'
                  : `Nothing can lead, join or support ${chosen?.name ?? 'this unit'}`
            }
          >
            <SearchableSelect
              ariaLabel="Add attached unit"
              placeholder="Add member"
              searchPlaceholder="Search unit members…"
              value=""
              disabled={Boolean(partner) || !memberOptions}
              trigger={<Plus className="size-4" aria-hidden />}
              className="size-7 shrink-0 justify-center p-0 text-primary"
              onValueChange={attach}
              groups={memberGroups}
            />
          </ControlTooltip>
        </div>
        <div className="space-y-1" aria-label="Unit members">
          {members.map((member) => (
            <div
              key={member.index}
              // The stepper's cap hangs below it, so a member listed under it needs that room kept, as in the simulator.
              className={`flex min-w-0 flex-wrap items-center gap-2 text-sm ${
                member.index < members.length - 1 && member.unit && member.unit.size.max > member.unit.size.min ? 'pb-3' : ''
              }`}
            >
              <div className="min-w-40 flex-1 [&_[data-slot=combobox-trigger]>span]:truncate">
                {member.index ? (
                  // As the simulator lists a unit's members, from the leaders and support the first one takes.
                  <SearchableSelect
                    ariaLabel={`${member.name} unit`}
                    popupClassName={PICKER_POPUP}
                    placeholder={member.name}
                    searchPlaceholder="Search unit members…"
                    value={partner?.id ?? ''}
                    onValueChange={replacePartner}
                    groups={memberGroups}
                  />
                ) : (
                  <UnitPicker
                    ariaLabel="Unit"
                    popupClassName={PICKER_POPUP}
                    placeholder={member.name}
                    searchPlaceholder="Search units…"
                    index={books}
                    selected={{ catalogueId, entryId }}
                    onUnitChange={(_, id) => chooseUnit(id)}
                  />
                )}
              </div>
              {member.unit && member.unit.size.max > member.unit.size.min ? (
                <UnitSizeStepper name={member.name} size={member.unit.size} onResize={(step) => edit.resize(member.index, step)} />
              ) : null}
              <ControlTooltip
                label={
                  member.unit?.choices.length ? `Choose ${member.name}’s weapons and wargear` : `${member.name} has no wargear to choose`
                }
              >
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={!member.unit?.choices.length}
                  aria-label={`${member.name} loadout`}
                  aria-pressed={showing.index === member.index}
                  className={pressedClass}
                  onClick={() => setShown(member.index)}
                >
                  <Settings className="size-4" aria-hidden />
                </Button>
              </ControlTooltip>
              <ControlTooltip
                label={members.length < 2 ? 'A unit can’t be empty; choose a different one instead' : `Remove ${member.name} from the unit`}
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={members.length < 2}
                  aria-label={`Remove ${member.name}`}
                  onClick={() => remove(member.index)}
                >
                  <X aria-hidden />
                </Button>
              </ControlTooltip>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {copyLimit > 1 ? (
            <span className="inline-flex items-center gap-2">
              <Stepper
                label={`units of ${chosen?.name ?? 'this datasheet'}`}
                countLabel="Units"
                count={copies}
                onRemove={copies > 1 ? () => setCopies(copies - 1) : undefined}
                onAdd={copies < copyLimit ? () => setCopies(copies + 1) : undefined}
                blocked={`Max ${countLabel(copyLimit, 'unit')}`}
              />
              <span aria-hidden className="text-sm text-dim">
                {copies === 1 ? 'unit' : 'units'}
              </span>
            </span>
          ) : null}
          {!partner && memberOptions ? (
            <ToggleGroup
              value={[alone ? 'alone' : 'any']}
              onValueChange={(picked) => picked[0] && setAlone(picked[0] === 'alone')}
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
          ) : null}
        </div>
        {detachmentIds.length || !showing.unit?.keywords.some((keyword) => keyword.toLowerCase() === 'character') ? null : (
          <p className="text-xs text-dim">Choose a Detachment in the filters to pick an Enhancement for it.</p>
        )}
        {/* A unit with no wargear to choose leaves the panel empty, and it takes no room then. */}
        <div className="[&:not(:has(button))]:hidden">
          <Loadout
            catalogueId={catalogueId}
            listCatalogueId={catalogueId}
            unit={showing.unit ?? null}
            loading={!showing.unit}
            detachmentIds={detachmentIds}
            picks={picks.positioned}
            pickIndex={showing.index}
            embedded
            controlsOnly
            controlsDisabled={!ready}
            onChoose={(key, id) => edit.choose(showing.index, key, id)}
            onSpread={(key, update) => edit.spread(showing.index, key, update)}
          />
        </div>
      </DialogBody>
      <DialogFooter className="flex-col items-stretch gap-2 border-t border-edge px-4 py-3 sm:flex-col">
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
