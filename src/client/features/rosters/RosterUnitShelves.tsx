import { type ComponentProps, Fragment, memo, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AttachmentRow } from '../../../core/attachmentRows'
import { remember, withMember } from '../../../core/collections'
import { currentEntryId } from '../../../core/retiredCatalogueIds'
import { hasWarlordToggle } from '../../../core/unitChoices'
import { joinedUnits } from '../../../core/unitLoadouts'
import { nicknamedUnit } from '../../../core/unitNotes'
import { type FrozenPick, servedFrozenPick } from '../../../core/frozenPicks'
import { ARMY_REFUSAL, SAVED_CHOICE_UNAVAILABLE } from '../../../shared/vsDataLegality'
import { AttachedUnitBlock } from './builder/AttachedUnitBlock'
import { RosterListRow } from './builder/RosterListRow'
import { customAbilityNames, shownCustom } from './customUnitPicks'
import { NO_EMBARK, type StartTag } from './builder/startModel'
import { Section } from './builder/Section'
import { frozenAttaches, rosterShelves, type ShelfArrangement, unitRoleRows } from './builder/shelves'
import { type AttachChoice, UnitCard } from './builder/UnitCard'
import type { FrozenRoster } from './ListBuilder'
import { ListBarSlot } from './RosterListBar'
import { RosterUnitSkeleton, RosterUnits } from './RosterPresentation'
import type { RosterLayout } from './rosterArrangement'
import { RosterReadiness } from './RosterReadiness'
import { type CarrierCheck, cardCheck } from './carrierCheck'
import { type AttachDirection, AttachedUnitActions, BuilderUnitCard, rosterUnitMenu, type useCardRelationships } from './RosterUnitCard'
import { type KeyedPick, unitsByPick } from './rosterPicks'
import type { RosterFound } from './useRosterFind'
import type { useRosterPrice } from './useRosterPrice'
import { MarkedRow, MarkedUnit, RemovedUnit } from './UnitMarks'
import type { RosterMarks } from './variantCompare'
import { GROUPS } from '../../unitGroups'

const NO_JOINED: { label: string; name: string }[] = []
const NO_CHOICES: AttachChoice[] = []
const NO_ROWS: AttachmentRow[] = []
/** Kept per relationships' rows, so a card whose relationships are unchanged gets the same rows and does not redraw. */
const ROLE_ROWS = new WeakMap<readonly AttachmentRow[], AttachmentRow[]>()
const roleRowsOf = (joined: readonly AttachmentRow[]) => remember(ROLE_ROWS, joined, () => unitRoleRows(joined))

/** A saved pick the price could not build keeps its card, named as the price names it, once the price is settled. */
export const rosterCards = (
  frozen: FrozenRoster | undefined,
  units: ReturnType<typeof useRosterPrice>['units'],
  picks: readonly KeyedPick[],
  /** The settled price's errors, or null while the list is being priced. */
  errors: readonly { entryId: string; entryName: string; message?: string; picks?: readonly number[] }[] | null,
) =>
  frozen
    ? frozen.units.map((unit, index) => ({
        index,
        key: unit.key,
        attachedTo: unit.attachedTo,
        attaches: frozenAttaches(unit.joined),
        name: unit.name,
        group: unit.group ?? ('other' as const),
        warlord: unit.warlord,
        models: unit.models ?? 0,
        joined: unit.joined ?? [],
        unit: {
          entryId: unit.entryId ?? unit.key,
          name: unit.name,
          points: unit.points,
          modelCount: unit.models,
          wargear: unit.wargear ?? [],
          attachment: null,
          enhancements: unit.enhancements ?? [],
          upgrades: unit.upgrades ?? [],
        },
        unavailable: false as const,
        // A fielded list is not checked again, so none of its cards says its army may not take it.
        refused: false,
      }))
    : unitsByPick(units, picks.length).flatMap((unit, index): (PricedCard | UnavailableCard)[] => {
        const pick = picks[index]!
        // Copies of one datasheet can carry different names, so an error that says which picks it stands for is matched by those.
        const forPick = (candidate: NonNullable<typeof errors>[number]) =>
          candidate.picks ? candidate.picks.includes(index) : candidate.entryId === pick.entryId
        if (unit)
          return [
            {
              index,
              key: pick.key,
              attachedTo: pick.attachedTo,
              // The place it takes in the unit it joins, which orders it among that unit's members.
              attaches: unit.joinRole === 'leader' ? 'leader' : unit.joinRole ? 'support' : unit.attachment?.kind,
              name: unit.name,
              group: unit.group,
              warlord: hasWarlordToggle(unit.toggles),
              models: unit.size.models,
              joined: NO_JOINED,
              unit,
              unavailable: false,
              refused: Boolean(errors?.some((candidate) => candidate.message === ARMY_REFUSAL && forPick(candidate))),
            },
          ]
        const error = errors?.find(forPick)
        // One kept as it was last built is priced at that, so its card shows what it held.
        const kept = error?.message === SAVED_CHOICE_UNAVAILABLE ? servedFrozenPick(pick) : undefined
        return error ? [unavailableCard(index, pick.key, error.entryName, kept)] : []
      })

