import { detachmentLimit, fieldedPicks, type Command, type Roster } from '../core/battle'
import { catalogueEditionId } from '../core/catalogueEdition'
import { frozenReminders, rosterSnapshot } from '../core/rosterSnapshot'
import { rosterWithoutUnitNotes } from '../core/unitNotes'
import { splittablePicks } from '../core/unitSplit'
import type { AbilityReminder } from '../core/reminders'
import { fieldingReminders } from '../shared/reminderAbilities'
import { heldRecordsOf, withFrozenCpGains } from '../shared/abilityCpGains'
import { withFrozenChoiceLimits } from '../shared/choiceLimits'
import { PATROL_EVENT_REFUSAL, ROSTER_NOT_USABLE } from '../core/rosterUse'
import { app } from './app'
import { requireCatalogue } from './requireCatalogue'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import {
  BACKGROUND_FREEZE,
  FIELDING_FREEZE,
  FreezeRefused,
  frozenCombatIn,
  frozenCombatInTurns,
  type FrozenCombatant,
} from '../shared/frozenCombat'
import type { FrozenCombat } from '../core/commands'
import type { LoadedRules } from '../shared/rules'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { servedVsDataUnits, vsDataUnitsOf } from './servedVsData'
import { withServerSpan } from './serverTelemetry'
import type { VsDataSummaries } from './vsDataSummaries'
import { calculateRosterExportPrice, calculateRosterPrice, savedRosterPriceInput } from '../shared/pricing'
import { sealedTextFacts, sealedWithoutBooks, withAlliedBooks } from '../shared/rosterFiles'
import { factionDisplayName } from '../shared/factionNames'
import { vsDataDetachmentErrors } from '../shared/vsDataLegality'

import { isPatrolList } from '../core/combatPatrol'
import { fieldedPatrol } from '../shared/combatPatrols'
import { rosterProblems } from '../core/rosterLegality'

/**
 * A battle may field a roster a friend lent; a sealed event entry is sealed from the entrant's own rosters, without alerts,
 * which its battles field as they stand. A referee fielding one of their lists `for` a player freezes that player's
 * alerts onto it and leaves the list's notes out, since both are owner-only and the seat is the player's.
 */
export async function rosterForUse(userId: string, rosterId: string, options: { lent?: boolean; sealing?: boolean; for?: string } = {}) {
  const usable = await app().service.rosterService.usableRoster(userId, rosterId)
  if (!usable || (usable.lentBy && !options.lent)) {
    throw new Response(options.lent ? 'this roster is not yours or lent to you' : 'you do not own this roster', { status: 403 })
  }
  const { roster: saved, lentBy } = usable
  if (options.sealing && isPatrolList(saved)) throw new Response(PATROL_EVENT_REFUSAL, { status: 409 })
  // The player fielding a list brings their own alerts, a borrowed list included.
  const settings = options.sealing ? [] : await app().repository.abilityRemindersByUser(options.for ?? userId)
  const frozen = await frozenRoster(saved, settings, options)
  return { saved, snapshot: { ...(options.for ? rosterWithoutUnitNotes(frozen) : frozen), ...(lentBy ? { lentBy } : {}) } }
}

/**
 * The army a place its creator plays brings when the table knows only its faction and Detachments: fielded as a saved list
 * with no units would be, named after its faction, and saved nowhere, so the battle's log holds the only copy.
 */
export async function factionOnlyArmy(army: {
  catalogueId: string
  detachmentIds: readonly string[]
  limit: number
  pointsBudget: number | null
}) {
  // The one army-wide count it can still break, as King of the Colosseum's single Detachment, which `frozenRoster` skips
  // with the checks that need units.
  if (army.detachmentIds.length > detachmentLimit(army.limit))
    throw new Response(`${ROSTER_NOT_USABLE}: it takes more Detachments than this battle size allows`, { status: 409 })
  const list = { ...army, id: '', name: '', disposition: null, picks: [], waivedRules: [] }
  const { id: _none, ...snapshot } = await frozenRoster(list, [], { factionOnly: true })
  return snapshot
}

type UsableRoster = Parameters<typeof rosterSnapshot>[0] &
  Parameters<typeof savedRosterPriceInput>[0] &
  Parameters<typeof rosterProblems>[1]

/**
 * A list priced, checked, and frozen the way a battle fields it, whoever holds it, with its player's alerts. A sealed
 * list's points answer to its event instead, where allies who share points may spend past their own saved total, and a
 * faction-only army skips the checks that need units and takes its faction's name (`factionOnlyArmy`).
 */
