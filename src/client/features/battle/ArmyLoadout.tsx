import { useQueries, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { fieldedPlace, isSecondHalf, splitOriginKey, transportLabel, type HeldWargear, type UnitState } from '../../../core/battle'
import type { Army } from '../../sides'
import { combatantDatasheetQuery, setupPriceQuery } from '../../queries'
import { Loadout } from '../rosters/builder/Loadout'
import { BattleChoices, type ChoiceBattle, type FrozenFrom, type UnitChoiceRead, useBattleChoices } from '../rosters/builder/BattleChoices'
import { type HeldChoicePick, type UnitPickChange, unitChoiceKeys, unitPickClock } from '../../../core/unitChoicePicks'
import type { ArmyChoicePress } from '../../../core/armyChoicePress'
import type { ChoiceRule } from '../../../core/choiceRule'
import { fieldedPlacement, useArmyPickSources } from './armyPickSources'
import { storedBattleToken } from '../../../contracts/battles'
import { sampleChoiceScope } from '../rosters/builder/battleChoicePicks'
import { isSampleSeat } from '../../../contracts/battles'
import { normalisePicks } from '../rosters/rosterPicks'
import { DatasheetPanel } from '../rosters/builder/DatasheetPanel'
import { UnitPhoto } from '../rosters/builder/UnitPhoto'
import { detachmentRuleOwners, useDetachmentRules } from '../rosters/builder/useDetachmentRules'
import { FieldedUnit } from '../rosters/FieldedUnit'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import type { StandingWargear } from '../rosters/builder/LoadoutControls'
import { sameWargear } from '../../../core/wargearNames'
import { frozenRulesBook } from '../../../shared/frozenArmyRules'
import { useArmyFaction } from './sideRules'
import { attachedUnitList, scoutingPassengers, standingAttachments } from '../../../core/attachedUnits'
import { apartUnits, lostToOtherHalf } from '../../../core/unitSplit'
import type { RosterPick } from '../../../core/roster'

/**
 * `seek` is the model line a player pressed, renewed on every press so pressing it again scrolls back to
 * it; `army.units` includes casualties pressed but not yet recorded.
 */
export function ArmyLoadout({
  army,
  unit,
  seek,
  choiceRound = 0,
  recordChoice,
  choicesBlocked,
  battle,
  token,
}: {
  army: Army
  unit: UnitState
  seek?: { line: number; press: number }
  /** The battle round, 0 in setup, which an army-wide pick made here is this round's use for. */
  choiceRound?: number
  /** Records the army's use of an army-wide pick this round, or with `unitKey` the unit's own. */
  recordChoice?: (rule: ChoiceRule, change: UnitPickChange | ArmyChoicePress['change'], unitKey?: string) => void
  choicesBlocked?: boolean
  battle?: UnitPickBattle
  /** The battle whose frozen copy of the army is read for the picks its other units give. */
  token?: string
}) {
  const built = army.roster!.built!
  const picks = normalisePicks(built.picks ?? [])
  const detachmentIds = built.detachmentIds ?? []
  const fielded = { at: army.roster!.fieldedAt }
  // Priced as fielded, so each battle unit keeps the priced unit it was frozen from.
  const { data: priced, error, isPending } = useQuery(setupPriceQuery({ ...built, detachmentIds, fielded }, picks))
  const selected = priced?.units[fieldedPlace(army.units, unit)]
  const original = army.splitOriginals?.find((entry) => entry.key === splitOriginKey(unit))
  const lost = lostToOtherHalf(unit, original)
  const matches = selected?.entryId === unit.entryId
  const failed = Boolean(error) && !(error instanceof RetiredRulesVersion)
  const unpriced = Boolean(error) || (!isPending && (!priced || !matches))
  // Where no datasheet prices the list, as once its rules version has left the snapshot, choices are read
  // from the battle's frozen copy, each unit placed by the list's order.
  const frozenFrom = unpriced && !failed && battle && token ? frozenRead(army, token) : undefined
  const placed = frozenFrom ? fieldedPlacement(army.units, picks) : priced?.units
  const standing = standingLoadoutPicks(picks, army.units, placed ?? [], unit)
  const unitChoices = useUnitChoices(army, unit, standing, placed, battle, token, recordChoice, frozenFrom)
  const choiceBattle = {
    ...loadoutPicksBattle(picks, army.units, placed ?? [], army.roster!.fieldedAt ?? 0, unit),
    // In a battle the army's army-wide pick is its latest use the battle recorded, never the list's.
    armyUses: {
      uses: army.choiceUses,
      round: choiceRound,
      ...(recordChoice && !choicesBlocked ? { record: recordChoice } : {}),
      unit: unitChoices,
    },
  }
  const scoutsFor = useMemo(
    () =>
      scoutingPassengers(attachedUnitList(army.units), unit).map(({ host, joined }) =>
        [host, ...joined].map((member) => transportLabel(army.units, member.key) ?? member.name).join(' + '),
      ),
    [army.units, unit],
  )
  const catalogueId = selected ? (picks[selected.key]?.catalogueId ?? built.catalogueId) : built.catalogueId
  const frozen = Boolean(army.roster!.frozenRules)
  const faction = useArmyFaction(army.roster)
  // A frozen army's Detachments are read on the base rules version, as the version it was fielded on leaves
  // the snapshot.
  const rulesBook = frozen ? frozenRulesBook(built.catalogueId) : built.catalogueId
  const detachmentRules = useDetachmentRules(rulesBook, faction?.detachments, detachmentIds)
  const ruleOwners = useMemo(() => detachmentRuleOwners(rulesBook, faction), [rulesBook, faction])
  const pane = useSoughtRow(seek)
  // The list's key, so a pick reads the same here, on its roster page and in the builder.
  const choiceScope = isSampleSeat(army.playerId)
    ? sampleChoiceScope(army.playerId)
    : army.rosterId
      ? `roster:${army.rosterId}`
      : `battle:${army.playerId}:${army.roster!.fieldedAt}`

  return (
    <div ref={pane} data-army-loadout className="min-w-0 bg-sunken">
      {unpriced ? (
        <>
          <FieldedUnit unit={unit} reason={failed ? 'failed' : 'retired'} />
          {frozenFrom ? (
            <FrozenChoices
              army={army}
              unit={unit}
              placed={placed ?? []}
              standing={standing}
              choiceBattle={choiceBattle}
              scope={choiceScope}
              frozenFrom={frozenFrom}
            />
          ) : null}
        </>
      ) : (
        <div className="min-w-0">
          <Loadout
            catalogueId={catalogueId}
            listCatalogueId={built.catalogueId}
            unit={matches ? selected! : null}
            loading={!priced}
            detachmentIds={detachmentIds}
            picks={standing}
            // A pick made for an attached unit outlasts its losses: each part cut from it starts from what the unit showed.
            choiceBattle={choiceBattle}
            pickIndex={selected?.key ?? null}
            onChoose={ignoreEdit}
            onSpread={ignoreEdit}
            editable={false}
            embedded
            showOptions={false}
            fielded={fielded}
            {...(frozen ? { detachmentRuleOwners: ruleOwners } : {})}
            battleChoices={choiceScope}
            standing={standingWargear(unit, seek?.line, lost, original?.wargear)}
            slotLabels={false}
            unavailable={<FieldedUnit unit={unit} />}
            footer={matches ? <UnitPhoto entryId={selected!.entryId} name={selected!.name} /> : undefined}
            reference={
              <DatasheetPanel
                catalogueId={catalogueId}
                listCatalogueId={built.catalogueId}
                entryId={unit.entryId ?? null}
                detachmentIds={detachmentIds}
                picks={standing}
                pickIndex={selected?.key ?? null}
                embedded
                detachmentRules={detachmentRules}
                detachmentRuleOwners={ruleOwners}
                fielded={fielded}
                scoutsFor={scoutsFor}
                {...(lost.length ? { without: lost } : {})}
                // The fielded list keeps each unit's customisation whole, which `normalisePicks` leaves to the save.
                written={matches && built.picks?.[selected!.key]?.custom ? { custom: built.picks[selected!.key]!.custom! } : undefined}
              />
            }
          />
        </div>
      )}
    </div>
  )
}

const ignoreEdit = () => undefined

export function useSoughtRow(seek: { line: number; press: number } | undefined) {
  const pane = useRef<HTMLDivElement>(null)
  // The datasheet can arrive after the press, so the row is waited for rather than looked for once.
  useEffect(() => {
    const root = pane.current
    if (!seek || !root) return
    const reach = () => {
      const row = root.querySelector('[data-sought]')
      row?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return Boolean(row)
    }
    if (reach()) return
    const watch = new MutationObserver(() => reach() && watch.disconnect())
    watch.observe(root, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [seek])
  return pane
}

function frozenRead(army: Army, token: string): FrozenFrom | undefined {
  const stored = storedBattleToken(token)
  return stored && army.rosterSeq ? { token: stored, playerId: army.playerId, rosterSeq: army.rosterSeq } : undefined
}

/** A Stratagem's pick isn't offered, as the frozen copy keeps none. */
function FrozenChoices({
  army,
  unit,
  placed,
  standing,
  choiceBattle,
  scope,
  frozenFrom,
}: {
  army: Army
  unit: UnitState
  placed: readonly { key: number; entryId: string }[]
  standing: readonly RosterPick[]
  choiceBattle: ChoiceBattle
  scope: string
  frozenFrom: FrozenFrom
}) {
  const built = army.roster!.built!
  const pick = placed[fieldedPlace(army.units, unit)]
  const battle = useBattleChoices({
    scope,
    catalogueId: built.catalogueId,
    entryId: unit.entryId,
    detachmentIds: built.detachmentIds ?? [],
    picks: standing,
    battle: choiceBattle,
    pickIndex: pick && pick.entryId === unit.entryId ? pick.key : null,
    fielded: { at: army.roster!.fieldedAt },
    frozenFrom,
  })
  if (!battle.choices.length) return null
  return (
    <div className="px-3 pb-3">
      <BattleChoices
        choices={battle.choices}
        chosen={battle.chosen}
        onChoose={battle.choose}
        locked={battle.locked}
        refused={battle.refused}
        unitPicks={battle.unitPicks}
        {...(battle.openUnitPick ? { onUnitPress: battle.pressUnit, onOpenUnitPick: battle.openUnitPick } : {})}
        rules={battle.keywordRules([])}
        owners={{ abilities: [], catalogueId: built.catalogueId }}
      />
    </div>
  )
}

type UnitPickBattle = Parameters<typeof unitPickClock>[0]

const NO_SOURCES = { lines: [], givers: [] }

/**
 * The unit's picks aren't read until every member's datasheet has loaded, so a pick isn't read as missing
 * while its holder loads.
 */
function useUnitChoices(
  army: Army,
  unit: UnitState,
  standing: readonly RosterPick[],
  placed: readonly { key: number; entryId: string }[] | undefined,
  battle: UnitPickBattle | undefined,
  token: string | undefined,
  record: ((rule: ChoiceRule, change: UnitPickChange, unitKey?: string) => void) | undefined,
  frozenFrom: FrozenFrom | undefined,
): UnitChoiceRead {
  const built = army.roster!.built!
  const priced = placed ?? []
  const { sources, failed } = useArmyPickSources(army, token, placed, Boolean(battle))
  const keys = unitChoiceKeys(army.units, unit.key)
  const fallen = fallenPicks(army.units, priced)
  const members = (battle ? keys : []).flatMap((key) => {
    const member = army.units.find((candidate) => candidate.key === key)
    const pick = member && priced[fieldedPlace(army.units, member)]
    return pick && pick.entryId === member.entryId ? [{ key, pickIndex: pick.key, entryId: pick.entryId }] : []
  })
  const asked = members.map(({ pickIndex, entryId }) => standing[pickIndex]?.entryId === entryId)
  const reads = useQueries({
    queries: members.map(({ pickIndex, entryId }, at) => ({
      ...combatantDatasheetQuery(
        built.catalogueId,
        entryId,
        built.detachmentIds ?? [],
        standing,
        pickIndex,
        fallen.filter((index) => index !== pickIndex),
        { at: army.roster!.fieldedAt },
        frozenFrom,
      ),
      enabled: asked[at],
    })),
  })
  const picks: HeldChoicePick[] = members.flatMap(({ key }, at) =>
    (reads[at]?.data?.battleChoicePicks ?? []).map((pick) => ({ ...pick, holder: key })),
  )
  // An attached unit has every keyword its members have, as a rule holding units with one to some options reads it.
  const keywords = [...new Set(members.flatMap((_, at) => reads[at]?.data?.selected?.keywords ?? []))]
  return {
    key: unit.key,
    keys,
    picks,
    keywords,
    // The other units are read too, so a pick another unit gives isn't read as missing while they load; if
    // that read fails, the unit's own picks still show.
    settled: reads.every((read, at) => read.isSuccess || !asked[at]) && (Boolean(sources) || failed),
    army: sources ?? NO_SOURCES,
    ...(built.choiceLimits ? { limits: built.choiceLimits } : {}),
    clock: battle ? unitPickClock(battle, army.playerId) : null,
    round: battle?.round ?? 0,
    ...(record ? { record } : {}),
  }
}

/**
 * An attachment holds only while both units stand, so a destroyed leader no longer lends its abilities; a
 * unit whose datasheet differs from the one priced at its place is left standing rather than guessed at,
 * and a split unit's half, read for `reader`, holds only those that joined it (`apartUnits`).
 */
export function standingLoadoutPicks(
  picks: readonly RosterPick[],
  units: readonly PlacedUnit[],
  priced: readonly { key: number; entryId: string }[],
  reader?: UnitState,
): RosterPick[] {
  const fallen = new Set(fallenPicks(units, priced))
  const standing = standingAttachments(picks, (index) => !fallen.has(index))
  if (!reader || !units.some((unit) => unit.splitFrom)) return standing
  const army = units as readonly UnitState[]
  const apart = new Set(apartUnits(army, reader).map((unit) => priced[fieldedPlace(army, unit)]?.key))
  return standing.map((pick, index) => (apart.has(index) ? { ...pick, attachedTo: undefined } : pick))
}

type PlacedUnit = Pick<UnitState, 'entryId' | 'destroyed'> & Partial<Pick<UnitState, 'key' | 'splitFrom'>>

/** A split unit's place counts as fallen only once both halves are destroyed. */
export function fallenPicks(units: readonly PlacedUnit[], priced: readonly { key: number; entryId: string }[]) {
  const standingHalves = new Set(units.flatMap((unit) => (unit.splitFrom && !unit.destroyed ? [unit.splitFrom.key] : [])))
  return priced.flatMap(({ key, entryId }, at) => {
    const unit = units[at]
    return unit?.destroyed && unit.entryId === entryId && !(unit.splitFrom && standingHalves.has(unit.splitFrom.key)) ? [key] : []
  })
}

/**
 * Each pick's place gets the seqs at which its battle unit fell or stood again; a split unit's second half
 * is kept at a place past the list's end, so neither half reads or writes the other's picks.
 */
export function loadoutPicksBattle(
  picks: readonly RosterPick[],
  units: readonly (PlacedUnit & Pick<UnitState, 'destroyedSeqs'>)[],
  priced: readonly { key: number; entryId: string }[],
  fieldedAt: number,
  reader?: UnitState,
): ChoiceBattle {
  const changes: (readonly number[] | undefined)[] = picks.map(() => undefined)
  for (const [at, { key, entryId }] of priced.entries()) if (units[at]?.entryId === entryId) changes[key] = units[at].destroyedSeqs
  const battle = { fielded: picks, fielding: fieldedAt, changes, fallen: fallenPicks(units, priced) }
  if (!reader || !units.some((unit) => unit.splitFrom)) return battle
  const army = units as readonly UnitState[]
  const placeOf = (unit: UnitState | undefined) => {
    const pick = unit && priced[fieldedPlace(army, unit)]
    return pick && pick.entryId === unit.entryId ? pick.key + (isSecondHalf(unit) ? picks.length : 0) : undefined
  }
  const fielded: { attachedTo?: number }[] = [...picks, ...picks].map(() => ({}))
  const fallen = new Set<number>()
  for (const unit of army) {
    const place = placeOf(unit)
    if (place === undefined) continue
    fielded[place] = { attachedTo: placeOf(army.find((host) => host.key === unit.attachedTo)) }
    changes[place] = unit.destroyedSeqs
    if (unit.destroyed) fallen.add(place)
  }
  const place = placeOf(reader)
  const standing = standingAttachments(fielded, (index) => !fallen.has(index))
  return { ...battle, fielded, ...(place === undefined ? {} : { kept: { place, standing } }) }
}

/** A display row can combine several records with the same name. Keep their counts apart. */
function recordedPieces({ name, count, records }: HeldWargear): { name: string; count: number; record?: string }[] {
  return records?.length ? records.map(({ id, count: recordCount }) => ({ name, count: recordCount, record: id })) : [{ name, count }]
}

export function standingWargearCounts(unit: UnitState): { name: string; count: number }[] {
  const standing = standingWargear(unit)
  return (unit.wargear ?? []).flatMap((piece) => {
    const left = standing?.left((name, record) =>
      record && piece.records?.length ? piece.records.some(({ id }) => id === record) : sameWargear(name, piece.name),
    )
    return left === undefined ? [piece] : left ? [{ ...piece, count: left }] : []
  })
}

/**
 * A row is sought when it carries what only the pressed line holds, or, for a line holding nothing of its
 * own, anything that line holds; `lost` names what a split unit's half has none of (`lostToOtherHalf`),
 * which is left out rather than struck.
 */
export function standingWargear(
  unit: UnitState,
  sought?: number,
  lost: readonly string[] = [],
  originalWargear?: readonly HeldWargear[],
): StandingWargear | undefined {
  const lines = unit.modelLines
  const standing = unit.lines
  const half = unit.splitFrom ? halfStandingWargear(unit, lost, originalWargear) : undefined
  if (!lines || !standing) {
    if (!half) return undefined
    // The datasheet is the whole unit's, so a half's counts are its own even where the list tells no models apart.
    const left: StandingWargear['left'] = (carries) => {
      const held = (unit.wargear ?? []).flatMap(recordedPieces).filter(({ name, record }) => carries(name, record))
      return held.length ? held.reduce((total, piece) => total + piece.count, 0) : undefined
    }
    return { half, fallen: () => false, sought: () => false, left }
  }
  const kit = lines.map((line) => line.wargear.flatMap(recordedPieces))
  // Model lines saved without records still identify their pieces by name.
  const holders = (piece: ReturnType<typeof recordedPieces>[number]) =>
    kit.flatMap((pieces, at) =>
      pieces.some((held) => (held.record && piece.record ? held.record === piece.record : sameWargear(held.name, piece.name))) ? [at] : [],
    )
  const pressed = sought === undefined ? [] : (kit[sought] ?? [])
  const own = pressed.filter((piece) => holders(piece).length === 1)
  const marks = own.length ? own : pressed
  return {
    ...(half ? { half } : {}),
    fallen: (carries, combined) => {
      const matching = kit.flatMap((pieces) => pieces.filter(({ name, record }) => carries(name, record)))
      const fell = (piece: ReturnType<typeof recordedPieces>[number]) => holders(piece).every((at) => standing[at]!.alive === 0)
      return combined ? matching.length > 0 && matching.every(fell) : matching.some(fell)
    },
    sought: (carries) => marks.some(({ name, record }) => carries(name, record)),
    left: (carries) => {
      const held = kit.flatMap((pieces, at) =>
        pieces.filter(({ name, record }) => carries(name, record)).map((piece) => (piece.count / lines[at]!.models) * standing[at]!.alive),
      )
      return held.length ? Math.round(held.reduce((total, count) => total + count, 0)) : undefined
    },
  }
}

function halfStandingWargear(
  unit: UnitState,
  lost: readonly string[],
  originalWargear: readonly HeldWargear[] | undefined,
): NonNullable<StandingWargear['half']> {
  const original = new Set(originalWargear?.flatMap(({ records }) => records?.map(({ id }) => id) ?? []))
  const held = unit.wargear ?? []
  const kept = new Set(held.flatMap(({ records }) => records?.map(({ id }) => id) ?? []))
  return {
    models: unit.models,
    lines: unit.modelLines,
    absent: (carries, ids = []) => {
      const unlinked = held.some(({ name, records }) => !records?.length && carries(name))
      if (!unlinked && ids.length && ids.every((id) => original.has(id))) return ids.every((id) => !kept.has(id))
      return lost.some(carries)
    },
  }
}