type PricedUnit = ReturnType<typeof useRosterPrice>['units'][number]
type PricedCard = {
  index: number
  key: number
  attachedTo?: number
  attaches?: NonNullable<PricedUnit['attachment']>['kind']
  name: string
  group: PricedUnit['group']
  warlord: boolean
  models: number
  joined: typeof NO_JOINED
  unit: PricedUnit
  unavailable: false
  /** Built, but its army may not take it, as an ally its faction's rules leave out. */
  refused?: boolean
}
/** Unpriced and only ever deleted; or, where it was kept as last built (`kept`), shown and priced as that, to reselect. */
type UnavailableCard = Omit<PricedCard, 'unit' | 'unavailable' | 'group'> & {
  group: 'other'
  unit: {
    entryId: string
    name: string
    points: number
    modelCount?: number
    wargear: FrozenPick['wargear']
    attachment: null
    enhancements: string[]
    upgrades: string[]
  }
  unavailable: true
  kept: boolean
}

const unavailableCard = (index: number, key: number, name: string, kept?: FrozenPick): UnavailableCard => ({
  index,
  key,
  name,
  group: 'other',
  warlord: false,
  models: kept?.models ?? 0,
  joined: NO_JOINED,
  unit: kept
    ? {
        entryId: '',
        name,
        points: kept.points,
        modelCount: kept.models,
        wargear: kept.wargear,
        attachment: null,
        enhancements: kept.enhancements,
        upgrades: kept.upgrades,
      }
    : { entryId: '', name, points: 0, wargear: [], attachment: null, enhancements: [], upgrades: [] },
  unavailable: true,
  kept: Boolean(kept),
})

type RosterCard = ReturnType<typeof rosterCards>[number]

/** A shelf's cards on a `phone-bleed` surface of their own; a list's rows are already on the shelf's. */
const ShelfRows = ({ cards, children }: { cards: boolean; children: ReactNode }) =>
  cards ? <div className="phone-bleed">{children}</div> : children