async function frozenRoster(
  saved: UsableRoster,
  settings: readonly AbilityReminder[],
  options: { sealing?: boolean; factionOnly?: boolean } = {},
) {
  // Read together, since a catalogue swapped in while one of them loads replaces them all.
  const { catalogueGeneration, catalogueFor, rulesFor, vsDataSummaries } = app()
  const catalogue = await requireCatalogue(saved.catalogueId, catalogueFor)
  const rules = await rulesFor(saved.catalogueId)
  if (!rules) throw new Response('army rules data is not available', { status: 409 })
  // A sealed list is copied out as readable text, so it is priced as an export prices it, with its units' models by kind.
  const priced = (options.sealing ? calculateRosterExportPrice : calculateRosterPrice)(savedRosterPriceInput(saved), catalogue, rules)
  if (!priced) throw new Response('army data is not available', { status: 409 })
  // An army known by its faction alone has no units to answer what asks for them, as a Warlord or two Infantry units do;
  // its faction, Detachments and points still answer theirs: VS Data's Detachment checks, and pricing's own Detachment
  // and points errors.
  const checked = options.factionOnly ? { ...priced, errors: vsDataDetachmentErrors(catalogue.vsRoster, saved) ?? [] } : priced
  const problem = rosterProblems(checked, saved).find(({ kind }) => !options.sealing || kind !== 'over-limit')
  if (problem) throw new Response(`${ROSTER_NOT_USABLE}: ${problem.message}`, { status: 409 })
  const patrol = fieldedPatrol(catalogue, saved)
  if (patrol) return patrol
  const details = unitBattleDetailsIn(
    catalogue,
    saved.catalogueId,
    saved.picks.map((pick) => pick.entryId),
  )
  const faction = options.factionOnly ? catalogue.factions.find((entry) => entry.id === saved.catalogueId) : undefined
  const snapshot = rosterSnapshot(
    {
      ...saved,
      ...(faction && { name: factionDisplayName(faction.name, rules.factionNames) }),
      reminders: fieldingReminders(catalogue, rules, saved, priced.units, settings),
    },
    priced,
    details,
    // A sealed list keeps what its readable copy writes, which no battle reads.
    options.sealing ? sealedTextFacts(saved, priced, catalogue) : undefined,
  )
  // A sealed list is shown as sealed, so it takes its freeze only when a battle fields it (`freezeFieldedRoster`).
  if (options.sealing) return snapshot
  // Freezing what the simulator reads takes most of fielding and holds the thread, so the append marks the list `pending`
  // and it freezes once the player has their answer, from this same catalogue (`freezeFieldedLater`).
  // One swapped in meanwhile leaves the freeze to what the server then serves, checked as any later freeze is.
  if (app().catalogueGeneration === catalogueGeneration) holdFielded(saved.catalogueId, { catalogue, rules, vsDataSummaries })
  return withFrozenPicks(snapshot, catalogue)
}

/** How long fielding's catalogue is kept for the freeze that follows it, which starts as soon as the list is appended. */
const FIELDED_HELD_MS = 60_000

type FieldedFrom = { catalogue: LoadedCatalogue; rules: LoadedRules | null; vsDataSummaries: () => Promise<VsDataSummaries | null> }
const fieldedFrom = new Map<string, FieldedFrom>()
const fieldedKey = (catalogueId: string, revision: string) => JSON.stringify([catalogueId, revision])

/**
 * Keeps what a list was fielded from until its freeze has run, so a catalogue swapped in between, or a rules version that
 * retires with it, never changes what the simulator reads of the army. It is the catalogue the server already holds, so it
 * takes memory of its own only after a swap, and then for a minute at most.
 */
function holdFielded(catalogueId: string, held: FieldedFrom) {
  const key = fieldedKey(catalogueId, held.catalogue.revision)
  fieldedFrom.set(key, held)
  setTimeout(() => {
    if (fieldedFrom.get(key) === held) fieldedFrom.delete(key)
  }, FIELDED_HELD_MS).unref()
}

/**
 * A fielded list with its units' typed CP gains and its army's pick limits, which the battle's rules read from the first
 * command on, so every path that fields a list freezes them before it is appended, whatever the combat freeze does.
 */
function withFrozenPicks<T extends Roster>(snapshot: T, catalogue: LoadedCatalogue) {
  // Both read the records the same picks hold, which cost more to find than the rest of fielding a list.
  let records: ReturnType<typeof heldRecordsOf> | undefined
  const recordsOf: typeof heldRecordsOf = (...read) => (records ??= heldRecordsOf(...read))
  const { frozenCombat: _stale, ...list } = withFrozenChoiceLimits(withFrozenCpGains(snapshot, catalogue, recordsOf), catalogue, recordsOf)
  return list
}

