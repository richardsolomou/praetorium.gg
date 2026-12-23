import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import type { UnitState } from '../../../core/battle'
import type { ChoiceUseChange } from '../../../core/armyChoiceUses'
import type { Army } from '../../sides'
import { setupPriceQuery } from '../../queries'
import { Loadout } from '../rosters/builder/Loadout'
import { CustomUnitSection } from '../rosters/builder/CustomUnit'
import type { ChoiceBattle } from '../rosters/builder/BattleChoices'
import { sampleChoiceScope } from '../rosters/builder/battleChoicePicks'
import { isSampleSeat } from '../../../contracts/battles'
import { normalisePicks } from '../rosters/rosterPicks'
import { DatasheetPanel } from '../rosters/builder/DatasheetPanel'
import { UnitPhoto } from '../rosters/builder/UnitPhoto'
import { detachmentRuleOwners, useDetachmentRules } from '../rosters/builder/useDetachmentRules'
import { FieldedUnit } from '../rosters/FieldedUnit'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import { isVsOnlyEntry } from '../../../shared/vsDataPoints'
import type { StandingWargear } from '../rosters/builder/LoadoutControls'
import { sameWargear } from '../../../core/wargearNames'
import { frozenRulesBook } from '../../../shared/frozenArmyRules'
import { useArmyFaction } from './sideRules'
import { attachedUnitList, scoutingPassengers, standingAttachments } from '../../../core/attachedUnits'
import { transportLabel } from '../../../core/battle'
import type { RosterPick } from '../../../core/roster'

/**
 * `seek` is the model line a player pressed, renewed on every press so pressing it again scrolls back to it. `army.units`
 * is the army as the Units list shows it, with casualties pressed but not yet recorded.
 */
export function ArmyLoadout({
  army,
  unit,
  seek,
  choiceRound = 0,
  recordChoice,
}: {
  army: Army
  unit: UnitState
  seek?: { line: number; press: number }
  /** The battle round, 0 in setup, which an army-wide pick made here is this round's use for. */
  choiceRound?: number
  /** Records the army's use of an army-wide pick this round, where this device plays the army while the battle runs. */
  recordChoice?: (rule: string, change: ChoiceUseChange) => void
}) {
  const built = army.roster!.built!
  const picks = normalisePicks(built.picks ?? [])
  const detachmentIds = built.detachmentIds ?? []
  const fielded = { at: army.roster!.fieldedAt }
  // Priced as fielded, so each battle unit keeps the priced unit it was frozen from.
  const { data: priced, error, isPending } = useQuery(setupPriceQuery({ ...built, detachmentIds, fielded }, picks))
  const selected = priced?.units[army.units.findIndex((candidate) => candidate.key === unit.key)]
  const standing = standingLoadoutPicks(picks, army.units, priced?.units ?? [])
  const choiceBattle = {
    ...loadoutPicksBattle(picks, army.units, priced?.units ?? [], army.roster!.fieldedAt ?? 0),
    // In a battle the army's army-wide pick is its latest use the battle recorded, never the list's.
    armyUses: { uses: army.choiceUses, round: choiceRound, record: recordChoice },
  }
  const matches = selected?.entryId === unit.entryId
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
  // A frozen army's Detachments are the ones it froze, read on the base rules version, so their rules never wait on the
  // version it was fielded on, which leaves the snapshot.
  const rulesBook = frozen ? frozenRulesBook(built.catalogueId) : built.catalogueId
  const detachmentRules = useDetachmentRules(rulesBook, faction?.detachments, detachmentIds)
  const ruleOwners = useMemo(() => detachmentRuleOwners(rulesBook, faction), [rulesBook, faction])
  const pane = useRef<HTMLDivElement>(null)
  const vsOnly = Boolean(unit.entryId && isVsOnlyEntry(unit.entryId))
  const failed = Boolean(error) && !(error instanceof RetiredRulesVersion)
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

  return (
    <div ref={pane} data-army-loadout className="min-w-0 bg-sunken">
      {error || (!isPending && (!priced || !matches)) ? (
        <FieldedUnit unit={unit} reason={failed ? 'failed' : vsOnly ? 'vs-only' : 'retired'} />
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
            // The list's key, so a pick reads the same here, on its roster page and in the builder.
            battleChoices={
              isSampleSeat(army.playerId)
                ? sampleChoiceScope(army.playerId)
                : army.rosterId
                  ? `roster:${army.rosterId}`
                  : `battle:${army.playerId}:${army.roster!.fieldedAt}`
            }
            standing={standingWargear(unit, seek?.line)}
            slotLabels={false}
            unavailable={<FieldedUnit unit={unit} reason={vsOnly ? 'vs-only' : 'retired'} />}
            // The fielded list keeps each unit's customisation whole, which `normalisePicks` leaves to the save.
            custom={
              matches && built.picks?.[selected!.key]?.custom ? (
                <CustomUnitSection custom={built.picks[selected!.key]!.custom!} />
              ) : undefined
            }
            footer={matches ? <UnitPhoto entryId={selected!.entryId} name={selected!.name} /> : undefined}
            // The roster editor's datasheet, so a unit reads the same in battle as where it was built.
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
              />
            }
          />
        </div>
      )}
    </div>
  )
}

