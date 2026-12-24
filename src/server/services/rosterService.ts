import { PLAYER_SEARCH_MIN_LENGTH } from '../../core/playerSearch'
import { ROSTER_LIBRARY_BATCH_SIZE, type RosterBatchAction } from '../../core/rosterLibrary'
import { randomUUID } from 'node:crypto'
import { listUnitCount } from '../../core/attachedUnits'
import { isCustomPick } from '../../core/customUnits'
import { isPatrolList } from '../../core/combatPatrol'
import type { FormatRuleId, OptionalRuleId, Secondary, Stratagem } from '../../core/battle'
import type { CollectionImportRow, CollectionProgress } from '../../core/collection'
import type { RosterPick } from '../../core/roster'
import type { RosterSource, RosterVisibility } from '../../core/savedRoster'
import type { RepositoryPort } from '../productRepository'
import { picksSchema } from '../../contracts/schemas'
import { optionalRulesFrom, readerRosterFromRow, rosterFromRow, rosterRow, waivedRulesFrom } from '../rosterPersistence'
import { servedLoadout, servedRoster, storedWithTranslations, withKeptTranslations } from '../savedPicks'
import { detachmentIds } from '../../core/savedRoster'
import { LOCKED_ROSTER_MESSAGE, STALE_SAVE_MESSAGE } from '../../core/rosterLock'
import { RETIRED_RULES_VERSION } from '../../core/catalogueEdition'
import { withHeldRecords } from '../../core/frozenPicks'
import { favouriteDetachmentFamily, favouriteFactionFamily, type ServedFactionId } from '../preferenceIds'
import type { RosterAudience, RosterDiscoveryQuery } from '../../core/rosterDiscovery'
import { UNIT_LOADOUTS_MAX, type UnitLoadout } from '../../core/unitLoadouts'
import { DEPLOYMENT_PLANS_MAX, type DeploymentPlanSave, plannedLayoutOf } from '../../contracts/deploymentPlans'
import { LEGACY_PLAN_BATTLEFIELDS } from '../legacyPlanBattlefields'

type SavedPrep = {
  stratagems: Stratagem[]
  secondaries: Secondary[]
  remindersEnabled?: boolean
}
const PROFILE_ROSTER_LIMIT = 50
const PLAN_UNAVAILABLE = 'That plan is no longer available.'
const PLAN_ROSTER_CHANGED = 'This roster changed since the planner opened. Reload it to save this plan.'
const PLAN_LAYOUT_CHANGED = 'This layout changed since the planner opened. Reload the page to save a plan on it.'

/**
 * The battlefield a stored plan was placed on: its own fingerprint, or for a plan saved before fingerprints were, the
 * battlefield its layout served then. Null when that isn't known.
 */
function placedOn(plan: { layoutFingerprint: string | null }, layoutKey: string) {
  if (plan.layoutFingerprint) return plan.layoutFingerprint
  const layoutId = plannedLayoutOf(layoutKey)?.layoutId
  return layoutId && Object.hasOwn(LEGACY_PLAN_BATTLEFIELDS, layoutId) ? LEGACY_PLAN_BATTLEFIELDS[layoutId]! : null
}

/** Whether a plan's battlefield is no longer the one its layout serves; null when either isn't known. */
const layoutChanged = (placed: string | null, current: string | null) => (placed && current ? placed !== current : null)

type SummaryRow = Awaited<ReturnType<RepositoryPort['rosterSummariesByUser']>>[number]
type FullRow = Awaited<ReturnType<RepositoryPort['rostersByUser']>>[number]