/**
 * A fielded list with its units' typed CP gains (`withFrozenCpGains`), its army's pick limits (`withFrozenChoiceLimits`),
 * and what the simulator reads of its units frozen into it (`frozenCombatIn`), with VS Data's saves as the simulator's read
 * joins them, so its battle reads them as fielded once the catalogue moves on. It freezes the picks the fold plays (`fieldedPicks`). A list it can't freeze whole fields
 * without one, which the battle read takes from the catalogue, and the failure is logged.
 */
export async function withFrozenCombat<T extends Roster>(snapshot: T, catalogue: LoadedCatalogue, rules: LoadedRules | null): Promise<T> {
  const list = withFrozenPicks(snapshot, catalogue)
  const frozenCombat = list.built && (await frozenCombatOf(list.built, catalogue, rules, 'fielding'))
  return (frozenCombat ? { ...list, frozenCombat } : list) as T
}

/**
 * What the simulator reads of a built list's units, frozen as fielding freezes it (`frozenCombatIn`, within its limits) or
 * off the click (`frozenCombatInTurns`, without its unit cap, giving way to other work between steps), with the VS Data
 * `summaries` the catalogue is served with; null for a list it can't freeze whole, which is logged.
 */
async function frozenCombatOf(
  built: NonNullable<Roster['built']>,
  catalogue: LoadedCatalogue,
  rules: LoadedRules | null,
  when: 'fielding' | 'background',
  summaries?: VsDataSummaries | null,
  stopping?: AbortSignal,
): Promise<FrozenCombat | null> {
  const picks = fieldedPicks(built)
  if (!picks?.length) return null
  return withServerSpan('battle.combat_freeze', async (describe) => {
    try {
      const units = summaries === undefined ? await servedVsDataUnits(built.catalogueId) : vsDataUnitsOf(summaries, built.catalogueId)
      const roster = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
      const list = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: roster.picks ?? [] }
      const decorate = (combatant: FrozenCombatant) => withVsDataSaves(combatant, units)
      const splittable = splittablePicks(built.units, picks)
      const frozen =
        when === 'fielding'
          ? frozenCombatIn(catalogue, rules, list, decorate, FIELDING_FREEZE, splittable)
          : await frozenCombatInTurns(catalogue, rules, list, decorate, { ...BACKGROUND_FREEZE, stopping }, splittable)
      describe({ when, outcome: 'frozen' })
      return frozen
    } catch (error) {
      const refused = error instanceof FreezeRefused
      describe({ when, outcome: refused ? 'refused' : 'failed' })
      console.error({ event: refused ? 'combat_freeze_refused' : 'combat_freeze_failed', catalogueId: built.catalogueId, when, error })
      return null
    }
  })
}

/**
 * Freezes, off the player's click, the armies a battle fielded without a freeze and marked `pending` in its freeze cache (the
 * one at `rosterSeq`, or every one), into the cache the simulator's battle read joins (`storeCombatFreeze`). Each army
 * freezes on its own (`freezeFieldedArmy`): one that fails is logged, stays pending for the sweep, and leaves the others.
 */
export async function freezeFieldedLater(battleId: string, rosterSeq?: number, stopping?: AbortSignal) {
  const { repository } = app()
  const pending = (await repository.pendingCombatFreezes({ battleId })).filter(
    (row) => rosterSeq === undefined || row.rosterSeq === rosterSeq,
  )
  if (!pending.length) return
  const [history] = await repository.battlesByIds([battleId])
  const commands = new Map((history?.log ?? []).map(({ seq, command }) => [seq, command]))
  for (const { rosterSeq: seq } of pending) {
    try {
      await freezeFieldedArmy(battleId, seq, commands.get(seq), stopping)
    } catch (error) {
      console.error({ event: 'combat_freeze_failed', when: 'background', error })
    }
  }
}

/**
 * Freezes one army fielded without a freeze. It reads the catalogue, the rules and VS Data it was fielded from while this
 * server still holds them (`holdFielded`), else the ones it serves now, from one catalogue generation, and freezes only on the revision the list was fielded on, so it never freezes a later catalogue. A worker that serves
 * another revision, as one replica can during a rolling deploy, or whose catalogue refreshed mid-freeze, puts the army off
 * (`deferCombatFreeze`), which refuses it only once that has gone on for a day. A list that can't be frozen whole is
 * refused for good at once, and keeps reading the catalogue, as before.
 */