/** Memoised: the workspace redraws for every open and close of a pane, which leaves the cards as they were. */
export const RosterUnitShelves = memo(function RosterUnitShelves({
  cards,
  arrangement,
  layout,
  frozen,
  frozenStarts,
  picks,
  checks,
  units,
  catalogueId,
  factions,
  relationships,
  selected,
  loadoutAvailable,
  editable,
  building,
  loading,
  priceFailed,
  onRetryPrice,
  showReadiness,
  reminderCounts,
  onPress,
  onSelect,
  onRemove,
  onDuplicate,
  onSaveLoadout,
  onSaveAttachedUnit,
  onDetach,
  onReport,
  onCustomise,
  onRemoveCustom,
  onAttach,
  onStartIn,
  startsPending,
  onChooseUnit,
  onReselect,
  canReselect,
  marks = null,
  found = null,
}: {
  cards: RosterCard[]
  arrangement: ShelfArrangement
  layout: RosterLayout
  frozen?: FrozenRoster
  /** By a frozen unit's place in the list. */
  frozenStarts?: ReadonlyMap<number, StartTag>
  picks: readonly KeyedPick[]
  checks: readonly (CarrierCheck | undefined)[]
  units: ReturnType<typeof useRosterPrice>['units']
  catalogueId: string
  factions?: readonly (NonNullable<ComponentProps<typeof BuilderUnitCard>['alliedFaction']> & { id: string })[]
  relationships: ReturnType<typeof useCardRelationships>
  selected: number | null
  loadoutAvailable: boolean
  editable: boolean
  building: boolean
  loading: boolean
  /** The list's price failed, or answered nothing, so units with no price kept from before have no card to draw. */
  priceFailed: boolean
  onRetryPrice: () => void
  showReadiness: boolean
  reminderCounts: ReadonlyMap<number, number>
  /** Told as a press on a unit begins, which may yet become a scroll. */
  onPress?: (index: number) => void
  onSelect: (index: number) => void
  onRemove: (index: number) => void
  onDuplicate: (index: number) => void
  onSaveLoadout?: (index: number) => void
  onSaveAttachedUnit?: (index: number) => void
  onDetach: (index: number) => void
  onReport: (index: number) => void
  onCustomise?: (index: number) => void
  onRemoveCustom?: (index: number) => void
  onAttach: (index: number, direction: AttachDirection, choice: AttachChoice) => void
  onStartIn: ComponentProps<typeof BuilderUnitCard>['onStartIn']
  /** The embarks offered describe the list before an edit still being priced. */
  startsPending: boolean
  onChooseUnit: () => void
  /** Fields a unit kept as last built afresh by VS Data, to reselect its options; absent where it can't be. */
  onReselect?: (index: number) => void
  /** Whether VS Data fields a datasheet afresh, as `onReselect` does. */
  canReselect?: (entryId: string) => boolean
  /** While comparing variants or viewing a version: each unit's mark against that list, and the units only it has. */
  marks?: RosterMarks | null
  /** While finding a unit: only these show, an attached unit whole when any of its units is one. */
  found?: RosterFound | null
}) {
  const [folded, setFolded] = useState<readonly string[]>([])
  const shelves = rosterShelves<RosterCard>(cards, arrangement)
  // A unit only the compared list has sits on its own shelf, which may otherwise be empty, after the units still there.
  const markedShelves = GROUPS.flatMap(({ id, plural }) => {
    const shelf = shelves.find((candidate) => candidate.id === id)
    const entries = shelf?.entries.filter((members) => !found || members.some((member) => found.matches.has(member.index))) ?? []
    // The units only the other list has are not in this one to be found.
    const removed = found ? [] : (marks?.removed.filter((unit) => unit.group === id) ?? [])
    return entries.length || removed.length ? [{ id, plural, count: entries.length, entries, removed }] : []
  })
  const startOf = (index: number) => (frozen ? frozenStarts?.get(index) : relationships.get(picks[index]?.key ?? -1)?.start)
  const markOf = (card: RosterCard) => (frozen ? undefined : marks?.byKey.get(picks[card.index]?.key ?? -1))
  const menuFor = ({ index, unit }: RosterCard) => {
    const pick = picks[index]
    return {
      editable: building && !frozen,
      onRemove,
      onDuplicate,
      // An open menu reads these from the list's price (`PricedMenu`).
      canDuplicate: false,
      duplicateLimit: null,
      pricedAs: unit.entryId,
      onSaveLoadout: !frozen || pick ? onSaveLoadout : undefined,
      onSaveAttachedUnit:
        !frozen && onSaveAttachedUnit && joinedUnits(picks, pick?.key ?? -1, catalogueId).length ? onSaveAttachedUnit : undefined,
      onDetachFromUnit: !frozen && relationships.get(pick?.key ?? -1)?.joined.some((row) => row.detach === index) ? onDetach : undefined,
      onReport: !frozen || pick ? onReport : undefined,
      // Only a unit the builder prices can be customised: its points change applies to that price.
      onCustomise: !frozen && building && pick ? onCustomise : undefined,
      onRemoveCustom: !frozen && building && shownCustom(pick) ? onRemoveCustom : undefined,
    }
  }
  // An unavailable unit is drawn as its card, never selectable, and any unit still attached to it keeps its own row.
  const listRow = (members: RosterCard[]): ReactNode =>
    members[0]!.unavailable ? (
      <Fragment key={members[0]!.key}>
        {renderCard(members[0]!)}
        {members.length > 1 ? listRow(members.slice(1)) : null}
      </Fragment>
    ) : (
      <MarkedRow
        key={members[0]!.key}
        // One unit's row is marked as its card is; several drawn together each name their own mark.
        members={members.map((member) => ({ key: member.key, name: members.length > 1 ? member.name : '', mark: markOf(member) }))}
      >
        <RosterListRow
          key={members[0]!.key}
          members={members.map((card, at) => {
            const { index, name, models, warlord, unit, refused } = card
            const offered = frozen || !building ? undefined : relationships.get(picks[index]?.key ?? -1)
            return {
              index,
              name: nicknamedUnit(name, (frozen ? frozen.units[index] : picks[index])?.nickname),
              models,
              warlord,
              custom: frozen ? Boolean(frozen.units[index]?.custom) : shownCustom(picks[index]),
              specials: [...unit.enhancements, ...unit.upgrades, ...customAbilityNames(picks[index]?.custom)],
              check: checks[index]?.item,
              match: found?.matches.get(index),
              refused,
              actions: {
                ...rosterUnitMenu(index, menuFor(card)),
                attach: offered && {
                  canJoin: offered.canJoin,
                  onJoin: (choice) => onAttach(index, 'join', choice),
                  // Another unit joins an attached unit through its bodyguard, which is drawn first.
                  canHost: at ? NO_CHOICES : offered.canHost,
                  onHost: (choice) => onAttach(index, 'host', choice),
                },
              },
            }
          })}
          points={members.reduce((total, member) => total + member.unit.points, 0)}
          start={startOf(members[0]!.index)}
          selected={selected}
          onPress={onPress}
          onSelect={loadoutAvailable ? onSelect : undefined}
        />
      </MarkedRow>
    )
  const renderCard = (card: RosterCard, inUnit = false) => {
    const { unit, index, joined, warlord, models } = card
    if (card.unavailable)
      return (
        <UnitCard
          key={card.key}
          unit={card.kept ? unit : { ...unit, points: undefined }}
          nickname={picks[index]?.nickname}
          note={picks[index]?.note}
          match={found?.matches.get(index)}
          custom={shownCustom(picks[index])}
          selected={false}
          onRemove={() => onRemove(index)}
          canDuplicate={false}
          duplicateLimit="This datasheet is no longer available."
          status={
            card.kept ? (
              <span className="flex flex-wrap items-center gap-2 text-xs text-discarded">
                As last built. Reselect this unit’s options.
                {building && onReselect && canReselect?.(picks[index]?.entryId ?? '') ? (
                  <Button variant="outline" size="xs" onClick={() => onReselect(index)}>
                    Reselect options
                  </Button>
                ) : null}
              </span>
            ) : (
              <span className="text-xs text-discarded">No longer available. Choose a current unit.</span>
            )
          }
          editable={building}
        />
      )
    if (frozen)
      return (
        <UnitCard
          key={unit.entryId + index}
          unit={unit}
          warlord={warlord}
          nickname={frozen.units[index]?.nickname}
          note={frozen.units[index]?.note}
          match={found?.matches.get(index)}
          custom={Boolean(frozen.units[index]?.custom)}
          customAbilities={customAbilityNames(picks[index]?.custom)}
          joined={arrangement === 'attached' ? unitRoleRows(joined) : joined}
          start={inUnit ? undefined : startOf(index)}
          selected={selected === index}
          onPress={onPress && (() => onPress(index))}
          onSelect={loadoutAvailable ? () => onSelect(index) : undefined}
          // A reader of a fielded list may still save its loadout or report the unit; both read the recorded picks.
          {...rosterUnitMenu(index, menuFor(card))}
        />
      )
    const cardRelationships = relationships.get(picks[index]?.key ?? -1)
    const check = checks[index]
    return (
      <MarkedUnit key={picks[index]?.key ?? unit.entryId} mark={marks?.byKey.get(picks[index]?.key ?? -1)}>
        <BuilderUnitCard
          unit={unit}
          models={models}
          warlord={warlord}
          nickname={picks[index]?.nickname}
          note={picks[index]?.note}
          custom={picks[index]?.custom}
          check={check && cardCheck(check)}
          match={found?.matches.get(index)}
          status={
            card.refused ? <span className="text-xs text-discarded">Cannot be taken by this army. Choose another unit.</span> : undefined
          }
          index={index}
          joined={
            cardRelationships ? (arrangement === 'attached' ? roleRowsOf(cardRelationships.joined) : cardRelationships.joined) : NO_ROWS
          }
          canJoin={cardRelationships?.canJoin ?? NO_CHOICES}
          canHost={cardRelationships?.canHost ?? NO_CHOICES}
          start={cardRelationships?.start}
          embark={cardRelationships?.embark ?? NO_EMBARK}
          // Only for a card with something to press, so the rest don't redraw as each edit is priced.
          embarkBusy={
            startsPending && (cardRelationships?.start?.passenger !== undefined || (cardRelationships?.embark ?? NO_EMBARK) !== NO_EMBARK)
          }
          inAttachedUnit={inUnit}
          alliedFaction={
            picks[index]?.catalogueId === catalogueId ? undefined : factions?.find((entry) => entry.id === picks[index]?.catalogueId)
          }
          selected={selected === index}
          alertCount={editable ? reminderCounts.get(index) : undefined}
          onPress={onPress}
          onSelect={onSelect}
          {...menuFor(card)}
          onDetach={onDetach}
          onAttach={onAttach}
          onStartIn={onStartIn}
        />
      </MarkedUnit>
    )
  }

  return (
    <RosterUnits onboarding="roster-list" touchGuard>
      <ListBarSlot />
      {/* A list emptied while comparing still shows, struck through, what the list compared with holds. */}
      {cards.length || marks?.removed.length ? (
        <>
          {markedShelves.map(({ id, plural, count, entries, removed }) => (
            <Section
              // A search opens every shelf it finds a unit on, and ending it leaves each as the reader had it.
              key={found ? `found-${id}` : id}
              {...(found ? {} : { open: !folded.includes(id), onOpenChange: () => setFolded((current) => withMember(current, id)) })}
              title={plural}
              count={count}
              points={entries.flat().reduce((total, card) => total + card.unit.points, 0)}
              list={layout === 'list'}
              measureOnToggle
            >
              {/* A list's shelf bleeds by itself; cards are put in one, so their rules run to a phone's edges. */}
              <ShelfRows cards={layout !== 'list'}>
                {entries.map((members) => {
                  const host = members[0]!
                  if (layout === 'list') return listRow(members)
                  return members.length > 1 ? (
                    <AttachedUnitBlock
                      key={host.key}
                      current={members.some((member) => member.index === selected)}
                      name={host.name}
                      nickname={(frozen ? frozen.units[host.index] : picks[host.index])?.nickname}
                      bodyguard={renderCard(host, true)}
                      actions={
                        frozen ? (
                          <AttachedUnitActions
                            host={host.index}
                            name={host.name}
                            start={startOf(host.index)}
                            canHost={[]}
                            editable={false}
                          />
                        ) : (
                          <AttachedUnitActions
                            host={host.index}
                            name={host.name}
                            start={startOf(host.index)}
                            embark={relationships.get(picks[host.index]?.key ?? -1)?.embark}
                            embarkBusy={startsPending}
                            canHost={relationships.get(picks[host.index]?.key ?? -1)?.canHost ?? NO_CHOICES}
                            editable={building}
                            onAttach={onAttach}
                            onStartIn={onStartIn}
                          />
                        )
                      }
                    >
                      {members.slice(1).map((member) => renderCard(member, true))}
                    </AttachedUnitBlock>
                  ) : (
                    renderCard(host)
                  )
                })}
              </ShelfRows>
              {removed.map((unit) => (
                <RemovedUnit key={unit.key} unit={unit} />
              ))}
            </Section>
          ))}
          {found && !markedShelves.length ? (
            <output className="block py-6 text-sm text-faint">
              {found.loading ? 'Searching…' : `No unit in this roster matches “${found.query}”.`}
            </output>
          ) : null}
        </>
      ) : null}
      {cards.length ? null : picks.length && priceFailed ? (
        // The saved units are there, so the list never reads as empty or invites a first unit while they can't be priced.
        <p role="alert" className="py-6 text-sm text-discarded">
          Could not check this roster’s units, so they can’t be shown. They are still saved.{' '}
          <Button variant="link" size="sm" onClick={onRetryPrice}>
            Retry
          </Button>
        </p>
      ) : loading || picks.length ? (
        // Units a reprice kept none of are drawn once it lands, as a list loading is.
        <div aria-busy>
          <output className="sr-only">Loading roster units…</output>
          <RosterUnitSkeleton rows={picks.map((pick) => pick.key)} layout={layout} />
        </div>
      ) : building ? (
        <div className="space-y-3 py-6">
          <h2 className="text-xl">Add your first unit</h2>
          <p className="max-w-sm text-sm text-dim">
            Search for a unit you own or want to field. Then choose its model count and equipment in Loadout.
          </p>
          <Button variant="outline" className="roster-wide:hidden" onClick={onChooseUnit}>
            Choose a unit
          </Button>
        </div>
      ) : (
        <p className="py-6 text-sm text-faint">This roster has no units.</p>
      )}
      {showReadiness && units.length && !found ? (
        <RosterReadiness
          list={layout === 'list'}
          units={units.map((unit) => ({
            entryId: currentEntryId(unit.entryId, catalogueId),
            name: unit.name,
            models: unit.size.models,
          }))}
        />
      ) : null}
    </RosterUnits>
  )
})