function rosterSummaries(rows: readonly (SummaryRow | FullRow)[]) {
  return rows.map((row) => {
    const picks = 'picks' in row ? picksSchema.parse(JSON.parse(row.picks)) : undefined
    const unitCount = 'unitCount' in row ? row.unitCount : listUnitCount(picks!)
    return {
      id: row.id,
      name: row.name,
      automaticName: row.automaticName,
      catalogueId: row.catalogueId,
      detachmentIds: detachmentIds(row.detachmentId),
      disposition: row.disposition,
      limit: row.limit,
      pointsBudget: row.pointsBudget ?? null,
      waivedRules: waivedRulesFrom(row.waivedRules),
      optionalRules: optionalRulesFrom(row.optionalRules),
      borrowedDetachmentId: row.borrowedDetachmentId,
      baseRosterId: row.baseRosterId,
      locked: row.locked,
      archived: row.archived,
      sharingDeclined: row.sharingDeclined,
      visibility: row.visibility,
      source: row.source,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      unitCount,
    }
  })
}

/**
 * A variant's base can be private or unlisted, so another reader, a borrower included, is never told which list it is.
 * The owner's answer to sharing a list is theirs alone.
 */
const readerSummaries = (rows: Parameters<typeof rosterSummaries>[0]) =>
  rosterSummaries(rows).map((summary) => ({ ...summary, baseRosterId: null, sharingDeclined: false }))

/**
 * Before a write moves a roster's version past the copy its translations read, the translations its owner is served
 * become its picks' own `vs`, so it keeps reading them: its own list and the same loadout, so the write needs no unlock.
 * Gives back the picks as stored beside the ones kept, for a save that leaves some as they were, or null when nothing was
 * kept. A write while the translations are still loading waits a few seconds for them, then goes ahead without.
 */
export async function keepServedTranslations(repository: RepositoryPort, id: string, userId: string) {
  const row = await repository.roster(id)
  const held = row?.userId === userId ? await storedWithTranslations(row) : null
  if (!row || !held) return null
  return (await repository.keepRosterTranslations(id, userId, held.kept, row)) ? held : null
}