async function freezeFieldedArmy(battleId: string, seq: number, command: Command | undefined, stopping?: AbortSignal) {
  const { catalogueGeneration, catalogueFor, rulesFor, vsDataSummaries, repository } = app()
  const built = command?.kind === 'attach-roster' && !command.roster.frozenCombat ? command.roster.built : undefined
  if (!built) return repository.refuseCombatFreeze(battleId, seq)
  const putOff = async (reason: string) => {
    const outcome = await repository.deferCombatFreeze(battleId, seq, Date.now())
    console.error({
      event: outcome === 'refused' ? 'combat_freeze_refused' : 'combat_freeze_deferred',
      catalogueId: built.catalogueId,
      error: reason,
    })
  }
  const held = fieldedFrom.get(fieldedKey(built.catalogueId, built.revision))
  const catalogue = held?.catalogue ?? (await catalogueFor(built.catalogueId))
  if (catalogue?.revision !== built.revision) return putOff('the served catalogue is not the one the list was fielded on')
  const [rules, summaries] = held
    ? [held.rules, await held.vsDataSummaries()]
    : await Promise.all([rulesFor(built.catalogueId), vsDataSummaries()])
  const frozen = await frozenCombatOf(built, catalogue, rules, 'background', summaries, stopping)
  // What fielding held was read from one generation (`frozenRoster`); what is read here may not be.
  if (!held && app().catalogueGeneration !== catalogueGeneration) return putOff('the catalogue refreshed mid-freeze')
  if (!frozen) return repository.refuseCombatFreeze(battleId, seq)
  const stored = await repository.storeCombatFreeze(battleId, seq, frozen)
  if (stored !== 'stored')
    console.error({ event: 'combat_freeze_refused', catalogueId: built.catalogueId, when: 'background', error: stored })
}

/** A fielded list with its freeze, loading the catalogue and rules its rules version reads: every battle a sealed list fields. */
export async function freezeFieldedRoster(roster: Roster): Promise<Roster> {
  const catalogueId = roster.built?.catalogueId
  if (!catalogueId) return roster
  const [catalogue, rules] = await Promise.all([app().catalogueFor(catalogueId), app().rulesFor(catalogueId)])
  return catalogue ? withFrozenCombat(roster, catalogue, rules) : roster
}

/**
 * A revealed sealed list with each unit's book as the current rules name it where it was sealed before books were frozen
 * (`withAlliedBooks`), so its readable copy still reads its allied units back; a list whose rules are gone keeps none.
 */
export async function withCurrentAlliedBooks(roster: Roster): Promise<Roster> {
  if (!roster.built || !sealedWithoutBooks(roster)) return roster
  const catalogue = await app().catalogueFor(roster.built.catalogueId)
  return catalogue ? withAlliedBooks(roster, catalogue) : roster
}

/** Whether a list's catalogue ID names a rules version the snapshot no longer holds. */
export const unheldRulesVersion = async (catalogueId: string) =>
  Boolean(catalogueEditionId(catalogueId)) && !(await app().catalogueFor(catalogueId))

/**
 * A sealed list as a battle fields it: with its player's alerts, and with the model lines a list sealed before
 * units were split into them lacks. A list the catalogue no longer prices into its sealed units gains neither.
 */
export async function fieldedSealedList(roster: Roster, userId: string): Promise<Roster> {
  // An older sealed list carries the alerts it was sealed with, which never field.
  const { reminders: _sealed, ...list } = roster
  const built = roster.built
  if (!built?.picks) return list
  const { catalogueId } = built
  const [catalogue, rules, settings] = await Promise.all([
    app().catalogueFor(catalogueId),
    app().rulesFor(catalogueId),
    app().repository.abilityRemindersByUser(userId),
  ])
  if (!catalogue || !rules) return list
  const saved = {
    catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    disposition: built.disposition,
    limit: built.limit,
    picks: built.picks,
    waivedRules: built.waivedRules ?? [],
  }
  const priced = calculateRosterPrice(savedRosterPriceInput(saved), catalogue, rules)
  if (!priced || priced.units.map((unit) => unit.entryId).join() !== built.units.map((unit) => unit.entryId).join()) return list
  const units = built.units.map((unit, index) => {
    const { modelLines: lines, wounds } = priced.units[index] ?? {}
    // Lines read off a sheet whose wounds the list was not sealed with would disagree with the wounds it froze.
    const sealedWounds = wounds === undefined || wounds === unit.wounds
    return unit.modelLines || !lines || !sealedWounds || lines.reduce((total, line) => total + line.models, 0) !== unit.models
      ? unit
      : { ...unit, modelLines: lines.map((line) => ({ ...line, wargear: line.wargear.map((piece) => ({ ...piece })) })) }
  })
  return {
    ...list,
    built: { ...built, units },
    ...(settings.length
      ? { reminders: frozenReminders(fieldingReminders(catalogue, rules, saved, priced.units, settings), priced.units) }
      : {}),
  }
}