const ignoreEdit = () => undefined

/**
 * The list's picks as the battle stands: an attachment holds only while both units stand, so a destroyed leader no longer
 * lends its unit its abilities. Battle units follow the priced units in order, each naming its pick by `key`; a unit whose
 * datasheet differs from the one priced at its place is left standing rather than guessed at.
 */
export function standingLoadoutPicks(
  picks: readonly RosterPick[],
  units: readonly Pick<UnitState, 'entryId' | 'destroyed'>[],
  priced: readonly { key: number; entryId: string }[],
): RosterPick[] {
  const fallen = new Set(fallenPicks(units, priced))
  return standingAttachments(picks, (index) => !fallen.has(index))
}

/** The places of the list's picks whose battle units are destroyed, matched as `standingLoadoutPicks` matches them. */
export function fallenPicks(
  units: readonly Pick<UnitState, 'entryId' | 'destroyed'>[],
  priced: readonly { key: number; entryId: string }[],
) {
  return priced.flatMap(({ key, entryId }, at) => (units[at]?.destroyed && units[at].entryId === entryId ? [key] : []))
}

/**
 * The battle the list's in-battle picks are kept in: `fieldedAt` names this fielding of the list, each pick's place
 * gets the seqs at which its battle unit, matched as `standingLoadoutPicks` matches it, fell or stood again, and
 * `fallen` names the places destroyed now, whose rules no longer reach the units left.
 */
export function loadoutPicksBattle(
  picks: readonly RosterPick[],
  units: readonly Pick<UnitState, 'entryId' | 'destroyed' | 'destroyedSeqs'>[],
  priced: readonly { key: number; entryId: string }[],
  fieldedAt: number,
): ChoiceBattle {
  const changes: (readonly number[] | undefined)[] = picks.map(() => undefined)
  for (const [at, { key, entryId }] of priced.entries()) if (units[at]?.entryId === entryId) changes[key] = units[at].destroyedSeqs
  return { fielded: picks, fielding: fieldedAt, changes, fallen: fallenPicks(units, priced) }
}

/**
 * A row is gone when some piece it carries is held only by fallen models, and sought when it carries what
 * only the pressed line holds, or, for a line holding nothing of its own, anything that line holds.
 */
/** The unit's wargear as its models still standing carry it, where the battle knows who holds what. */
export function standingWargearCounts(unit: UnitState): { name: string; count: number }[] {
  const standing = standingWargear(unit)
  return (unit.wargear ?? []).flatMap((piece) => {
    const left = standing?.left((held) => sameWargear(held, piece.name))
    return left === undefined ? [piece] : left ? [{ ...piece, count: left }] : []
  })
}

export function standingWargear(unit: UnitState, sought?: number): StandingWargear | undefined {
  const lines = unit.modelLines
  const standing = unit.lines
  if (!lines || !standing) return undefined
  const holders = (piece: string) => lines.flatMap((line, at) => (line.wargear.some((held) => sameWargear(held.name, piece)) ? [at] : []))
  const pressed = sought === undefined ? [] : (lines[sought]?.wargear ?? []).map((piece) => piece.name)
  const own = pressed.filter((piece) => holders(piece).length === 1)
  const marks = own.length ? own : pressed
  return {
    fallen: (carries) =>
      lines.some((line) =>
        line.wargear.some((piece) => carries(piece.name) && holders(piece.name).every((at) => standing[at]!.alive === 0)),
      ),
    sought: (carries) => marks.some(carries),
    left: (carries) => {
      const held = lines.flatMap((line, at) =>
        line.wargear.filter((piece) => carries(piece.name)).map((piece) => (piece.count / line.models) * standing[at]!.alive),
      )
      return held.length ? Math.round(held.reduce((total, count) => total + count, 0)) : undefined
    },
  }
}