export class RosterService {
  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    /** Whether a book ID names a retired rules version, or one the snapshot no longer holds, whose lists are only read. */
    private readonly archived: (catalogueId: string) => Promise<boolean> = async () => false,
    /** The fingerprint of the battlefield a plan's layout key serves now (`planBattlefieldDigest`); null when it serves none. */
    private readonly battlefield: (layoutKey: string) => Promise<string | null> = async () => null,
  ) {}

  /**
   * Each pick's record as last built (`frozen`), which only `scripts/freezeSavedPicks.ts` issues: a write never takes a
   * record from the client. A pick off VS Data gets the record stored for its own build (`frozenPickKey`) on the roster
   * written, or, for a new roster, on the one it was copied from where the player may read it, or, when the picks it copied
   * held any, on their own lists of the variant group it joins. So a device that read the list before the capture or a
   * rerun saves the roster's current record, and no client can write one with other points. The save's transaction gives
   * the roster written its records again as it stores them then (`picksHoldingRecords`), so a capture landing after this
   * read is kept.
   */
  async withIssuedRecords<Pick extends RosterPick>(
    userId: string,
    picks: readonly Pick[],
    roster: { id?: string; copiedFromRosterId?: string | null; baseRosterId?: string | null },
  ): Promise<Pick[]> {
    const sent = picks.map(({ frozen: _frozen, ...pick }) => pick as Pick)
    if (sent.every((pick) => pick.vs)) return sent
    const stored = roster.id ? await this.repository.roster(roster.id) : undefined
    const { copiedFromRosterId, baseRosterId } = roster
    const sources = stored
      ? stored.userId === userId
        ? [rosterFromRow(stored)]
        : []
      : [
          ...(copiedFromRosterId ? [(await this.rosterAccess(copiedFromRosterId, userId))?.roster] : []),
          // A variant's picks are its device's copy of a list of the group; where that copy held no record, the group goes unread.
          ...(baseRosterId && picks.some((pick) => pick.frozen) ? await this.savedGroup(userId, baseRosterId) : []),
        ]
    return withHeldRecords(
      sent,
      sources.flatMap((source) => source?.picks ?? []),
    )
  }

  /** The player's own lists of a variant group, read in batches `rostersByIds` takes: unique ids, at most a batch each. */
  private async savedGroup(userId: string, baseRosterId: string) {
    const ids = [...new Set([baseRosterId, ...(await this.repository.rosterGroupByUser(userId, baseRosterId)).map(({ id }) => id)])]
    const batches = Array.from({ length: Math.ceil(ids.length / ROSTER_LIBRARY_BATCH_SIZE) }, (_, at) =>
      ids.slice(at * ROSTER_LIBRARY_BATCH_SIZE, (at + 1) * ROSTER_LIBRARY_BATCH_SIZE),
    )
    return (await Promise.all(batches.map((batch) => this.savedRostersByIds(userId, batch)))).flat()
  }

  async saveRoster(
    userId: string,
    roster: {
      id?: string
      name: string
      automaticName?: boolean
      catalogueId: string
      detachmentIds: readonly string[]
      disposition: string | null
      limit: number
      pointsBudget?: number | null
      picks: readonly RosterPick[]
      prep: SavedPrep | null
      waivedRules?: readonly FormatRuleId[]
      optionalRules?: readonly OptionalRuleId[]
      borrowedDetachmentId?: string | null
      /** Only read when the roster is created; a variant keeps its group for life. */
      baseRosterId?: string | null
      /** Only read when the roster is created: the roster this one was duplicated from. */
      copiedFromRosterId?: string | null
      visibility: RosterVisibility
      source: RosterSource
      /** Sent by code that starts a choice on its printed default; without it the product database keeps each unit on its cheapest. */
      printedDefaults?: true
      /** Sent by code that reads the abilities a customisation takes away; without it the product database keeps the stored ones. */
      removedAbilities?: true
      /** Sent by code that reads a unit's customisation; without it the product database keeps each unit's stored one. */
      customUnits?: true
      /** Sent by code that reads Combat Patrol lists; without it the product database keeps what a stored one fields. */
      combatPatrols?: true
      /** The updatedAt of the read this save was written against; a roster saved since is refused and left as it is. */
      expectedUpdatedAt?: number
    },
  ) {
    if (await this.archived(roster.catalogueId)) throw new Response(RETIRED_RULES_VERSION, { status: 409 })
    const id = roster.id ?? randomUUID()
    const held = roster.id ? await keepServedTranslations(this.repository, id, userId) : null
    const now = this.clock()
    const picks = await this.withIssuedRecords(userId, roster.picks, roster)
    const saved = await this.repository.saveRoster({
      ...rosterRow({ ...roster, picks: withKeptTranslations(picks, held) }),
      automaticName: roster.automaticName ?? false,
      id,
      userId,
      now,
    })
    if (!saved) throw new Response('you do not own this roster', { status: 403 })
    if (saved === 'locked') throw new Response(LOCKED_ROSTER_MESSAGE, { status: 409 })
    if (saved === 'stale') throw new Response(STALE_SAVE_MESSAGE, { status: 409 })
    return { id, created: saved === 'inserted', updatedAt: await this.storedUpdatedAt(id, userId) }
  }

  /** A user's own saved lists, newest first. Their picks come back parsed. */
  async savedRosters(userId: string) {
    const rows = await this.repository.rostersByUser(userId)
    return rows.map((row) => rosterFromRow(row))
  }

  async savedRostersByIds(userId: string, ids: string[]) {
    const rows = await this.repository.rostersByIds(userId, ids)
    return rows.map((row) => rosterFromRow(row))
  }

  /** Every list in an owned roster's variant group, the base first. */
  async rosterGroup(userId: string, roster: { id: string; baseRosterId: string | null }) {
    return this.repository.rosterGroupByUser(userId, roster.baseRosterId ?? roster.id)
  }

  async savedRosterSummaries(userId: string) {
    return rosterSummaries(await this.repository.rosterSummariesByUser(userId))
  }

  async homeRosters(userId: string) {
    const { count, rows } = await this.repository.homeRostersByUser(userId)
    return { count, summaries: rosterSummaries(rows), priceable: rows.map((row) => rosterFromRow(row)) }
  }

  /** Public profile rosters exclude private and unlisted lists. Return priceable picks separately from summaries so they stay server-side. */
  async publicRosters(userId: string) {
    const rows = await this.repository.publicRostersByUser(userId, PROFILE_ROSTER_LIMIT)
    return { summaries: readerSummaries(rows), priceable: rows.map((row) => rosterFromRow(row)) }
  }

  /** Whose rosters a search for this text finds by owner, since only the account database holds names. */
  async ownerIdsNamed(query: string, viewerId: string | null) {
    return query.length < PLAYER_SEARCH_MIN_LENGTH ? [] : this.repository.playerIdsNamed(query, viewerId)
  }

  /** Public rosters anyone can find, newest save first, named and pictured for their owner; a roster whose owner has no account is left out. */
  async discoverRosters(query: RosterDiscoveryQuery) {
    const { rows, total, nextCursor } = await this.repository.discoverRosters(query)
    const owners = await this.repository.profilesByIds(rows.map((row) => row.userId))
    const owned = rows.filter((row) => owners.has(row.userId))
    const summaries = readerSummaries(owned)
    return {
      rosters: owned.map((row, index) => ({ summary: summaries[index]!, owner: owners.get(row.userId)!, priceable: rosterFromRow(row) })),
      total,
      nextCursor,
    }
  }

  /** Every public roster anyone can find, by ID and version, newest save first, to read in batches with `discoverableRosters`. */
  async discoverableRosterVersions() {
    return this.repository.discoverableRosterVersions()
  }

  /** Those of these rosters anyone can still find, each with whose it is. */
  async discoverableRosters(ids: readonly string[]) {
    const rows = await this.repository.discoverableRostersByIds(ids)
    return rows.map((row) => ({ userId: row.userId, priceable: rosterFromRow(row) }))
  }

  async discoverRoster(id: string, viewerId: string | null) {
    const row = await this.repository.roster(id)
    if (!row || row.visibility !== 'public' || row.userId === viewerId) return null
    const priceable = rosterFromRow(row)
    // As `discoverRosters` leaves out a list with a custom unit and a Combat Patrol, so trending never shows one.
    if (priceable.picks.some(isCustomPick) || isPatrolList(priceable)) return null
    const owner = (await this.repository.profilesByIds([row.userId])).get(row.userId)
    return owner ? { owner, summary: readerSummaries([row])[0]!, priceable } : null
  }

  /**
   * A roster as a Discover row shows it, for a reader who saved it: only while opening it would (`rosterAccess`), so an
   * unlisted list stays readable from its link and one made private or deleted since reads as null. Its owner is named
   * only where the roster itself names them, as Discover does a public one and a loan its lender: an unlisted link
   * reveals no account.
   */
  async savedRoster(id: string, viewerId: string) {
    const row = await this.repository.roster(id)
    const access = row ? await this.accessToRow(row, viewerId) : null
    if (!row || !access) return null
    const named = row.visibility === 'public' || 'lentBy' in access
    const owner = named ? ((await this.repository.profilesByIds([row.userId])).get(row.userId) ?? null) : null
    return { owner, ownerId: row.userId, summary: readerSummaries([row])[0]!, priceable: rosterFromRow(row), own: row.userId === viewerId }
  }

  /** Every list an audience holds, grouped by the facts its filters count. */
  async discoveryGroups(audience: RosterAudience, viewerId: string | null) {
    const { groups } = await this.repository.discoverRosters({
      audience,
      viewerId,
      sort: 'updated-desc',
      catalogueIds: null,
      detachmentIds: null,
      before: null,
      limit: 1,
      tally: true,
    })
    return groups ?? []
  }

  /** An opaque roster id grants unlisted or public access; private access requires ownership, a friend's loan, or a named battle whose seated reader can already see the snapshot. */
  async rosterAccess(id: string, userId: string | null = null) {
    const row = await this.repository.roster(id)
    if (!row) return null
    return this.accessToRow(row, userId)
  }

  private async accessToRow(row: NonNullable<Awaited<ReturnType<RepositoryPort['roster']>>>, userId: string | null) {
    if (row.userId === userId) return { roster: servedRoster(rosterFromRow(row, true)), editable: true }
    // Named rather than "anything but private", so a value added later is refused
    // until somebody decides it should not be.
    if (row.visibility === 'unlisted' || row.visibility === 'public')
      return { roster: servedRoster(readerRosterFromRow(row)), editable: false }
    const lender = userId ? await this.lender(row.id, userId) : null
    return lender ? { roster: servedRoster(readerRosterFromRow(row)), editable: false, lentBy: lender } : null
  }

  /** The reader's deployment plans for a roster on a layout; none once they can no longer open the roster. */
  async deploymentPlans(userId: string, rosterId: string, layoutId: string) {
    if (!(await this.rosterAccess(rosterId, userId))) return []
    const plans = await this.repository.deploymentPlansByRoster(userId, rosterId, layoutId)
    if (!plans.length) return []
    const current = await this.battlefield(layoutId)
    return plans.map(({ layoutFingerprint, ...plan }) => ({
      ...plan,
      layoutChanged: layoutChanged(placedOn({ layoutFingerprint }, layoutId), current),
    }))
  }

  /** The layout the reader last planned a roster on; null before their first plan, or once they can't open the roster. */
  async lastPlannedLayout(userId: string, rosterId: string) {
    if (!(await this.rosterAccess(rosterId, userId))) return null
    return this.repository.lastDeploymentPlanLayout(userId, rosterId)
  }

  /** One of the reader's deployment plans, while they can still open its roster. */
  async deploymentPlan(userId: string, id: string) {
    const plan = await this.repository.deploymentPlan(id, userId)
    if (!plan || !(await this.rosterAccess(plan.rosterId, userId))) throw new Response(PLAN_UNAVAILABLE, { status: 404 })
    const placed = placedOn(plan, plan.layoutId)
    return { ...plan, layoutFingerprint: placed, layoutChanged: layoutChanged(placed, await this.battlefield(plan.layoutId)) }
  }

  /**
   * Saves a deployment plan of a roster the reader can open. A plan placing a unit the roster doesn't hold is refused, as
   * is one placed on a battlefield other than the one its layout serves now, such as a board drawn before a layout
   * revision or from an older download, or from a tab that doesn't say which board it drew.
   */
  async saveDeploymentPlan(userId: string, plan: DeploymentPlanSave) {
    const access = await this.rosterAccess(plan.rosterId, userId)
    if (!access) throw new Response('That roster is not available.', { status: 404 })
    if (plan.placements.units.some((unit) => unit.pick >= access.roster.picks.length))
      throw new Response('A placed unit is not in this roster.', { status: 400 })
    const current = await this.battlefield(plan.layoutId)
    if (!current || plan.layoutFingerprint !== current) throw new Response(PLAN_LAYOUT_CHANGED, { status: 409 })
    const outcome = await this.repository.saveDeploymentPlan(userId, plan, await this.hiddenPlanRosters(userId))
    if (outcome === 'full')
      throw new Response(`You can keep up to ${DEPLOYMENT_PLANS_MAX} deployment plans. Delete one first.`, { status: 409 })
    if (outcome === 'changed') throw new Response(PLAN_ROSTER_CHANGED, { status: 409 })
    if (outcome === 'refused') throw new Response(PLAN_UNAVAILABLE, { status: 404 })
    return null
  }

  /**
   * Rosters the player keeps plans on but can no longer open, whose plans the limit leaves out. Only looked up once the
   * player is at the limit, since every roster's access is read.
   */
  private async hiddenPlanRosters(userId: string) {
    const counts = await this.repository.deploymentPlanRosterCounts(userId)
    if (counts.reduce((total, each) => total + each.plans, 0) < DEPLOYMENT_PLANS_MAX) return []
    const hidden = await Promise.all(counts.map(async ({ rosterId }) => ((await this.rosterAccess(rosterId, userId)) ? null : rosterId)))
    return hidden.filter((rosterId) => rosterId !== null)
  }

  /** The fingerprint of a roster's units the planner reads before placing them, so a save can tell they changed since. */
  async deploymentPlanUnits(userId: string, rosterId: string) {
    // Read before the access check, so a roster made private while it's read answers nothing, not its new units.
    const units = await this.repository.deploymentPlanUnits(rosterId)
    return (await this.rosterAccess(rosterId, userId)) ? units : null
  }

  async deleteDeploymentPlan(userId: string, id: string) {
    if (!(await this.repository.deleteDeploymentPlan(id, userId))) throw new Response(PLAN_UNAVAILABLE, { status: 404 })
    return null
  }

  async sharedRoster(id: string, userId: string | null = null) {
    return (await this.rosterAccess(id, userId))?.roster ?? null
  }

  async setRosterVisibility(userId: string, id: string, visibility: RosterVisibility) {
    await keepServedTranslations(this.repository, id, userId)
    if (!(await this.repository.setRosterVisibility(id, userId, visibility, this.clock()))) {
      throw new Response('you do not own this roster', { status: 403 })
    }
  }

  async setRosterLocked(userId: string, id: string, locked: boolean) {
    await keepServedTranslations(this.repository, id, userId)
    if (!(await this.repository.setRosterLocked(id, userId, locked, this.clock())))
      throw new Response('you do not own this roster', { status: 403 })
    return { updatedAt: await this.storedUpdatedAt(id, userId) }
  }

  async setRosterArchived(userId: string, id: string, archived: boolean) {
    await keepServedTranslations(this.repository, id, userId)
    if (!(await this.repository.setRosterArchived(id, userId, archived, this.clock())))
      throw new Response('you do not own this roster', { status: 403 })
    return { updatedAt: await this.storedUpdatedAt(id, userId) }
  }

  /** Remembers the owner's No thanks to making this list public, so no screen asks again. */
  async declineRosterSharing(userId: string, id: string) {
    if (!(await this.repository.declineRosterSharing(id, userId))) throw new Response('you do not own this roster', { status: 403 })
  }

  /** Takes a list out of its variant group, so it stands on its own in the library. */
  async splitRosterVariant(userId: string, id: string) {
    // A split moves every member of the group on, not only the one leaving it.
    const row = await this.repository.roster(id)
    const group = row?.userId === userId ? await this.repository.rosterGroupByUser(userId, row.baseRosterId ?? row.id) : []
    const members = new Set([id, ...group.map((member) => member.id)])
    await Promise.all([...members].map((member) => keepServedTranslations(this.repository, member, userId)))
    if (!(await this.repository.splitRosterVariant(id, userId, this.clock())))
      throw new Response('you do not own this roster', { status: 403 })
    return { updatedAt: await this.storedUpdatedAt(id, userId) }
  }

  async changeRosters(userId: string, ids: readonly string[], action: RosterBatchAction) {
    if (action !== 'delete') await Promise.all(ids.map((id) => keepServedTranslations(this.repository, id, userId)))
    const saved = await this.repository.changeRosters(ids, userId, action, this.clock())
    if (!saved) throw new Response('you do not own every one of these rosters', { status: 403 })
    return saved
  }

  private async storedUpdatedAt(id: string, userId: string) {
    const stored = await this.repository.roster(id)
    if (!stored || stored.userId !== userId) throw new Response('the saved roster is no longer available', { status: 409 })
    return stored.updatedAt
  }

  async deleteRoster(userId: string, id: string) {
    await this.repository.deleteRoster(id, userId)
  }

  /**
   * A roster this player may field: their own, or one a friend has lent them. A lent roster is read
   * as any other reader would read it, so the owner's unit notes and battle preparation stay theirs.
   */
  async usableRoster(userId: string, id: string) {
    const usable = await this.repository.usableRoster(id, userId)
    if (!usable) return null
    if (!usable.lentBy) return { roster: rosterFromRow(usable.roster, true), lentBy: null }
    const lender = await this.named(usable.lentBy)
    return lender ? { roster: readerRosterFromRow(usable.roster), lentBy: lender } : null
  }

  /** The friend lending this reader a roster they do not own. */
  private async lender(id: string, userId: string) {
    const lentBy = (await this.repository.usableRoster(id, userId))?.lentBy
    return lentBy ? this.named(lentBy) : null
  }

  private async named(userId: string) {
    const named = (await this.repository.namesByIds([userId])).get(userId)
    return named ? { id: named.id, name: named.name } : null
  }

  async lendRoster(ownerId: string, rosterId: string, borrowerId: string) {
    const outcome = await this.repository.lendRoster(rosterId, ownerId, borrowerId, this.clock())
    if (outcome === 'forbidden') throw new Response('you do not own this roster', { status: 403 })
    if (outcome === 'not-friends') throw new Response('you can only lend a roster to a friend', { status: 409 })
    if (outcome === 'too-many') throw new Response('this roster is lent to too many players', { status: 409 })
  }

  /** The owner revokes a loan, or the borrower hands it back. */
  async endRosterLoan(userId: string, rosterId: string, borrowerId: string) {
    if (!(await this.repository.endRosterLoan(rosterId, userId, borrowerId))) throw new Response('this roster is not lent', { status: 404 })
  }

  async rosterLoans(ownerId: string, rosterId: string) {
    return (await this.repository.rosterLoansByRoster(rosterId, ownerId)).map(({ borrowerId, lentAt }) => ({ borrowerId, lentAt }))
  }

  /** Rosters friends have lent this player, named for their owner; a roster whose owner has no account is left out. Priceable picks stay server-side. */
  async rostersLentTo(userId: string) {
    const rows = await this.repository.rostersLentTo(userId)
    const owners = await this.repository.namesByIds(rows.map((row) => row.ownerId))
    const lent = rows.filter((row) => owners.has(row.ownerId))
    const summaries = readerSummaries(lent)
    return lent.map((row, index) => ({
      summary: summaries[index]!,
      owner: owners.get(row.ownerId)!,
      lentAt: row.lentAt,
      priceable: rosterFromRow({ ...row, userId: row.ownerId, prep: null, tags: '[]', copiedFromRosterId: null }),
    }))
  }

  /** The datasheets a user owns, as a set the picker can ask about directly. */
  async collection(userId: string) {
    const rows = await this.repository.collectionByUser(userId)
    return rows.map((row) => row.entryId)
  }

  async setOwned(userId: string, entryId: string, owned: boolean) {
    if (owned) await this.repository.addToCollection({ userId, entryId, now: this.clock() })
    else await this.repository.removeFromCollection(userId, entryId)
  }

  async collectionCounts(userId: string): Promise<Record<string, number>> {
    const rows = await this.repository.collectionByUser(userId)
    return Object.fromEntries(rows.map((row) => [row.entryId, row.models]))
  }

  async collectionProgress(userId: string): Promise<Record<string, CollectionProgress>> {
    const rows = await this.repository.collectionByUser(userId)
    return Object.fromEntries(rows.flatMap((row) => (row.built ? [[row.entryId, { built: row.built, painted: row.painted }]] : [])))
  }

  async setCollectionProgress(userId: string, entryId: string, progress: CollectionProgress) {
    await this.repository.setCollectionProgress({ userId, entryId, ...progress })
  }

  async collectionCountsAs(userId: string): Promise<Record<string, string[]>> {
    const rows = await this.repository.collectionByUser(userId)
    return Object.fromEntries(rows.flatMap((row) => (row.countsAs.length ? [[row.entryId, row.countsAs]] : [])))
  }

  async setCollectionCountsAs(userId: string, entryId: string, countsAs: string[]) {
    await this.repository.setCollectionCountsAs({ userId, entryId, countsAs })
  }

  async collectionWishes(userId: string): Promise<Record<string, number>> {
    const rows = await this.repository.collectionWishesByUser(userId)
    return Object.fromEntries(rows.map((row) => [row.entryId, row.wanted]))
  }

  async setCollectionWanted(userId: string, entryId: string, wanted: number) {
    await this.repository.setCollectionWanted({ userId, entryId, wanted, now: this.clock() })
  }

  async moveCollectionWishes(userId: string, entryId: string, models: number) {
    await this.repository.moveCollectionWishes({ userId, entryId, models, now: this.clock() })
  }

  importCollection(userId: string, rows: CollectionImportRow[], replace: boolean) {
    return this.repository.importCollection({ userId, rows, replace, now: this.clock() })
  }

  async collectionPhotos(userId: string): Promise<Record<string, string[]>> {
    const rows = await this.repository.collectionByUser(userId)
    return Object.fromEntries(rows.flatMap((row) => (row.photoIds ? [[row.entryId, row.photoIds]] : [])))
  }

  async collectionPhotoShows(userId: string): Promise<Record<string, string>> {
    const rows = await this.repository.collectionByUser(userId)
    return Object.assign({}, ...rows.map((row) => row.photoShows))
  }

  async setCollectionModels(userId: string, entryId: string, models: number) {
    await this.repository.setCollectionModels({ userId, entryId, models, now: this.clock() })
  }

  /** Each favourite under the ID `served` gives its faction today, whatever rules version's ID saved it (`preferenceIds`). */
  async favouriteFactions(userId: string, served: ServedFactionId = favouriteFactionFamily) {
    const rows = await this.repository.favouriteFactionsByUser(userId)
    return [...new Set(rows.map((row) => served(row.catalogueId)))]
  }

  /** `previews` (`previewFactionIds`) keep a removal on one rules version from removing another's favourite. */
  async setFavouriteFaction(userId: string, catalogueId: string, favourite: boolean, previews: readonly string[] = []) {
    if (favourite) await this.repository.addFavouriteFaction({ userId, catalogueId, now: this.clock() })
    else await this.repository.removeFavouriteFaction(userId, catalogueId, previews)
  }

  async unitLoadouts(userId: string) {
    return (await this.repository.unitLoadoutsByUser(userId)).map(servedLoadout)
  }

  async saveUnitLoadout(userId: string, { id, ...loadout }: UnitLoadout & { id: string }) {
    // A retired rules version's lists and loadouts move to the current one by script, so none is saved onto it.
    if (await this.archived(loadout.catalogueId))
      throw new Response('That rules version is archived. Save this unit on the current rules.', { status: 409 })
    const outcome = await this.repository.saveUnitLoadout(id, userId, loadout, this.clock())
    if (outcome === 'full') throw new Response(`You can keep up to ${UNIT_LOADOUTS_MAX} saved loadouts. Delete one first.`, { status: 409 })
    if (outcome === 'refused') throw new Response('you do not own this loadout', { status: 403 })
  }

  async renameUnitLoadout(userId: string, id: string, name: string) {
    if (!(await this.repository.renameUnitLoadout(id, userId, name)))
      throw new Response('That loadout is no longer saved.', { status: 404 })
  }

  async deleteUnitLoadout(userId: string, id: string) {
    await this.repository.deleteUnitLoadout(id, userId)
  }

  async favouriteDatasheets(userId: string) {
    const rows = await this.repository.favouriteDatasheetsByUser(userId)
    return rows.map((row) => row.entryId)
  }

  async setFavouriteDatasheet(userId: string, entryId: string, favourite: boolean) {
    if (favourite) await this.repository.addFavouriteDatasheet({ userId, entryId, now: this.clock() })
    else await this.repository.removeFavouriteDatasheet(userId, entryId)
  }

  async favouriteDetachments(userId: string, served: ServedFactionId = favouriteFactionFamily) {
    const rows = await this.repository.favouriteDetachmentsByUser(userId)
    const read = rows.map((row) => ({
      catalogueId: served(row.catalogueId),
      detachmentId: favouriteDetachmentFamily(row.catalogueId, row.detachmentId).detachmentId,
    }))
    return [...new Map(read.map((entry) => [JSON.stringify([entry.catalogueId, entry.detachmentId]), entry])).values()]
  }

  async setFavouriteDetachment(
    userId: string,
    catalogueId: string,
    detachmentId: string,
    favourite: boolean,
    previews: readonly string[] = [],
  ) {
    if (favourite) await this.repository.addFavouriteDetachment({ userId, catalogueId, detachmentId, now: this.clock() })
    else await this.repository.removeFavouriteDetachment(userId, catalogueId, detachmentId, previews)
  }
}
