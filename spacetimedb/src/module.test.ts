import { ConnectionId, Timestamp } from 'spacetimedb'
import type { BattleDigest } from '../../src/core/battleDigest'
import { createModuleTestHarness, TestAuth, TestClock } from 'spacetimedb/server/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The test host stubs environment reads, so the module reads these instead.
const env = vi.hoisted((): Record<string, string> => ({}))
vi.mock('spacetime:sys@2.2', async (original) => ({ ...(await original<object>()), env_get: (key: string) => env[key] ?? null }))

import spacetime, * as module from './index'
import { UNIT_LOADOUT_NAME_MAX_LENGTH, UNIT_LOADOUTS_MAX } from '../../src/core/unitLoadouts'
import { ABILITY_REMINDERS_MAX } from '../../src/core/reminders'
import { BATTLE_CHOICE_SCOPE_LIMIT } from '../../src/core/battleChoicePicks'
import { SEALED_EVENT_REMINDER_COOLDOWN_MS } from '../../src/core/sealedEvent'
import { NOTICE_RETENTION_MS, NOTICES_PER_USER } from '../../src/core/notificationConfig'
import { LEAGUE_DEADLINE_REMINDER_MS } from '../../src/core/groupLeague'

const ISSUER = 'https://praetorium.gg/api/auth'
const AUDIENCE = 'praetorium'
const NOW = 1_800_000_000
const seconds = (time: number) => new Timestamp(BigInt(time) * 1_000_000n)

let connection = 0n
const signed = (payload: Record<string, unknown>) => TestAuth.fromJwtPayload(JSON.stringify(payload), new ConnectionId(++connection))
const player = (subject: string, payload: Record<string, unknown> = {}) =>
  signed({
    iss: ISSUER,
    sub: subject,
    aud: [AUDIENCE],
    userId: `user-of-${subject}`,
    accessExpiresAt: NOW + 300,
    exp: NOW + 300,
    tokenType: 'spacetime-access',
    ...payload,
  })
const stranger = () => signed({ iss: 'https://elsewhere.example', sub: 'stranger', aud: ['spacetimedb'] })

function harness() {
  const operator = signed({ iss: 'https://spacetime.example', sub: 'operator', aud: ['spacetimedb'] })
  const test = createModuleTestHarness(spacetime, module, { clock: new TestClock(seconds(NOW)) })
  Object.assign(env, {
    AUTH_ISSUER: ISSUER,
    AUTH_AUDIENCE: AUDIENCE,
    OPERATOR_IDENTITY: test.withReducerTx(operator, (ctx) => ctx.sender.toHexString()),
  })
  test.withReducerTx(TestAuth.internal(), (ctx) => module.init(ctx, {}))
  const at = (time: number) => test.clock.set(seconds(time))
  const call = <T>(auth: TestAuth, body: Parameters<typeof test.withReducerTx<T>>[1]) => test.withReducerTx(auth, body)
  const procedure = (auth: TestAuth) => test.procedureContext(auth)
  return { test, operator, at, call, procedure }
}

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key]
})

type Ctx = Parameters<typeof module.init>[0]
type SealedEvent = Parameters<Ctx['db']['sealedEvents']['insert']>[0]

/** A private tournament `sealed event` its `organizer` runs, whose event's token is `event`. */
function insertTournament(ctx: Ctx, event: Partial<SealedEvent> = {}) {
  ctx.db.sealedEvents.insert({
    id: 'event',
    token: 'event',
    format: undefined,
    rosterLimit: undefined,
    allowances: undefined,
    rounds: undefined,
    pointsBudget: undefined,
    playsAt: undefined,
    sealBy: undefined,
    createdAt: 1n,
    revealedAt: undefined,
    revealedBy: undefined,
    soloPoints: undefined,
    allyPoints: undefined,
    remindedAt: undefined,
    roundEndsAt: undefined,
    scheduleFirst: undefined,
    clockLimitMinutes: undefined,
    sharedPoints: undefined,
    teamSize: undefined,
    teamScoring: undefined,
    sideLocks: undefined,
    ...event,
  })
  ctx.db.tournaments.insert({
    id: 'sealed-event',
    token: 'sealed-event',
    eventId: 'event',
    ownerId: 'organizer',
    name: 'Sealed event',
    description: '',
    visibility: 'private',
    admission: 'automatic',
    playerLimit: undefined,
    createdAt: 1n,
  })
}

describe('sharing a revealed sealed event roster', () => {
  function setup(revealed = true) {
    const host = harness()
    const picks = [{ entryId: 'captain', note: 'Owner-only plan', toggles: { warlord: 1 } }]
    const snapshot = JSON.stringify({
      name: 'Sealed event army',
      text: 'The submitted army',
      built: { catalogueId: 'catalogue', revision: 'revision', limit: 1000, detachment: null, disposition: null, picks, units: [] },
    })
    host.call(host.operator, (ctx) => {
      insertTournament(ctx, { format: '1v1', rosterLimit: 1000, revealedAt: revealed ? 10n : undefined, revealedBy: 'organizer' })
      ctx.db.sealedEventEntries.insert({
        key: '["event","entrant"]',
        eventId: 'event',
        userId: 'entrant',
        status: 'accepted',
        joinedAt: 1n,
        rosterId: 'saved',
        rosterName: 'Sealed event army',
        rosterSnapshot: snapshot,
        submittedAt: 5n,
        requiredLimit: undefined,
        teamId: undefined,
        droppedAt: undefined,
        checkedInAt: undefined,
        squadId: undefined,
        unsealedAt: undefined,
      })
    })
    const save = (id = 'saved', changes: Record<string, unknown> = {}) =>
      module.saveRoster(host.procedure(host.operator), {
        payload: JSON.stringify({
          id,
          userId: 'entrant',
          name: 'Sealed event army',
          automaticName: false,
          catalogueId: 'catalogue',
          detachmentId: '[]',
          disposition: null,
          limit: 1000,
          picks: JSON.stringify(picks),
          prep: '{"reminders":[]}',
          tags: '[]',
          waivedRules: '[]',
          optionalRules: '[]',
          borrowedDetachmentId: null,
          visibility: 'private',
          source: 'editable',
          now: NOW,
          ...changes,
        }),
      })
    save()
    const read = (userId = 'entrant', eventToken = 'event') =>
      JSON.parse(module.sealedEventRosterSharing(host.procedure(host.operator), { token: 'sealed-event', eventToken, userId })) as {
        prompt: boolean
        roster: { id: string; visibility: string } | null
      } | null
    const command = (op: string, extra: Record<string, unknown> = {}) =>
      JSON.parse(
        module.sealedEventCommand(host.procedure(host.operator), {
          payload: JSON.stringify({
            op,
            token: 'sealed-event',
            eventToken: 'event',
            ownerId: 'entrant',
            submittedAt: 5,
            rosterId: 'saved',
            now: NOW + 1,
            ...extra,
          }),
        }),
      ) as unknown
    return { ...host, read, command, save }
  }

  it('offers sharing to an ordinary entrant after reveal', () => {
    expect(setup().read()).toMatchObject({ prompt: true, roster: { id: 'saved', visibility: 'private' } })
  })

  it('does not expose sharing before reveal', () => {
    expect(setup(false).read()).toBeNull()
  })

  it('refuses publication before reveal', () => {
    expect(setup(false).command('share-roster')).toBe('unavailable')
  })

  it('does not expose another entrant’s publication controls', () => {
    expect(setup().read('organizer')).toBeNull()
  })

  it('refuses to publish for someone without an accepted submission', () => {
    expect(setup().command('share-roster', { ownerId: 'organizer' })).toBe('unavailable')
  })

  it('makes the original saved roster public', () => {
    const fixture = setup()
    fixture.command('share-roster')
    expect(fixture.test.db.rosters.id.find('saved')?.visibility).toBe('public')
  })

  it('keeps private notes and preparation untouched on the original saved roster', () => {
    const fixture = setup()
    const before = fixture.test.db.rosters.id.find('saved')!
    fixture.command('share-roster')
    const after = fixture.test.db.rosters.id.find('saved')!
    expect([after.picks, after.prep]).toEqual([before.picks, before.prep])
  })

  it('still asks when only another roster is public', () => {
    const fixture = setup()
    fixture.save('other-copy', { visibility: 'public' })
    expect(fixture.read()).toMatchObject({ prompt: true, roster: { id: 'saved', visibility: 'private' } })
  })

  it('does not ask when the original roster is already public', () => {
    const fixture = setup()
    fixture.save('saved', { visibility: 'public', picks: '[{"entryId":"other"}]' })
    expect(fixture.read()?.prompt).toBe(false)
  })

  it('does not ask about an already public roster kept in the archive', () => {
    const fixture = setup()
    fixture.save('saved', { visibility: 'public' })
    module.setRosterArchived(fixture.procedure(fixture.operator), { id: 'saved', userId: 'entrant', archived: true, now: BigInt(NOW + 2) })
    expect(fixture.read()?.prompt).toBe(false)
  })

  it('does not reuse another account’s public roster', () => {
    const fixture = setup()
    fixture.save('other-copy', { userId: 'other', visibility: 'public' })
    expect(fixture.read()?.prompt).toBe(true)
  })

  it('publishes the original roster with edits made since sealing', () => {
    const fixture = setup()
    fixture.save('saved', { picks: '[{"entryId":"other"}]' })
    fixture.command('share-roster')
    expect(fixture.test.db.rosters.id.find('saved')).toMatchObject({ visibility: 'public', picks: '[{"entryId":"other","floor":true}]' })
  })

  it('does not create a copy when publishing', () => {
    const fixture = setup()
    fixture.save('saved', { picks: '[{"entryId":"other"}]' })
    fixture.command('share-roster')
    expect(fixture.test.db.rosters.count()).toBe(1n)
  })

  it('does not offer publication after the original roster is deleted', () => {
    const fixture = setup()
    fixture.call(fixture.operator, (ctx) => ctx.db.rosters.id.delete('saved'))
    expect(fixture.read()).toBeNull()
  })

  it('refuses publication after the original roster is deleted', () => {
    const fixture = setup()
    fixture.call(fixture.operator, (ctx) => ctx.db.rosters.id.delete('saved'))
    expect(fixture.command('share-roster')).toBe('unavailable')
  })

  it('does not publish a roster belonging to another account', () => {
    const fixture = setup()
    fixture.call(fixture.operator, (ctx) => {
      const roster = ctx.db.rosters.id.find('saved')!
      ctx.db.rosters.id.update({ ...roster, userId: 'other' })
    })
    expect(fixture.command('share-roster')).toBe('unavailable')
  })

  it('does not create copies on a repeated publication', () => {
    const fixture = setup()
    fixture.command('share-roster')
    fixture.command('share-roster')
    expect(fixture.test.db.rosters.count()).toBe(1n)
  })

  it('refuses a stale submission after an unseal and replacement', () => {
    const fixture = setup()
    expect(fixture.command('share-roster', { submittedAt: 4 })).toBe('stale')
  })

  it('refuses a different roster ID supplied by the caller', () => {
    const fixture = setup()
    fixture.save('other-copy')
    expect(fixture.command('share-roster', { rosterId: 'other-copy' })).toBe('stale')
  })

  /** An answer stored per event before answers moved onto the roster: a roster id for a publication, none for No thanks. */
  const answeredBefore = (fixture: ReturnType<typeof setup>, rosterId?: string) =>
    fixture.call(fixture.operator, (ctx) =>
      ctx.db.sealedEventRosterSharing.insert({ key: '["event","entrant"]', eventId: 'event', userId: 'entrant', rosterId }),
    )

  it('keeps a No thanks on the roster without changing its visibility', () => {
    const fixture = setup()
    fixture.command('dismiss-roster-sharing')
    expect(fixture.test.db.rosters.id.find('saved')).toMatchObject({ sharingDeclined: true, visibility: 'private' })
  })

  it('stops asking in an event once the roster was declined elsewhere', () => {
    const fixture = setup()
    module.declineRosterSharing(fixture.procedure(fixture.operator), { id: 'saved', userId: 'entrant' })
    expect(fixture.read()?.prompt).toBe(false)
  })

  it('still permits explicit publication after declining', () => {
    const fixture = setup()
    fixture.command('dismiss-roster-sharing')
    expect(fixture.command('share-roster')).toMatchObject({ roster: { visibility: 'public' } })
  })

  it('records a No thanks without making it a new version of the roster', () => {
    const fixture = setup()
    const before = fixture.test.db.rosters.id.find('saved')!.updatedAt
    module.declineRosterSharing(fixture.procedure(fixture.operator), { id: 'saved', userId: 'entrant' })
    expect(fixture.test.db.rosters.id.find('saved')!.updatedAt).toBe(before)
  })

  it('refuses to decline sharing for another account’s roster', () => {
    const fixture = setup()
    expect(module.declineRosterSharing(fixture.procedure(fixture.operator), { id: 'saved', userId: 'other' })).toBe(false)
  })

  it('carries an earlier No thanks in an event onto the roster', () => {
    const fixture = setup()
    answeredBefore(fixture)
    module.migrateProductData(fixture.procedure(fixture.operator), { table: 'rosters', keys: ['saved'] })
    expect(fixture.test.db.rosters.id.find('saved')?.sharingDeclined).toBe(true)
  })

  it('carries an earlier publication since taken back over as an answer', () => {
    const fixture = setup()
    answeredBefore(fixture, 'saved')
    module.migrateProductData(fixture.procedure(fixture.operator), { table: 'rosters', keys: ['saved'] })
    expect(fixture.test.db.rosters.id.find('saved')?.sharingDeclined).toBe(true)
  })

  it('honours an earlier No thanks before the migration moves it', () => {
    const fixture = setup()
    answeredBefore(fixture)
    expect(fixture.read()?.prompt).toBe(false)
  })

  it('does not carry another roster’s earlier answer over', () => {
    const fixture = setup()
    answeredBefore(fixture)
    fixture.save('other-copy')
    module.migrateProductData(fixture.procedure(fixture.operator), { table: 'rosters', keys: ['other-copy'] })
    expect(fixture.test.db.rosters.id.find('other-copy')?.sharingDeclined).toBeUndefined()
  })

  it('deletes earlier event answers with the account', () => {
    const fixture = setup()
    answeredBefore(fixture)
    fixture.call(fixture.operator, (ctx) => module.deleteUserData(ctx, { userId: 'entrant' }))
    expect(fixture.test.db.sealedEventRosterSharing.count()).toBe(0n)
  })

  it('deletes earlier event answers with the sealed event', () => {
    const fixture = setup()
    answeredBefore(fixture)
    fixture.command('delete', { ownerId: 'organizer' })
    expect(fixture.test.db.sealedEventRosterSharing.count()).toBe(0n)
  })
})

describe('what a sealed event allows', () => {
  function setup(allowances: string | undefined, format = '1v1') {
    const host = harness()
    host.call(host.operator, (ctx) => {
      insertTournament(ctx, { format, rosterLimit: 2000, allowances })
      for (const userId of ['entrant', 'ally'])
        ctx.db.sealedEventEntries.insert({
          key: JSON.stringify(['event', userId]),
          eventId: 'event',
          userId,
          status: 'accepted',
          joinedAt: 1n,
          rosterId: undefined,
          rosterName: undefined,
          rosterSnapshot: undefined,
          submittedAt: undefined,
          requiredLimit: undefined,
          teamId: format === '2v2' ? 'team' : undefined,
          droppedAt: undefined,
          checkedInAt: undefined,
          squadId: undefined,
          unsealedAt: undefined,
        })
    })
    const command = (payload: Record<string, unknown>) =>
      JSON.parse(
        module.sealedEventCommand(host.procedure(host.operator), {
          payload: JSON.stringify({ token: 'sealed-event', eventToken: 'event', ...payload }),
        }),
      ) as unknown
    /** Seals, as `userId`, a list `ownerId` saved (and `lent` them) built at `limit`, with an optional points total, whose one unit costs `points`. */
    const seal = (
      waivedRules: string[],
      {
        userId = 'entrant',
        ownerId = userId,
        lent = false,
        limit = 2000,
        pointsBudget,
        points = 80,
      }: { userId?: string; ownerId?: string; lent?: boolean; limit?: number; pointsBudget?: number; points?: number } = {},
    ) => {
      module.saveRoster(host.procedure(host.operator), {
        payload: JSON.stringify({
          id: `saved-${ownerId}`,
          userId: ownerId,
          name: 'Sealed event army',
          automaticName: false,
          catalogueId: 'catalogue',
          detachmentId: '[]',
          disposition: null,
          limit,
          pointsBudget,
          picks: '[]',
          prep: '{"reminders":[]}',
          tags: '[]',
          waivedRules: JSON.stringify(waivedRules),
          optionalRules: '[]',
          borrowedDetachmentId: null,
          visibility: 'private',
          source: 'editable',
          now: NOW,
        }),
      })
      if (lent) {
        const procedure = host.procedure(host.operator)
        module.requestFriend(procedure, { requesterId: ownerId, addresseeId: userId, now: BigInt(NOW) })
        module.acceptFriend(procedure, { requesterId: ownerId, addresseeId: userId, now: BigInt(NOW) })
        module.lendRoster(procedure, { rosterId: `saved-${ownerId}`, ownerId, borrowerId: userId, now: BigInt(NOW) })
      }
      const captain = { key: 'captain', entryId: 'captain', name: 'Captain', models: 1, points, warlord: true, group: 'character' }
      return command({
        op: 'submit',
        ownerId: userId,
        userId,
        rosterId: `saved-${ownerId}`,
        rosterName: 'Sealed event army',
        rosterLimit: limit,
        rosterUpdatedAt: NOW,
        snapshot: JSON.stringify({
          name: 'Sealed event army',
          text: 'Sealed event army',
          built: {
            catalogueId: 'catalogue',
            revision: 'revision',
            limit,
            pointsBudget,
            detachment: null,
            disposition: null,
            waivedRules,
            units: [captain],
          },
        }),
        now: NOW,
      })
    }
    const update = (rule: Record<string, unknown>) =>
      command({ op: 'update', ownerId: 'organizer', rule: { format, rosterLimit: 2000, ...rule } })
    const event = () => host.call(host.operator, (ctx) => ctx.db.sealedEvents.id.find('event'))
    const entry = () => host.call(host.operator, (ctx) => ctx.db.sealedEventEntries.key.find('["event","entrant"]'))
    const set = (fields: { sealBy?: bigint; pointsBudget?: number; allyPoints?: number; sharedPoints?: boolean }) =>
      host.call(host.operator, (ctx) => ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('event')!, ...fields }))
    const reveal = (now: number, ownerId = 'organizer') => command({ op: 'reveal', ownerId, now })
    const remind = (now: number, ownerId = 'organizer') => command({ op: 'remind', ownerId, now })
    return { host, command, seal, update, event, entry, set, reveal, remind }
  }

  it('marks the seal-your-list notice read once the entrant seals', () => {
    const sealedEvent = setup('[]')
    const procedure = sealedEvent.host.procedure(sealedEvent.host.operator)
    module.storeNotices(procedure, {
      payload: JSON.stringify({
        now: NOW,
        notices: [
          {
            kind: 'sealed-event-roster-reminder',
            actorId: 'organizer',
            recipientIds: ['entrant'],
            sealedEventToken: 'sealed-event',
            eventToken: 'event',
          },
        ],
      }),
    })
    sealedEvent.seal([])
    const [notice] = JSON.parse(module.noticesByUser(procedure, { userId: 'entrant', now: BigInt(NOW) })) as { readAt: number | null }[]
    expect(notice?.readAt).not.toBeNull()
  })

  it('seals a list a friend has lent the entrant', () => {
    const sealedEvent = setup('[]')
    expect(sealedEvent.seal([], { ownerId: 'friend', lent: true })).toMatchObject({ outcome: 'sealed' })
  })

  it('refuses a list another player has not lent the entrant', () => {
    const sealedEvent = setup('[]')
    expect(sealedEvent.seal([], { ownerId: 'friend' })).toEqual({ outcome: 'missing' })
  })

  it('refuses a seal reminder from someone who does not run the event', () => {
    const sealedEvent = setup('[]')
    expect([sealedEvent.remind(NOW, 'entrant'), sealedEvent.event()?.remindedAt]).toEqual(['forbidden', undefined])
  })

  it('leaves a player who sealed after a reminder out of the next one', () => {
    const sealedEvent = setup('[]')
    sealedEvent.remind(NOW)
    sealedEvent.seal([])
    expect(sealedEvent.remind(NOW + SEALED_EVENT_REMINDER_COOLDOWN_MS)).toEqual({ outcome: 'reminded', recipientIds: ['ally'] })
  })

  it('refuses a list sealed after the roster deadline', () => {
    const sealedEvent = setup('[]')
    sealedEvent.set({ sealBy: BigInt(NOW - 1) })
    expect(sealedEvent.seal([])).toMatchObject({ outcome: 'past-deadline' })
  })

  it('leaves a tournament’s reveal to its organizer', () => {
    const sealedEvent = setup('[]')
    sealedEvent.seal([])
    sealedEvent.seal([], { userId: 'ally' })
    expect(sealedEvent.reveal(NOW, 'entrant')).toEqual({ outcome: 'forbidden' })
  })

  it('reveals without the entrants who missed the roster deadline', () => {
    const sealedEvent = setup('[]')
    sealedEvent.seal([])
    sealedEvent.set({ sealBy: BigInt(NOW + 1) })
    expect(sealedEvent.reveal(NOW + 2)).toMatchObject({ outcome: 'revealed', entrantIds: ['entrant'] })
  })

  it('refuses a first list from an entrant the reveal left out', () => {
    const sealedEvent = setup('[]')
    sealedEvent.seal([])
    sealedEvent.set({ sealBy: BigInt(NOW + 1) })
    sealedEvent.reveal(NOW + 2)
    expect(sealedEvent.seal([], { userId: 'ally' })).toEqual({ outcome: 'missing' })
  })

  /** A solo vs pair event whose two entrants are paired, the ally's list sealed. */
  function pairedAllies() {
    const sealedEvent = setup('[]', '2v1')
    sealedEvent.command({ op: 'assign-team', ownerId: 'organizer', userIds: ['entrant', 'ally'], teamId: 'pair' })
    sealedEvent.host.call(sealedEvent.host.operator, (ctx) =>
      ctx.db.sealedEventEntries.key.update({ ...ctx.db.sealedEventEntries.key.find('["event","ally"]')!, rosterSnapshot: '{}' }),
    )
    const ally = () => sealedEvent.host.call(sealedEvent.host.operator, (ctx) => ctx.db.sealedEventEntries.key.find('["event","ally"]'))
    return { ...sealedEvent, ally }
  }

  it('unseals the list of an ally the organizer moves an entrant away from', () => {
    expect(pairedAllies().command({ op: 'assign-limit', ownerId: 'organizer', userId: 'entrant', requiredLimit: 2000 })).toEqual({
      resealIds: ['ally'],
    })
  })

  it('unseals the list of an ally whose partner the organizer removes', () => {
    const sealedEvent = pairedAllies()
    const removed = sealedEvent.command({ op: 'moderate', ownerId: 'organizer', userId: 'entrant', status: 'rejected', memberLimit: 128 })
    expect([removed, sealedEvent.ally()?.rosterSnapshot, sealedEvent.ally()?.teamId]).toEqual([
      { rejected: true, resealIds: ['ally'] },
      undefined,
      undefined,
    ])
  })

  it('unseals the list of an ally the organizer takes out of a pair', () => {
    const sealedEvent = pairedAllies()
    expect(sealedEvent.command({ op: 'assign-team', ownerId: 'organizer', userIds: ['entrant'], teamId: 'other' })).toEqual({
      resealIds: ['ally'],
    })
  })

  it('refuses a first list after the reveal from an entry an older reveal left accepted', () => {
    const sealedEvent = setup('[]')
    sealedEvent.seal([])
    sealedEvent.set({ sealBy: BigInt(NOW + 1) })
    sealedEvent.reveal(NOW + 2)
    sealedEvent.host.call(sealedEvent.host.operator, (ctx) =>
      ctx.db.sealedEventEntries.key.update({ ...ctx.db.sealedEventEntries.key.find('["event","ally"]')!, status: 'accepted' }),
    )
    expect(sealedEvent.seal([], { userId: 'ally' })).toEqual({ outcome: 'missing' })
  })

  it('seals a corrected list in place of a revealed one an organizer unsealed', () => {
    const sealedEvent = setup('[]')
    sealedEvent.seal([])
    sealedEvent.seal([], { userId: 'ally' })
    sealedEvent.reveal(NOW)
    sealedEvent.command({ op: 'unseal', ownerId: 'organizer', userId: 'entrant' })
    expect(sealedEvent.seal([], { ownerId: 'friend', lent: true })).toMatchObject({ outcome: 'sealed' })
  })

  it('saves a duel’s points total changed on its own', () => {
    const sealedEvent = setup('[]')
    sealedEvent.update({ pointsBudget: 1500 })
    expect(sealedEvent.event()?.pointsBudget).toBe(1500)
  })

  it('saves Swiss rounds changed on their own', () => {
    const sealedEvent = setup('[]')
    sealedEvent.update({ rounds: 4 })
    expect(sealedEvent.event()?.rounds).toBe(4)
  })

  it('refuses a list built to another points total than the event’s', () => {
    const sealedEvent = setup('[]')
    sealedEvent.set({ pointsBudget: 1500 })
    expect(sealedEvent.seal([])).toMatchObject({ outcome: 'wrong-budget' })
  })

  it('refuses a duel list spending past its points total', () => {
    expect(setup('[]').seal([], { points: 2010 })).toMatchObject({ outcome: 'over-points', points: 2000 })
  })

  it('seals a list over its own saved total when allies share their points', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.set({ sharedPoints: true })
    sealedEvent.seal([], { userId: 'ally', limit: 1000, points: 990 })
    expect(sealedEvent.seal([], { limit: 1000, points: 1010 })).toMatchObject({ outcome: 'sealed' })
  })

  it('seals a doubles list built smaller than the event’s size, within its points per army', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.set({ allyPoints: 800 })
    expect(sealedEvent.seal([], { limit: 1000, pointsBudget: 800, points: 800 })).toMatchObject({ outcome: 'sealed' })
  })

  it('refuses a doubles list spending past its points per army', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.set({ allyPoints: 800 })
    expect(sealedEvent.seal([], { limit: 1000, points: 850 })).toMatchObject({ outcome: 'over-points', points: 800 })
  })

  it('refuses a doubles list built bigger than the event’s size', () => {
    expect(setup('[]', '2v2').seal([], { limit: 3000 })).toMatchObject({ outcome: 'wrong-limit' })
  })

  it('refuses a doubles list saved to another points total than its sealed ally’s', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.seal([], { userId: 'ally', limit: 1000, pointsBudget: 800 })
    expect(sealedEvent.seal([], { limit: 1000 })).toMatchObject({ outcome: 'ally-mismatch', pointsBudget: 800 })
  })

  it('seals doubles lists split unevenly when allies share their points', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.set({ sharedPoints: true })
    const seals = [sealedEvent.seal([], { userId: 'ally', points: 1100 }), sealedEvent.seal([], { limit: 1000, points: 900 })]
    expect(seals).toMatchObject([{ outcome: 'sealed' }, { outcome: 'sealed' }])
  })

  it('refuses a shared list spending past what its pair has left', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.set({ sharedPoints: true })
    sealedEvent.seal([], { userId: 'ally', points: 1100 })
    expect(sealedEvent.seal([], { limit: 1000, points: 1000 })).toMatchObject({ outcome: 'over-points', points: 900 })
  })

  it('changes points per army after a list is sealed', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.seal([], { limit: 1000, points: 850 })
    sealedEvent.update({ allyPoints: 900 })
    expect(sealedEvent.event()?.allyPoints).toBe(900)
  })

  it('refuses points per army a sealed list no longer fits', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.seal([], { limit: 1000, points: 850 })
    expect(sealedEvent.update({ allyPoints: 800 })).toBe('misfit')
  })

  it('refuses a new battle size once a list is sealed', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.seal([], { limit: 1000 })
    expect(sealedEvent.update({ rosterLimit: 1000 })).toBe('sealed')
  })

  it('seals a list with a restriction switched off at an event from before allowances', () => {
    expect(setup(undefined).seal(['points-limit'])).toMatchObject({ outcome: 'sealed' })
  })

  it('refuses a list with a restriction switched off at a strict event', () => {
    expect(setup('[]').seal(['points-limit'])).toMatchObject({ outcome: 'disallowed' })
  })

  it('leaves an older event unrecorded when an update carries no allowances', () => {
    const sealedEvent = setup(undefined)
    sealedEvent.update({})
    expect(sealedEvent.event()?.allowances).toBeUndefined()
  })

  it('keeps doubles pairs when only the allowances change', () => {
    const sealedEvent = setup('[]', '2v2')
    sealedEvent.update({ allowances: ['legends'] })
    expect(sealedEvent.entry()?.teamId).toBe('team')
  })
})

describe('groups', () => {
  function setup(admission: 'automatic' | 'approval' = 'approval', visibility: 'public' | 'private' = 'private') {
    const host = harness()
    const command = (input: Record<string, unknown>) =>
      JSON.parse(module.groupCommand(host.procedure(host.operator), { payload: JSON.stringify({ token: 'group', ...input }) })) as unknown
    const details = { name: 'Group', description: '', visibility, admission }
    command({ op: 'create', id: 'group-id', ownerId: 'owner', now: NOW, ...details })
    const join = (userId: string) => command({ op: 'join', userId, now: NOW + 1 })
    const member = (userId: string) => (join(userId), command({ op: 'moderate', actorId: 'owner', userId, accept: true }))
    const members = () =>
      (
        JSON.parse(module.groupByToken(host.procedure(host.operator), { token: 'group' })) as {
          members: { userId: string; status: string; role: string }[]
        } | null
      )?.members
    const listed = (userId: string) =>
      (JSON.parse(module.groupsVisibleTo(host.procedure(host.operator), { userId, limit: 10 })) as { group: { token: string } }[]).map(
        (row) => row.group.token,
      )
    return { ...host, command, details, join, member, members, listed }
  }

  it('asks the organizers to approve a join request', () => {
    expect(setup().join('player')).toEqual({ status: 'pending', organizerIds: ['owner'] })
  })

  it('lets a player straight in when anyone may join', () => {
    expect(setup('automatic').join('player')).toEqual({ status: 'accepted', organizerIds: [] })
  })

  it('refuses moderation by a member who does not run the group', () => {
    const group = setup()
    group.member('player')
    group.join('waiting')
    expect(group.command({ op: 'moderate', actorId: 'player', userId: 'waiting', accept: true })).toBe('forbidden')
  })

  it('admits everyone waiting when the group opens to anyone', () => {
    const group = setup()
    group.join('waiting')
    group.command({ op: 'update', actorId: 'owner', ...group.details, admission: 'automatic' })
    expect(group.members()?.find((member) => member.userId === 'waiting')?.status).toBe('accepted')
  })

  it('makes admins only of accepted members', () => {
    const group = setup()
    group.join('waiting')
    expect(group.command({ op: 'set-admins', actorId: 'owner', userIds: ['waiting'] })).toBe('not-members')
  })

  it('stops an admin removing another admin', () => {
    const group = setup()
    group.member('first')
    group.member('second')
    group.command({ op: 'set-admins', actorId: 'owner', userIds: ['first', 'second'] })
    expect(group.command({ op: 'remove', actorId: 'first', userId: 'second' })).toBe('forbidden')
  })

  it('keeps the owner in their own group', () => {
    expect(setup().command({ op: 'leave', userId: 'owner' })).toBe('owner')
  })

  it('lists a private group only to its members', () => {
    const group = setup()
    group.member('player')
    expect([group.listed('player'), group.listed('stranger')]).toEqual([['group'], []])
  })

  it('removes a deleted account’s memberships', () => {
    const group = setup()
    group.member('player')
    group.call(group.operator, (ctx) => module.deleteUserData(ctx, { userId: 'player' }))
    expect(group.members()?.map((member) => member.userId)).toEqual(['owner'])
  })

  it('deletes the groups a deleted account owns', () => {
    const group = setup()
    group.call(group.operator, (ctx) => module.deleteUserData(ctx, { userId: 'owner' }))
    expect(group.members()).toBeUndefined()
  })
})

describe('calendar feeds', () => {
  function setup() {
    const host = harness()
    const command = (input: Record<string, unknown>) =>
      module.groupCommand(host.procedure(host.operator), { payload: JSON.stringify({ token: 'group', ...input }) })
    const details = { name: 'Group', description: '', visibility: 'private', admission: 'automatic' }
    command({ op: 'create', id: 'group-id', ownerId: 'owner', now: NOW, ...details })
    for (const userId of ['a', 'b', 'c']) command({ op: 'join', userId, now: NOW })
    command({ op: 'league-draw', actorId: 'owner', leagueId: 'league', seed: 7, now: NOW })
    for (const userId of ['a', 'b', 'c']) command({ op: 'league-join', userId, now: NOW })
    command({ op: 'league-publish', actorId: 'owner', seed: 7, playerIds: ['a', 'b', 'c'], now: NOW })
    command({ op: 'league-deadline', actorId: 'owner', round: 1, deadline: NOW + 1000 })
    host.call(host.operator, (ctx) => {
      insertTournament(ctx, { playsAt: BigInt(NOW + 2000), sealBy: BigInt(NOW + 1500) })
      for (const [userId, status, droppedAt] of [
        ['a', 'accepted', undefined],
        ['b', 'pending', undefined],
        ['c', 'accepted', 5n],
      ] as const)
        ctx.db.sealedEventEntries.insert({
          key: JSON.stringify(['event', userId]),
          eventId: 'event',
          userId,
          status,
          joinedAt: 1n,
          rosterId: undefined,
          rosterName: undefined,
          rosterSnapshot: undefined,
          submittedAt: undefined,
          requiredLimit: undefined,
          teamId: undefined,
          droppedAt,
          checkedInAt: undefined,
          squadId: undefined,
          unsealedAt: undefined,
        })
    })
    const give = (userId: string, token = `feed-${userId}`) =>
      host.call(host.operator, (ctx) => module.replaceCalendarFeed(ctx, { userId, token, now: BigInt(NOW) }))
    const feed = (token: string) =>
      JSON.parse(module.calendarFeed(host.procedure(host.operator), { token })) as {
        leagues: { groupName: string; deadlines: (number | null)[] }[]
        tournaments: { name: string; playsAt: number | null; sealBy: number | null }[]
      } | null
    return { ...host, command, give, feed }
  }

  it('lists a player’s league deadlines and tournament dates', () => {
    const calendar = setup()
    calendar.give('a')
    expect(calendar.feed('feed-a')).toEqual({
      leagues: [{ groupToken: 'group', groupName: 'Group', publishedAt: NOW, deadlines: [NOW + 1000, null, null] }],
      tournaments: [{ token: 'sealed-event', name: 'Sealed event', playsAt: NOW + 2000, sealBy: NOW + 1500 }],
    })
  })

  it('leaves out a withdrawn league player and a tournament they are not playing in', () => {
    const calendar = setup()
    calendar.command({ op: 'league-leave', userId: 'b' })
    for (const userId of ['b', 'c']) calendar.give(userId)
    expect([calendar.feed('feed-b'), calendar.feed('feed-c')?.tournaments]).toEqual([{ leagues: [], tournaments: [] }, []])
  })

  it('lists a tournament to its organizer', () => {
    const calendar = setup()
    calendar.give('organizer')
    expect(calendar.feed('feed-organizer')?.tournaments.map((tournament) => tournament.name)).toEqual(['Sealed event'])
  })

  it('retires the old address when the player replaces it, and every address when the account is deleted', () => {
    const calendar = setup()
    calendar.give('a', 'old')
    calendar.give('a', 'new')
    expect([calendar.feed('old'), calendar.feed('new')?.leagues.length]).toEqual([null, 1])
    calendar.call(calendar.operator, (ctx) => module.deleteUserData(ctx, { userId: 'a' }))
    expect(calendar.feed('new')).toBeNull()
  })
})

describe('frozen armies', () => {
  const FROZEN = {
    faction: { id: 'mfm-1-5~cat', slug: 'death-guard', name: 'Death Guard', displayName: 'Death Guard', icon: null, detachments: [] },
    stratagems: [{ key: 'death-guard.flyblown-host.cloud', name: 'Cloud', cp: 1, limit: 'phase', type: 'Battle Tactic', core: false }],
    keywordRules: [],
    dataslate: null,
  }
  const army = {
    kind: 'attach-roster',
    roster: {
      name: 'Death Guard',
      text: 'Plague Marines',
      built: { catalogueId: 'mfm-1-5~cat', revision: 'rev', limit: 2000, detachment: null, disposition: null, units: [] },
    },
  }
  function setup(initialCommands: unknown[] = [army]) {
    const host = harness()
    module.createBattle(host.procedure(host.operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: 'user-of-session-1',
        allyIds: [],
        opponentIds: ['opponent'],
        initialCommands,
        now: NOW,
      }),
    })
    const freeze = (frozenRules: unknown = FROZEN) =>
      JSON.parse(
        module.freezeArmyRules(host.procedure(host.operator), { battleId: 'battle', seq: 1, frozenRules: JSON.stringify(frozenRules) }),
      ) as {
        changed: boolean
      }
    const row = () => host.call(host.operator, (ctx) => ({ ...ctx.db.commands.key.find(JSON.stringify(['battle', 1]))! }))
    const body = () => row().body
    const log = () => (JSON.parse(module.battleForOperator(host.procedure(host.operator), { battleId: 'battle' })) as { log: unknown }).log
    const stored = () => JSON.parse(body()) as typeof army
    const watched = () => {
      host.call(player('session-1'), (ctx) => module.onConnect(ctx, {}))
      host.call(player('session-1'), (ctx) => module.watchBattle(ctx, { battleId: 'battle' }))
      return () => module.myBattleRuleSignals(host.test.viewContext(player('session-1')))
    }
    return { freeze, stored, row, log, watched }
  }

  it('keeps the frozen rules on the army its battle fielded', () => {
    const battle = setup()
    battle.freeze()
    expect(battle.stored().roster).toMatchObject({ frozenRules: FROZEN })
  })

  it('leaves an army already frozen as it was', () => {
    const battle = setup()
    battle.freeze()
    const first = { row: battle.row(), log: battle.log() }
    battle.freeze({ ...FROZEN, dataslate: 'later' })
    expect({ row: battle.row(), log: battle.log() }).toEqual(first)
  })

  it('tells a screen watching the battle that its army froze, though no command was added', () => {
    const battle = setup()
    const signals = battle.watched()
    battle.freeze()
    expect(signals()).toEqual([{ battleId: 'battle', frozen: 1 }])
  })

  it('refuses frozen rules a player sends with their army', () => {
    expect(() => setup([{ ...army, roster: { ...army.roster, frozenRules: FROZEN } }])).toThrow(
      'only a retiring rules version freezes an army',
    )
  })
})

describe('group battles', () => {
  function setup(members: string[], initialCommands: unknown[] = []) {
    const host = harness()
    const command = (input: Record<string, unknown>) =>
      module.groupCommand(host.procedure(host.operator), { payload: JSON.stringify({ token: 'group', ...input }) })
    command({
      op: 'create',
      id: 'group-id',
      ownerId: 'creator',
      name: 'Group',
      description: '',
      visibility: 'private',
      admission: 'automatic',
      now: NOW,
    })
    for (const userId of members) command({ op: 'join', userId, now: NOW })
    module.createBattle(host.procedure(host.operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: 'creator',
        allyIds: [],
        opponentIds: ['opponent'],
        initialCommands,
        now: NOW,
      }),
    })
    const submit = (expectedSeq: number, body: Record<string, unknown>) =>
      JSON.parse(
        module.submitBattle(host.procedure(host.operator), {
          battleId: 'battle',
          userId: 'creator',
          expectedSeq,
          body: JSON.stringify(body),
          now: BigInt(NOW),
          externalRefusal: '',
        }),
      ) as { result: { outcome: string; reason?: string } }
    const groups = () =>
      JSON.parse(module.battleGroups(host.procedure(host.operator), { battleId: 'battle' })) as {
        current: { token: string } | null
        options: { token: string }[]
      }
    const revision = () =>
      (JSON.parse(module.groupByToken(host.procedure(host.operator), { token: 'group' })) as { battlesRevision: string }).battlesRevision
    const another = () =>
      module.createBattle(host.procedure(host.operator), {
        payload: JSON.stringify({
          id: 'another',
          token: 'another-token',
          userId: 'creator',
          allyIds: [],
          opponentIds: ['opponent'],
          initialCommands: [{ kind: 'set-battle-group', groupId: 'group-id' }],
          now: NOW,
        }),
      })
    return { submit, groups, revision, another }
  }

  it('tags a hidden-list game started between members from the start', () => {
    expect(setup(['opponent'], [{ kind: 'set-battle-group', groupId: 'group-id' }]).groups().current?.token).toBe('group')
  })

  it('refuses to start a hidden-list game with a player outside the group', () => {
    expect(() => setup([], [{ kind: 'set-battle-group', groupId: 'group-id' }])).toThrow('every player must be a member of the group')
  })

  it('offers a group only when every player is a member', () => {
    expect(setup([]).groups().options).toEqual([])
  })

  it('refuses a group the opponent is not a member of', () => {
    expect(setup([]).submit(0, { kind: 'set-battle-group', groupId: 'group-id' }).result.reason).toBe(
      'every player must be a member of the group',
    )
  })

  it('counts a tagged battle for its group', () => {
    const battle = setup(['opponent'])
    battle.submit(0, { kind: 'set-battle-group', groupId: 'group-id' })
    expect(battle.groups().current?.token).toBe('group')
  })

  it('stops counting a battle whose group choice is undone', () => {
    const battle = setup(['opponent'])
    battle.submit(0, { kind: 'set-battle-group', groupId: 'group-id' })
    battle.submit(1, { kind: 'undo', target: 1 })
    expect(battle.groups().current).toBeNull()
  })

  it('moves the group’s battles revision when one of its battles changes', () => {
    const battle = setup(['opponent'], [{ kind: 'set-battle-group', groupId: 'group-id' }])
    const before = battle.revision()
    expect([battle.submit(1, { kind: 'set-setup-step', step: 1 }).result.outcome, battle.revision() === before]).toEqual([
      'appended',
      false,
    ])
  })

  it('moves the group’s battles revision when an older battle leaves it', () => {
    const battle = setup(['opponent'])
    battle.submit(0, { kind: 'set-battle-group', groupId: 'group-id' })
    battle.another()
    const before = battle.revision()
    battle.submit(1, { kind: 'undo', target: 1 })
    expect(battle.revision()).not.toBe(before)
  })
})

describe('group leagues', () => {
  function setup(players = ['a', 'b', 'c']) {
    const host = harness()
    const command = (input: Record<string, unknown>) =>
      JSON.parse(module.groupCommand(host.procedure(host.operator), { payload: JSON.stringify({ token: 'group', ...input }) })) as unknown
    command({
      op: 'create',
      id: 'group-id',
      ownerId: 'owner',
      name: 'Group',
      description: '',
      visibility: 'private',
      admission: 'automatic',
      now: NOW,
    })
    for (const userId of players) command({ op: 'join', userId, now: NOW })
    command({ op: 'league-draw', actorId: 'owner', leagueId: 'league', seed: 7, now: NOW })
    for (const userId of players) command({ op: 'league-join', userId, now: NOW })
    const publish = (actorId = 'owner') => command({ op: 'league-publish', actorId, seed: 7, playerIds: players, now: NOW })
    const fixtures = () =>
      (
        JSON.parse(module.groupByToken(host.procedure(host.operator), { token: 'group' })) as {
          league: { fixtures: { key: string; round: number; aId: string; bId: string | null; battleToken: string | null }[] }
        }
      ).league.fixtures
    const start = (fixtureKey: string, userId: string, opponentId: string) =>
      module.createBattle(host.procedure(host.operator), {
        payload: JSON.stringify({
          id: `battle-${fixtureKey}`,
          token: `token-${fixtureKey}`,
          userId,
          allyIds: [],
          opponentIds: [opponentId],
          initialCommands: [{ kind: 'set-battle-group', groupId: 'group-id' }],
          now: NOW,
          fixtureKey,
        }),
      })
    const game = () => fixtures().find((fixture) => fixture.bId !== null)!
    return { host, command, publish, fixtures, start, game }
  }

  it('keeps an ended league under the group with its fixtures, and lets another start', () => {
    const league = setup()
    league.publish()
    const fixtureCount = league.fixtures().length
    const deleted = league.command({ op: 'league-delete', actorId: 'owner' })
    const record = JSON.parse(module.groupByToken(league.host.procedure(league.host.operator), { token: 'group' })) as {
      league: unknown
      pastLeagues: { id: string; players: unknown[]; fixtures: unknown[] }[]
    }
    const redrawn = league.command({ op: 'league-draw', actorId: 'owner', leagueId: 'second', seed: 1, now: NOW })
    expect([
      deleted,
      record.league,
      record.pastLeagues.map((past) => [past.id, past.players.length, past.fixtures.length]),
      redrawn,
    ]).toEqual(['deleted', null, [['league', 3, fixtureCount]], 'drawn'])
  })

  it('starts the next league as a draft with the players still in the group', () => {
    const league = setup(['a', 'b', 'c', 'd'])
    league.command({ op: 'league-clock', actorId: 'owner', minutes: 90 })
    league.publish()
    league.command({ op: 'league-leave', userId: 'b' })
    league.command({ op: 'leave', userId: 'c' })
    const last = league.fixtures().find((fixture) => [fixture.aId, fixture.bId].every((id) => id === 'a' || id === 'd'))!
    league.start(last.key, last.aId, last.bId!)
    // Ends the battle through its log, as a finished game would, without building both lists to begin it.
    league.host.call(TestAuth.internal(), (ctx) => {
      const battleId = `battle-${last.key}`
      const seq = Array.from(ctx.db.commands.battleId.filter(battleId)).length
      for (const [index, body] of [
        { kind: 'begin-battle', firstPlayerId: last.aId },
        { kind: 'end-battle', reason: 'conceded', concededBy: last.aId },
      ].entries())
        ctx.db.commands.insert({
          key: JSON.stringify([battleId, seq + index + 1]),
          battleId,
          seq: seq + index + 1,
          userId: last.aId,
          at: BigInt(NOW * 1_000),
          body: JSON.stringify(body),
        })
    })
    const next = league.command({ op: 'league-next', actorId: 'owner', leagueId: 'second', seed: 1, now: NOW })
    const record = JSON.parse(module.groupByToken(league.host.procedure(league.host.operator), { token: 'group' })) as {
      league: { publishedAt: number | null; clockLimitMinutes: number | null; players: { userId: string }[] }
      pastLeagues: { id: string }[]
    }
    expect([
      next,
      record.league.publishedAt,
      record.league.clockLimitMinutes,
      record.league.players.map((entry) => entry.userId),
      record.pastLeagues.map((past) => past.id),
    ]).toEqual(['drawn', null, 90, ['a', 'd'], ['league']])
  })

  it('refuses to start the next league while a game is still to finish', () => {
    const league = setup()
    league.publish()
    expect(league.command({ op: 'league-next', actorId: 'owner', leagueId: 'second', seed: 1, now: NOW })).toBe('unfinished')
  })

  it('throws away a league that was never published', () => {
    const league = setup()
    league.command({ op: 'league-delete', actorId: 'owner' })
    const { pastLeagues } = JSON.parse(module.groupByToken(league.host.procedure(league.host.operator), { token: 'group' })) as {
      pastLeagues: unknown[]
    }
    expect(pastLeagues).toEqual([])
  })

  it('starts a fixture on the league’s chess clock even when the server built it without one', () => {
    const league = setup()
    league.command({ op: 'league-clock', actorId: 'owner', minutes: 90 })
    league.publish()
    const { key, aId, bId } = league.game()
    league.start(key, aId, bId!)
    const logged = league.host.call(league.host.operator, (ctx) =>
      Array.from(ctx.db.commands.battleId.filter(`battle-${key}`)).map((row) => JSON.parse(row.body) as unknown),
    )
    expect(logged.at(-1)).toEqual({ kind: 'fix-clock', minutes: 90 })
  })

  it('lets only an organizer draw a league', () => {
    expect(setup().command({ op: 'league-draw', actorId: 'a', leagueId: 'other', seed: 1, now: NOW })).toBe('forbidden')
  })

  it('lets only an organizer publish a league', () => {
    expect(setup().publish('a')).toBe('forbidden')
  })

  it('never redraws a published league', () => {
    const league = setup()
    league.publish()
    const fixture = league.game()
    league.start(fixture.key, fixture.aId, fixture.bId!)
    expect(league.command({ op: 'league-draw', actorId: 'owner', leagueId: 'league', seed: 8, now: NOW })).toBe('published')
  })

  it('reminds the players of each unfinished game once before a round’s deadline, and again when it moves', () => {
    const league = setup(['a', 'b', 'c', 'd'])
    league.publish()
    const deadline = NOW * 1000 + LEAGUE_DEADLINE_REMINDER_MS / 2
    league.command({ op: 'league-deadline', actorId: 'owner', round: 1, deadline })
    const withdrawn = league.fixtures().find((fixture) => fixture.round === 1)!
    league.command({ op: 'league-leave', userId: withdrawn.aId })
    const claim = () =>
      JSON.parse(module.claimLeagueDeadlineReminders(league.host.procedure(league.host.operator), {})) as {
        round: number
        recipientIds: string[]
      }[]
    const first = claim()
    const again = claim()
    league.command({ op: 'league-deadline', actorId: 'owner', round: 1, deadline: deadline + 1000 })
    const moved = claim()
    const stillPlaying = ['a', 'b', 'c', 'd'].filter((id) => id !== withdrawn.aId && id !== withdrawn.bId).toSorted()
    expect([first, again, moved].map((reminders) => reminders.map((one) => [one.round, one.recipientIds.toSorted()]))).toEqual([
      [[1, stillPlaying]],
      [],
      [[1, stillPlaying]],
    ])
  })

  it('lets the group’s organizer, and no other outsider, enter a fixture’s score', () => {
    const league = setup(['a', 'b', 'c', 'd'])
    league.publish()
    const { key, aId, bId } = league.game()
    league.start(key, aId, bId!)
    const outsider = ['a', 'b', 'c', 'd'].find((id) => id !== aId && id !== bId)!
    const report = (userId: string) =>
      (
        JSON.parse(
          module.submitBattle(league.host.procedure(league.host.operator), {
            battleId: `battle-${key}`,
            userId,
            expectedSeq: league.host.call(
              league.host.operator,
              (ctx) => Array.from(ctx.db.commands.battleId.filter(`battle-${key}`)).length,
            ),
            body: JSON.stringify({ kind: 'report-result', vp: { [aId]: 70, [bId!]: 55 } }),
            now: BigInt(NOW),
            externalRefusal: '',
          }),
        ) as { result: { outcome: string } }
      ).result.outcome
    expect([report(outsider), report('owner')]).toEqual(['refused', 'appended'])
  })

  it('refuses a fixture battle against someone else', () => {
    const league = setup(['a', 'b', 'c', 'd'])
    league.publish()
    const fixture = league.game()
    const outsider = ['a', 'b', 'c', 'd'].find((id) => id !== fixture.aId && id !== fixture.bId)!
    expect(() => league.start(fixture.key, fixture.aId, outsider)).toThrow('this battle is not an open fixture of the league')
  })
})

describe('hidden-list games', () => {
  function setup() {
    const host = harness()
    const group = (input: Record<string, unknown>) =>
      JSON.parse(module.groupCommand(host.procedure(host.operator), { payload: JSON.stringify({ token: 'group', ...input }) })) as unknown
    group({
      op: 'create',
      id: 'group-id',
      ownerId: 'owner',
      now: NOW,
      name: 'Group',
      description: '',
      visibility: 'private',
      admission: 'approval',
    })
    group({ op: 'join', userId: 'member', now: NOW })
    group({ op: 'moderate', actorId: 'owner', userId: 'member', accept: true })
    const command = (input: Record<string, unknown>) =>
      JSON.parse(module.sealedEventCommand(host.procedure(host.operator), { payload: JSON.stringify(input) })) as unknown
    const create = (ownerId: string, extra: Record<string, unknown> = {}) =>
      command({
        op: 'create-hidden-list-game',
        eventId: 'game-id',
        eventToken: 'game',
        groupToken: 'group',
        ownerId,
        format: '1v1',
        rosterLimit: 2000,
        now: NOW,
        ...extra,
      })
    const game = (input: Record<string, unknown>) => command({ token: 'game', ...input })
    return { ...host, group, create, game }
  }

  it('sends an old link to a group’s token to the group', () => {
    const fixture = setup()
    expect(JSON.parse(module.sealedEventAddress(fixture.procedure(fixture.operator), { token: 'group', eventToken: '' }))).toEqual({
      kind: 'group',
      groupToken: 'group',
    })
  })

  it('sends an old link naming one of a group’s events to that game', () => {
    const fixture = setup()
    fixture.create('owner')
    expect(JSON.parse(module.sealedEventAddress(fixture.procedure(fixture.operator), { token: 'group', eventToken: 'game' }))).toEqual({
      kind: 'hidden-list-game',
      groupToken: 'group',
      token: 'game',
    })
  })

  it('starts only for the group’s organizers', () => {
    expect(setup().create('member')).toBe('forbidden')
  })

  describe('as a league’s sealed lists', () => {
    const startLeague = (fixture: ReturnType<typeof setup>) => fixture.create('owner', { league: { id: 'league', seed: 7 } })
    const record = (fixture: ReturnType<typeof setup>) =>
      JSON.parse(module.groupByToken(fixture.procedure(fixture.operator), { token: 'group' })) as {
        games: unknown[]
        league: { game: { token: string } | null } | null
      }

    it('keeps them on the league rather than among the group’s games', () => {
      const fixture = setup()
      startLeague(fixture)
      const { games, league } = record(fixture)
      expect([games.length, league?.game?.token]).toEqual([0, 'game'])
    })

    it('takes players in by sealing, not by joining', () => {
      const fixture = setup()
      startLeague(fixture)
      expect(fixture.group({ op: 'league-join', userId: 'member', now: NOW })).toBe('seal')
    })

    it('turns away a member joining the lists without sealing', () => {
      const fixture = setup()
      startLeague(fixture)
      expect(fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })).toBe('closed')
    })

    const publishWithStray = (fixture: ReturnType<typeof setup>) => {
      startLeague(fixture)
      const captain = { key: 'captain', entryId: 'captain', name: 'Captain', models: 1, points: 80, warlord: true, group: 'character' }
      const built = { catalogueId: 'catalogue', revision: 'revision', limit: 2000, detachment: null, disposition: null, units: [captain] }
      const players = ['owner', 'member', 'third']
      fixture.call(fixture.operator, (ctx) => {
        for (const [index, userId] of [...players, 'outsider'].entries()) {
          const sealed = userId !== 'outsider'
          if (sealed)
            ctx.db.groupLeaguePlayers.insert({
              key: JSON.stringify(['league', userId]),
              leagueId: 'league',
              userId,
              joinedAt: BigInt(NOW + index),
              withdrawn: false,
            })
          ctx.db.sealedEventEntries.insert({
            key: JSON.stringify(['game-id', userId]),
            eventId: 'game-id',
            userId,
            status: 'accepted',
            joinedAt: BigInt(NOW + index),
            rosterId: sealed ? `${userId}-roster` : undefined,
            rosterName: sealed ? 'Army' : undefined,
            rosterSnapshot: sealed ? JSON.stringify({ name: 'Army', text: 'Army', built }) : undefined,
            submittedAt: sealed ? BigInt(NOW) : undefined,
            requiredLimit: undefined,
            teamId: undefined,
            droppedAt: undefined,
            checkedInAt: undefined,
            squadId: undefined,
            unsealedAt: undefined,
          })
        }
      })
      return fixture.group({ op: 'league-publish', actorId: 'owner', seed: 7, playerIds: players, now: NOW })
    }

    it('publishes past an entry left by someone who never got into the league', () => {
      expect(publishWithStray(setup())).toBe('published')
    })

    it('lets an organizer unseal a running league’s list for its player to replace', () => {
      const fixture = setup()
      publishWithStray(fixture)
      expect(fixture.game({ op: 'unseal', ownerId: 'owner', userId: 'member' })).toBe('unsealed')
    })

    it('starts the next league sealing on the same terms, with everyone sealing again', () => {
      const fixture = setup()
      publishWithStray(fixture)
      // Two players withdrawing leaves nothing to play, so the league is complete.
      fixture.call(fixture.operator, (ctx) => {
        for (const userId of ['member', 'third']) {
          const row = ctx.db.groupLeaguePlayers.key.find(JSON.stringify(['league', userId]))!
          ctx.db.groupLeaguePlayers.key.update({ ...row, withdrawn: true })
        }
      })
      const next = fixture.group({
        op: 'league-next',
        actorId: 'owner',
        leagueId: 'next',
        seed: 1,
        eventId: 'next-game-id',
        eventToken: 'next-game',
        now: NOW,
      })
      const { league } = JSON.parse(module.groupByToken(fixture.procedure(fixture.operator), { token: 'group' })) as {
        league: { players: unknown[]; game: { token: string; rosterLimit: number; revealedAt: number | null } | null }
      }
      expect([next, league.players, league.game]).toEqual([
        'drawn',
        [],
        expect.objectContaining({ token: 'next-game', rosterLimit: 2000, revealedAt: null }),
      ])
    })

    it('refuses a fixture battle that brings its own lists', () => {
      const fixture = setup()
      publishWithStray(fixture)
      const { league } = JSON.parse(module.groupByToken(fixture.procedure(fixture.operator), { token: 'group' })) as {
        league: { fixtures: { key: string; aId: string; bId: string | null }[] }
      }
      const game = league.fixtures.find((candidate) => candidate.bId !== null)!
      expect(() =>
        module.createBattle(fixture.procedure(fixture.operator), {
          payload: JSON.stringify({
            id: 'battle',
            token: 'battle',
            userId: game.aId,
            allyIds: [],
            opponentIds: [game.bId],
            initialCommands: [{ kind: 'set-battle-group', groupId: 'group-id' }],
            now: NOW,
            fixtureKey: game.key,
          }),
        }),
      ).toThrow('this battle is not an open fixture of the league')
    })

    it('publishes only once every player has sealed', () => {
      const fixture = setup()
      startLeague(fixture)
      fixture.call(fixture.operator, (ctx) => {
        for (const userId of ['owner', 'member', 'third'])
          ctx.db.groupLeaguePlayers.insert({
            key: JSON.stringify(['league', userId]),
            leagueId: 'league',
            userId,
            joinedAt: BigInt(NOW),
            withdrawn: false,
          })
      })
      expect(fixture.group({ op: 'league-publish', actorId: 'owner', seed: 7, playerIds: ['owner', 'member', 'third'], now: NOW })).toBe(
        'unsealed',
      )
    })
  })

  it('keeps replaced games in the past even when the replacement is deleted', () => {
    const fixture = setup()
    fixture.create('owner')
    const before = fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })
    fixture.create('owner', { eventId: 'next-id', eventToken: 'next-game' })
    const replaced = fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })
    fixture.game({ token: 'next-game', op: 'delete', ownerId: 'owner' })
    const afterDelete = fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })
    expect([before, replaced, afterDelete]).toEqual(['accepted', 'past', 'past'])
  })

  it('refuses a new battle after midnight even when its request carries an earlier time', () => {
    const fixture = setup()
    const now = Date.parse('2026-10-25T19:00:00Z')
    fixture.at(now / 1000)
    fixture.create('owner', { now, timeZone: 'Asia/Nicosia' })
    const snapshot = JSON.stringify({ name: 'Army', text: '10 Intercessors' })
    fixture.call(fixture.operator, (ctx) => {
      ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('game-id')!, revealedAt: BigInt(now) })
      for (const [index, userId] of ['owner', 'member'].entries())
        ctx.db.sealedEventEntries.insert({
          key: JSON.stringify(['game-id', userId]),
          eventId: 'game-id',
          userId,
          status: 'accepted',
          joinedAt: BigInt(now + index),
          rosterId: undefined,
          rosterName: 'Army',
          rosterSnapshot: snapshot,
          submittedAt: BigInt(now),
          requiredLimit: undefined,
          teamId: undefined,
          droppedAt: undefined,
          checkedInAt: undefined,
          squadId: undefined,
          unsealedAt: undefined,
        })
    })
    const battle = (id: string) =>
      fixture.game({
        op: 'create-battle',
        ownerId: 'owner',
        userId: 'owner',
        id,
        battleToken: id,
        allyIds: [],
        opponentIds: ['member'],
        initialCommands: [],
        now,
        expectedEntries: ['owner', 'member'].map((userId) => ({ userId, snapshot })),
      })
    const before = battle('before')
    fixture.at(Date.parse('2026-10-25T22:00:00Z') / 1000)
    expect([before, battle('after'), fixture.call(fixture.operator, (ctx) => ctx.db.battles.count())]).toEqual([true, 'past', 1n])
  })

  it('refuses Swiss rounds', () => {
    expect(setup().create('owner', { rounds: 3 })).toBe('forbidden')
  })

  it('seats members on their own sides of a team game, one solo player against a pair', () => {
    const fixture = setup()
    fixture.create('owner', { format: '2v1' })
    const sit = (ownerId: string, side: string | null) => fixture.game({ op: 'set-side', ownerId, side, now: NOW })
    expect([sit('owner', 'solo'), sit('member', 'solo'), sit('member', 'pair'), sit('stranger', 'pair')]).toEqual([
      'updated',
      'full',
      'updated',
      'members-only',
    ])
  })

  it('names a private group’s accepted members as the only readers of its game', () => {
    const fixture = setup()
    fixture.create('owner')
    fixture.group({ op: 'join', userId: 'waiting', now: NOW })
    const record = JSON.parse(module.sealedEventByToken(fixture.procedure(fixture.operator), { token: 'game', eventToken: '' })) as {
      privateTo: string[]
    }
    expect(record.privateTo.toSorted()).toEqual(['member', 'owner'])
  })

  it('takes a member the group removes out of the game it is sealing lists for', () => {
    const fixture = setup()
    fixture.create('owner')
    fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })
    fixture.group({ op: 'remove', actorId: 'owner', userId: 'member' })
    expect(fixture.game({ op: 'reveal', ownerId: 'member', now: NOW })).toEqual({ outcome: 'forbidden' })
  })

  /** A solo vs pair game whose pair is the owner and a member, the member's list sealed. */
  function pair() {
    const fixture = setup()
    fixture.create('owner', { format: '2v1' })
    const sit = (ownerId: string, side: string | null) => fixture.game({ op: 'set-side', ownerId, side, now: NOW })
    sit('owner', 'pair')
    sit('member', 'pair')
    const key = JSON.stringify(['game-id', 'member'])
    fixture.call(fixture.operator, (ctx) =>
      ctx.db.sealedEventEntries.key.update({ ...ctx.db.sealedEventEntries.key.find(key)!, rosterSnapshot: '{}' }),
    )
    const sealed = () => fixture.call(fixture.operator, (ctx) => ctx.db.sealedEventEntries.key.find(key)?.rosterSnapshot !== undefined)
    return { ...fixture, sit, sealed }
  }

  it('opens a private group’s sealed list to its members alone', () => {
    const game = pair()
    const read = (readerId: string) =>
      module.sealedEventRosters(game.procedure(game.operator), { token: 'game', userId: 'member', eventToken: '', readerId }) !== 'null'
    expect([read('owner'), read('stranger')]).toEqual([true, false])
  })

  it('holds a member to the side whose sealed list they could read', () => {
    const game = pair()
    expect([
      game.sit('owner', 'solo'),
      game.sit('owner', null),
      game.sit('owner', 'solo'),
      game.sit('owner', 'pair'),
      game.sealed(),
    ]).toEqual(['side-locked', 'updated', 'side-locked', 'updated', true])
  })

  it('holds a member who leaves the group and returns to the side whose sealed list they could read', () => {
    const game = pair()
    game.group({ op: 'join', userId: 'third', now: NOW })
    game.group({ op: 'moderate', actorId: 'owner', userId: 'third', accept: true })
    game.sit('owner', null)
    game.sit('third', 'pair')
    game.group({ op: 'leave', userId: 'third' })
    game.group({ op: 'join', userId: 'third', now: NOW })
    game.group({ op: 'moderate', actorId: 'owner', userId: 'third', accept: true })
    expect([game.sit('third', 'solo'), game.sealed()]).toEqual(['side-locked', true])
  })

  it('releases every held side when the game changes format', () => {
    const game = pair()
    game.sit('owner', null)
    game.sit('member', null)
    game.game({ op: 'update', ownerId: 'owner', rule: { format: '2v2', rosterLimit: 2000 } })
    expect(game.sit('owner', 'team-2')).toBe('updated')
  })

  it('lets a member change side while no ally has sealed', () => {
    const fixture = setup()
    fixture.create('owner', { format: '2v1' })
    const sit = (ownerId: string, side: string) => fixture.game({ op: 'set-side', ownerId, side, now: NOW })
    sit('owner', 'pair')
    sit('member', 'pair')
    expect(sit('owner', 'solo')).toBe('updated')
  })

  it('keeps a member who leaves the group in the record of a game already revealed', () => {
    const game = pair()
    game.call(game.operator, (ctx) => ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('game-id')!, revealedAt: 1n }))
    game.group({ op: 'remove', actorId: 'owner', userId: 'member' })
    expect(game.sealed()).toBe(true)
  })

  it('enters a member who seals a list without joining first', () => {
    const fixture = setup()
    fixture.create('owner')
    module.saveRoster(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        id: 'saved',
        userId: 'member',
        name: 'Group army',
        automaticName: false,
        catalogueId: 'catalogue',
        detachmentId: '[]',
        disposition: null,
        limit: 2000,
        picks: '[]',
        prep: '{"reminders":[]}',
        tags: '[]',
        waivedRules: '[]',
        optionalRules: '[]',
        borrowedDetachmentId: null,
        visibility: 'private',
        source: 'editable',
        now: NOW,
      }),
    })
    const captain = { key: 'captain', entryId: 'captain', name: 'Captain', models: 1, points: 80, warlord: true, group: 'character' }
    const built = { catalogueId: 'catalogue', revision: 'revision', limit: 2000, detachment: null, disposition: null, units: [captain] }
    expect(
      fixture.game({
        op: 'submit',
        ownerId: 'member',
        userId: 'member',
        rosterId: 'saved',
        rosterName: 'Group army',
        rosterLimit: 2000,
        rosterUpdatedAt: NOW,
        snapshot: JSON.stringify({ name: 'Group army', text: 'Group army', built }),
        now: NOW,
      }),
    ).toMatchObject({ outcome: 'sealed' })
  })

  it('lets a member straight in, whatever the group’s own admission', () => {
    const fixture = setup()
    fixture.create('owner')
    expect(fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })).toBe('accepted')
  })

  it('keeps out a player who is not a member', () => {
    const fixture = setup()
    fixture.create('owner')
    expect(fixture.game({ op: 'join', userId: 'stranger', now: NOW, memberLimit: 128 })).toBe('members-only')
  })

  it('lets its organizers add only the group’s members', () => {
    const fixture = setup()
    fixture.create('owner')
    expect(fixture.game({ op: 'add', ownerId: 'owner', userIds: ['stranger'], memberLimit: 128, now: NOW })).toBe('not-members')
  })

  it('takes no tournament details', () => {
    const fixture = setup()
    fixture.create('owner')
    const details = { name: 'Named', description: '', visibility: 'public', admission: 'automatic', playerLimit: null }
    expect(fixture.game({ op: 'update', ownerId: 'owner', details })).toBe('forbidden')
  })

  it('counts its finished battles as group battles for achievements', () => {
    const fixture = setup()
    fixture.create('owner')
    module.createBattle(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        id: 'sealed',
        token: 'sealed-token',
        userId: 'owner',
        allyIds: [],
        opponentIds: ['member'],
        guestNames: [],
        initialCommands: [],
        now: NOW * 1_000,
      }),
    })
    fixture.call(TestAuth.internal(), (ctx) => {
      ctx.db.eventBattles.insert({ battleId: 'sealed', eventId: 'game-id' })
      for (const [seq, body] of [
        { kind: 'begin-battle', firstPlayerId: 'owner' },
        { kind: 'end-battle', reason: 'conceded', concededBy: 'member' },
      ].entries())
        ctx.db.commands.insert({
          key: JSON.stringify(['sealed', seq + 1]),
          battleId: 'sealed',
          seq: seq + 1,
          userId: seq ? 'member' : 'owner',
          at: BigInt(NOW * 1_000),
          body: JSON.stringify(body),
        })
    })
    const facts = JSON.parse(module.achievementFactsByUser(fixture.procedure(fixture.operator), { userId: 'owner' })) as {
      groupBattles: number[]
      groups: { battles: number[] }[]
    }
    expect([facts.groupBattles, facts.groups[0]?.battles]).toEqual([[NOW * 1_000], [NOW * 1_000]])
  })

  it('goes with its group', () => {
    const fixture = setup()
    fixture.create('owner')
    fixture.game({ op: 'join', userId: 'member', now: NOW, memberLimit: 128 })
    fixture.group({ op: 'delete', actorId: 'owner' })
    expect(
      fixture.call(fixture.operator, (ctx) => [
        ctx.db.sealedEvents.count(),
        ctx.db.hiddenListGames.count(),
        ctx.db.sealedEventEntries.count(),
      ]),
    ).toEqual([0n, 0n, 0n])
  })
})

describe('swiss rounds', () => {
  const players = ['a', 'b', 'c', 'd']
  function setup() {
    const host = harness()
    host.call(host.operator, (ctx) => {
      insertTournament(ctx, { format: '1v1', rosterLimit: 2000, revealedAt: 2n, revealedBy: 'organizer', allowances: '[]', rounds: 3 })
      for (const userId of players)
        ctx.db.sealedEventEntries.insert({
          key: JSON.stringify(['event', userId]),
          eventId: 'event',
          userId,
          status: 'accepted',
          joinedAt: 1n,
          rosterId: undefined,
          rosterName: 'Army',
          rosterSnapshot: JSON.stringify({ name: 'Army', text: '10 Intercessors' }),
          submittedAt: 1n,
          requiredLimit: undefined,
          teamId: undefined,
          droppedAt: undefined,
          checkedInAt: undefined,
          squadId: undefined,
          unsealedAt: undefined,
        })
    })
    const command = (input: Record<string, unknown>) =>
      JSON.parse(
        module.sealedEventCommand(host.procedure(host.operator), {
          payload: JSON.stringify({ token: 'sealed-event', eventToken: 'event', ownerId: 'organizer', ...input }),
        }),
      ) as unknown
    const pair = (round: number, pairs: [string, string | null][]) => command({ op: 'pair-round', round, pairs })
    const battle = (userId: string, opponentId: string, pairingKey: string) =>
      command({
        op: 'create-battle',
        ownerId: userId,
        id: `battle-${userId}`,
        battleToken: `battle-token-${userId}`,
        userId,
        allyIds: [],
        opponentIds: [opponentId],
        initialCommands: [],
        now: NOW,
        expectedEntries: [userId, opponentId]
          .toSorted((left, right) => players.indexOf(left) - players.indexOf(right))
          .map((id) => ({ userId: id, snapshot: JSON.stringify({ name: 'Army', text: '10 Intercessors' }) })),
        pairingKey,
      })
    const finish = (battleId: string, firstPlayerId: string) =>
      host.call(TestAuth.internal(), (ctx) => {
        const seq = Array.from(ctx.db.commands.battleId.filter(battleId)).length
        for (const [index, body] of [
          { kind: 'begin-battle', firstPlayerId },
          { kind: 'end-battle', reason: 'conceded', concededBy: firstPlayerId },
        ].entries())
          ctx.db.commands.insert({
            key: JSON.stringify([battleId, seq + index + 1]),
            battleId,
            seq: seq + index + 1,
            userId: firstPlayerId,
            at: BigInt(NOW * 1_000),
            body: JSON.stringify(body),
          })
        return seq + 2
      })
    const submit = (battleId: string, userId: string, expectedSeq: number, body: Record<string, unknown>) =>
      (
        JSON.parse(
          module.submitBattle(host.procedure(host.operator), {
            battleId,
            userId,
            expectedSeq,
            body: JSON.stringify(body),
            now: BigInt(NOW * 1_000),
            externalRefusal: '',
          }),
        ) as { result: { outcome: string } }
      ).result.outcome
    const admin = (userId: string) =>
      host.call(host.operator, (ctx) =>
        ctx.db.tournamentAdmins.insert({
          key: JSON.stringify(['sealed-event', userId]),
          tournamentId: 'sealed-event',
          userId,
          addedAt: 1n,
        }),
      )
    /** Round 1 played to the end on both tables, leaving the sequence of a–b's battle. */
    const playRoundOne = () => {
      pair(1, [
        ['a', 'b'],
        ['c', 'd'],
      ])
      battle('a', 'b', table(1, 1))
      battle('c', 'd', table(1, 2))
      finish('battle-c', 'c')
      return finish('battle-a', 'a')
    }
    const pairRoundTwo = () =>
      pair(2, [
        ['a', 'c'],
        ['b', 'd'],
      ])
    const drop = (ownerId: string, userId: string) => command({ op: 'drop', ownerId, userId, now: NOW })
    return { host, command, pair, battle, submit, admin, playRoundOne, pairRoundTwo, drop }
  }
  const table = (round: number, number: number) => JSON.stringify(['event', round, number])

  it('drops only the players not checked in', () => {
    const { host, pair, command } = setup()
    for (const userId of ['a', 'b', 'c']) command({ op: 'check-in', userId, checkedIn: true, now: NOW })
    const dropped = command({ op: 'drop-no-shows', now: NOW })
    const gone = host.call(host.operator, (ctx) =>
      Array.from(ctx.db.sealedEventEntries.eventId.filter('event'))
        .filter((entry) => entry.droppedAt !== undefined)
        .map((entry) => entry.userId),
    )
    pair(1, [
      ['a', 'b'],
      ['c', null],
    ])
    expect([dropped, gone, command({ op: 'check-in', userId: 'a', checkedIn: false, now: NOW })]).toEqual(['ok', ['d'], 'closed'])
  })

  it('keeps every entrant when check-in changes the confirmed no-show list', () => {
    const { host, command } = setup()
    for (const userId of ['a', 'b', 'c']) command({ op: 'check-in', userId, checkedIn: true, now: NOW })
    command({ op: 'check-in', userId: 'd', checkedIn: true, now: NOW })
    command({ op: 'check-in', userId: 'c', checkedIn: false, now: NOW })
    const result = command({ op: 'drop-no-shows', expectedUserIds: ['d'], now: NOW })
    const dropped = host.call(host.operator, (ctx) =>
      Array.from(ctx.db.sealedEventEntries.eventId.filter('event')).filter(({ droppedAt }) => droppedAt !== undefined),
    )
    expect({ result, dropped }).toEqual({ result: 'stale', dropped: [] })
  })

  it('lets a player check in only themselves', () => {
    const { command } = setup()
    expect(command({ op: 'check-in', ownerId: 'a', userId: 'b', checkedIn: true, now: NOW })).toBe('forbidden')
  })

  it('rejects a seat swap when a player has moved from their confirmed table', () => {
    const { pair, command } = setup()
    pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    command({ op: 'swap-seats', players: ['b', 'c'] })
    expect(command({ op: 'swap-seats', players: ['b', 'd'], expected: { round: 1, tables: [1, 2] } })).toBe('stale')
  })

  it('rejects assigning a Swiss battlefield after the table’s opponents change', () => {
    const { pair, command } = setup()
    pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    command({ op: 'swap-seats', players: ['b', 'c'] })
    expect(
      command({
        op: 'set-battlefield',
        round: 1,
        table: 1,
        expectedPlayers: ['a', 'b'],
        battlefield: { patternId: 'pattern', terrainLayoutId: 'layout' },
      }),
    ).toBe('stale')
  })

  it('swaps two players between unstarted tables and clears their battlefields', () => {
    const { host, pair, command } = setup()
    pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    host.call(host.operator, (ctx) =>
      ctx.db.eventBattlefields.insert({
        key: JSON.stringify(['event', 1, 1]),
        eventId: 'event',
        round: 1,
        table: 1,
        patternId: 'dawn',
        terrainLayoutId: 'layout',
      }),
    )
    const swapped = command({ op: 'swap-seats', players: ['b', 'c'] })
    const [tables, battlefields] = host.call(host.operator, (ctx) => [
      Array.from(ctx.db.roundPairings.eventId.filter('event')).map(({ aId, bId }) => [aId, bId]),
      Array.from(ctx.db.eventBattlefields.eventId.filter('event')).length,
    ])
    expect([swapped, tables, battlefields]).toEqual([
      'swapped',
      [
        ['a', 'c'],
        ['b', 'd'],
      ],
      0,
    ])
  })

  it('refuses to swap a player whose table has started', () => {
    const { pair, battle, command } = setup()
    pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    battle('a', 'b', JSON.stringify(['event', 1, 1]))
    expect(command({ op: 'swap-seats', players: ['b', 'c'] })).toBe('started')
  })

  it('clears the round clock when the next round is paired', () => {
    const { host, pair, command } = setup()
    const endsAt = () => host.call(host.operator, (ctx) => ctx.db.sealedEvents.id.find('event')!.roundEndsAt)
    command({ op: 'set-round-timer', endsAt: NOW })
    const running = endsAt()
    pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    expect([running, endsAt()]).toEqual([BigInt(NOW), undefined])
  })

  it('lets a player reopen a result while its round is the latest', () => {
    const swiss = setup()
    const seq = swiss.playRoundOne()
    expect(swiss.submit('battle-a', 'a', seq, { kind: 'reopen-battle' })).toBe('appended')
  })

  it('refuses a player reopening a result a later round was paired on', () => {
    const swiss = setup()
    const seq = swiss.playRoundOne()
    swiss.pairRoundTwo()
    expect(swiss.submit('battle-a', 'a', seq, { kind: 'reopen-battle' })).toBe('refused')
  })

  it('refuses a player deleting a result a later round was paired on', () => {
    const swiss = setup()
    swiss.playRoundOne()
    const remove = () => module.removeBattle(swiss.host.procedure(swiss.host.operator), { battleId: 'battle-a', userId: 'a' })
    swiss.pairRoundTwo()
    expect(remove()).toBe(false)
  })

  it('lets an organizer who opened a table delete its result after a later round was paired', () => {
    const swiss = setup()
    swiss.playRoundOne()
    swiss.pairRoundTwo()
    swiss.admin('a')
    expect(module.removeBattle(swiss.host.procedure(swiss.host.operator), { battleId: 'battle-a', userId: 'a' })).toBe(true)
  })

  it('refuses a player undoing the end of a result a later round was paired on', () => {
    const swiss = setup()
    const seq = swiss.playRoundOne()
    swiss.pairRoundTwo()
    expect(swiss.submit('battle-a', 'a', seq, { kind: 'undo', target: seq })).toBe('refused')
  })

  it('lets an organizer reopen a result a later round was paired on', () => {
    const swiss = setup()
    swiss.admin('a')
    const seq = swiss.playRoundOne()
    swiss.pairRoundTwo()
    expect(swiss.submit('battle-a', 'a', seq, { kind: 'reopen-battle' })).toBe('appended')
  })

  it('lets an organizer who did not play a table reopen its result, and the fold reopens it', () => {
    const swiss = setup()
    const seq = swiss.playRoundOne()
    swiss.pairRoundTwo()
    expect(swiss.submit('battle-a', 'organizer', seq, { kind: 'reopen-battle' })).toBe('appended')
    // A battle that folded back to playing has nothing to reopen.
    expect(swiss.submit('battle-a', 'organizer', seq + 1, { kind: 'reopen-battle' })).toBe('refused')
  })

  it('refuses an organizer without a seat anything but reopening', () => {
    const swiss = setup()
    const seq = swiss.playRoundOne()
    swiss.pairRoundTwo()
    expect(swiss.submit('battle-a', 'organizer', seq, { kind: 'undo', target: seq })).toBe('refused')
  })

  it('refuses a player reopening a table they did not play', () => {
    const swiss = setup()
    const seq = swiss.playRoundOne()
    expect(swiss.submit('battle-a', 'c', seq, { kind: 'reopen-battle' })).toBe('refused')
  })

  it('seats every sealed entrant at one table', () => {
    expect(setup().pair(1, [['a', 'b']])).toBe('stale')
  })

  it('plays a table only against the paired opponent', () => {
    const swiss = setup()
    swiss.pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    expect(swiss.battle('a', 'c', table(1, 1))).toBe(false)
  })

  it('waits for every table before pairing the next round', () => {
    const swiss = setup()
    swiss.pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    swiss.battle('a', 'b', table(1, 1))
    expect(
      swiss.pair(2, [
        ['a', 'c'],
        ['b', 'd'],
      ]),
    ).toBe('not-ready')
  })

  it('lets a player withdraw only themselves', () => {
    expect(setup().drop('a', 'b')).toBe('forbidden')
  })

  it('pairs the next round without players who dropped mid-round', () => {
    const swiss = setup()
    swiss.pair(1, [
      ['a', 'b'],
      ['c', 'd'],
    ])
    swiss.battle('a', 'b', table(1, 1))
    swiss.drop('b', 'b')
    swiss.drop('organizer', 'd')
    expect(swiss.pair(2, [['a', 'c']])).toBe('paired')
  })
})

describe('team tournaments', () => {
  const captain = { key: 'captain', entryId: 'captain', name: 'Captain', models: 1, points: 80, warlord: true, group: 'character' }
  const teamArmy = {
    name: 'Army',
    text: 'Army',
    built: {
      catalogueId: 'catalogue',
      revision: 'revision',
      limit: 2000,
      detachment: null,
      disposition: null,
      waivedRules: [],
      units: [captain],
    },
  }
  function setup({
    revealed = true,
    squadOf = (userId: string): string | undefined => userId[0]!.toUpperCase(),
    squads = { A: ['a1', 'a2', 'a3'], B: ['b1', 'b2', 'b3'] },
    sealed = (_userId: string): boolean => true,
    sealBy,
  }: {
    revealed?: boolean
    squadOf?: (userId: string) => string | undefined
    squads?: Record<string, string[]>
    sealed?: (userId: string) => boolean
    sealBy?: bigint
  } = {}) {
    const host = harness()
    host.call(host.operator, (ctx) => {
      insertTournament(ctx, {
        format: '1v1',
        rosterLimit: 2000,
        revealedAt: revealed ? 2n : undefined,
        revealedBy: 'organizer',
        allowances: '[]',
        rounds: 2,
        teamSize: 3,
        teamScoring: 'games',
        sealBy,
      })
      for (const id of Object.keys(squads)) ctx.db.eventSquads.insert({ id, eventId: 'event', name: `Team ${id}`, createdAt: 1n })
      for (const userId of Object.values(squads).flat())
        ctx.db.sealedEventEntries.insert({
          key: JSON.stringify(['event', userId]),
          eventId: 'event',
          userId,
          status: 'accepted',
          joinedAt: 1n,
          rosterId: undefined,
          rosterName: 'Army',
          rosterSnapshot: sealed(userId) ? JSON.stringify(teamArmy) : undefined,
          submittedAt: 1n,
          requiredLimit: undefined,
          teamId: undefined,
          droppedAt: undefined,
          checkedInAt: undefined,
          squadId: squadOf(userId),
          unsealedAt: undefined,
        })
    })
    const command = (input: Record<string, unknown>) =>
      JSON.parse(
        module.sealedEventCommand(host.procedure(host.operator), {
          payload: JSON.stringify({ token: 'sealed-event', eventToken: 'event', ownerId: 'organizer', ...input }),
        }),
      ) as unknown
    const pick = (ownerId: string, step: number, userIds: string[], squadId?: string) =>
      command({ op: 'pick-squad', ownerId, round: 1, table: 1, step, userIds, squadId })
    const pairings = () =>
      host.call(host.operator, (ctx) =>
        Array.from(ctx.db.roundPairings.eventId.filter('event'), ({ table, aId, bId }) => [table, aId, bId]),
      )
    const squadOfEntry = (userId: string) =>
      host.call(host.operator, (ctx) => ctx.db.sealedEventEntries.key.find(JSON.stringify(['event', userId]))?.squadId)
    return { command, pick, pairings, squadOfEntry }
  }
  const pairTeams = (command: ReturnType<typeof setup>['command']) => command({ op: 'pair-round', round: 1, pairs: [['A', 'B']] })
  /** Every step of a meeting of three: defenders, attackers, then which attacker each defender plays. */
  const choose = (pick: ReturnType<typeof setup>['pick']) => {
    pick('a1', 0, ['a1'])
    pick('b1', 0, ['b1'])
    pick('a1', 1, ['a2', 'a3'])
    pick('b1', 1, ['b2', 'b3'])
    pick('a1', 2, ['b3'])
    return pick('b1', 2, ['a2'])
  }

  it('refuses a player a team that is already full', () => {
    const { command } = setup({ revealed: false })
    command({ op: 'set-squad', ownerId: 'a1', squad: null, now: NOW })
    command({ op: 'set-squad', ownerId: 'b1', squad: null, now: NOW })
    expect(command({ op: 'set-squad', ownerId: 'b1', squad: { join: 'B' }, now: NOW })).toBe('set')
    expect(command({ op: 'set-squad', ownerId: 'a1', squad: { join: 'B' }, now: NOW })).toBe('full')
  })

  it('waits to reveal until every player is on a full team', () => {
    const { command } = setup({ revealed: false, squadOf: (userId) => (userId === 'b3' ? undefined : userId[0]!.toUpperCase()) })
    expect(command({ op: 'reveal', now: NOW })).toEqual({ outcome: 'not-ready' })
  })

  it('pairs teams, not players, at a team tournament', () => {
    const { command, pairings } = setup()
    expect([pairTeams(command), pairings()]).toEqual(['paired', []])
  })

  it('reveals a step only once both teams have chosen', () => {
    const { command, pick } = setup()
    pairTeams(command)
    expect([pick('a1', 0, ['a1']), pick('b2', 0, ['b1'])]).toEqual(['chosen', expect.objectContaining({ outcome: 'revealed' })])
  })

  it('leaves the picks to the two teams, the organizer included', () => {
    const { command, pick } = setup()
    pairTeams(command)
    expect(pick('organizer', 0, ['a1'])).toBe('forbidden')
  })

  it('seats the games once the last step is revealed', () => {
    const { command, pick, pairings } = setup()
    pairTeams(command)
    choose(pick)
    expect(pairings()).toEqual([
      [1, 'a1', 'b3'],
      [2, 'a2', 'b1'],
      [3, 'a3', 'b2'],
    ])
  })

  it('leaves a team none of whose players sealed by the deadline out of the pairings', () => {
    const { command } = setup({
      revealed: false,
      squads: { A: ['a1', 'a2', 'a3'], B: ['b1', 'b2', 'b3'], C: ['c1', 'c2', 'c3'] },
      sealed: (userId) => !userId.startsWith('c'),
      sealBy: 1n,
    })
    command({ op: 'reveal', now: NOW })
    expect(pairTeams(command)).toBe('paired')
  })

  it('takes a rejected player off their team', () => {
    const { command, squadOfEntry } = setup({ revealed: false })
    command({ op: 'moderate', userId: 'a1', status: 'rejected', memberLimit: 128 })
    expect(squadOfEntry('a1')).toBeUndefined()
  })

  it('refuses a team a name another team has', () => {
    const { command } = setup({ revealed: false, squadOf: (userId) => (userId === 'b3' ? undefined : userId[0]!.toUpperCase()) })
    expect(command({ op: 'set-squad', ownerId: 'b3', squad: { create: { id: 'C', name: 'team a' } }, now: NOW })).toBe('taken')
  })

  it('fixes the teams once the rosters are out', () => {
    const { command } = setup()
    expect(command({ op: 'set-squad', ownerId: 'a1', squad: null, now: NOW })).toBe('closed')
  })

  it('lets an organizer pick for a team that can’t', () => {
    const { command, pick } = setup()
    pairTeams(command)
    expect(pick('organizer', 0, ['a1'], 'A')).toBe('chosen')
  })

  it('reveals a team’s changed pick rather than its first', () => {
    const { command, pick } = setup()
    pairTeams(command)
    pick('a1', 0, ['a1'])
    pick('a2', 0, ['a2'])
    pick('b1', 0, ['b1'])
    // a1 is free to attack only if a2 ended up defending.
    expect(pick('a1', 1, ['a1', 'a3'])).toBe('chosen')
  })

  it('holds the next round until every meeting has seated its games', () => {
    const { command } = setup()
    pairTeams(command)
    expect(command({ op: 'pair-round', round: 2, pairs: [['A', 'B']] })).toBe('not-ready')
  })
})

describe('friends’ sealed rosters', () => {
  const built = { catalogueId: 'catalogue', revision: 'revision', limit: 2000, detachment: null, disposition: null, units: [] }
  const snapshot = JSON.stringify({ name: 'Army', text: 'Army', built })
  function setup() {
    const host = harness()
    module.requestFriend(host.procedure(host.operator), { requesterId: 'viewer', addresseeId: 'friend', now: BigInt(NOW) })
    module.acceptFriend(host.procedure(host.operator), { requesterId: 'viewer', addresseeId: 'friend', now: BigInt(NOW) })
    const enter = (ctx: Ctx, eventId: string) => {
      for (const userId of ['viewer', 'friend'])
        ctx.db.sealedEventEntries.insert({
          key: JSON.stringify([eventId, userId]),
          eventId,
          userId,
          status: 'accepted',
          joinedAt: 1n,
          rosterId: undefined,
          rosterName: 'Army',
          rosterSnapshot: snapshot,
          submittedAt: 1n,
          requiredLimit: undefined,
          teamId: undefined,
          droppedAt: undefined,
          checkedInAt: undefined,
          squadId: undefined,
          unsealedAt: undefined,
        })
    }
    const finish = (battleId: string) =>
      host.call(TestAuth.internal(), (ctx) => {
        for (const [index, body] of [
          { kind: 'begin-battle', firstPlayerId: 'viewer' },
          { kind: 'end-battle', reason: 'conceded', concededBy: 'friend' },
        ].entries())
          ctx.db.commands.insert({
            key: JSON.stringify([battleId, index + 1]),
            battleId,
            seq: index + 1,
            userId: 'viewer',
            at: BigInt(NOW * 1_000),
            body: JSON.stringify(body),
          })
        ctx.db.battleFinishes.battleId.delete(battleId)
      })
    const listed = () =>
      (JSON.parse(module.friendSealedEventRosters(host.procedure(host.operator), { viewerId: 'viewer' })) as { userId: string }[]).map(
        (row) => row.userId,
      )
    return { ...host, enter, finish, listed }
  }

  it('keeps a past hidden-list game’s lists until its last battle ends', () => {
    const fixture = setup()
    const now = Date.parse('2026-10-25T19:00:00Z')
    fixture.at(now / 1000)
    const command = (input: Record<string, unknown>) =>
      JSON.parse(module.sealedEventCommand(fixture.procedure(fixture.operator), { payload: JSON.stringify(input) })) as unknown
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        token: 'group',
        op: 'create',
        id: 'group-id',
        ownerId: 'viewer',
        now,
        name: 'Group',
        description: '',
        visibility: 'private',
        admission: 'automatic',
      }),
    })
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({ token: 'group', op: 'join', userId: 'friend', now }),
    })
    command({
      op: 'create-hidden-list-game',
      eventId: 'game-id',
      eventToken: 'game',
      groupToken: 'group',
      ownerId: 'viewer',
      format: '1v1',
      rosterLimit: 2000,
      now,
      timeZone: 'UTC',
    })
    fixture.call(fixture.operator, (ctx) => {
      ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('game-id')!, revealedAt: BigInt(now) })
      fixture.enter(ctx, 'game-id')
    })
    command({
      token: 'game',
      op: 'create-battle',
      ownerId: 'viewer',
      userId: 'viewer',
      id: 'battle',
      battleToken: 'battle',
      allyIds: [],
      opponentIds: ['friend'],
      initialCommands: [],
      now,
      expectedEntries: ['friend', 'viewer'].map((userId) => ({ userId, snapshot })),
    })
    fixture.at(Date.parse('2026-10-26T09:00:00Z') / 1000)
    const playing = fixture.listed()
    fixture.finish('battle')
    expect([playing, fixture.listed()]).toEqual([['friend'], []])
  })

  it('fixes a hidden-list duel’s battlefield for a battle that has not started, for organizers only', () => {
    const fixture = setup()
    const now = Date.parse('2026-10-25T19:00:00Z')
    fixture.at(now / 1000)
    const command = (input: Record<string, unknown>) =>
      JSON.parse(module.sealedEventCommand(fixture.procedure(fixture.operator), { payload: JSON.stringify(input) })) as unknown
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        token: 'group',
        op: 'create',
        id: 'group-id',
        ownerId: 'viewer',
        now,
        name: 'Group',
        description: '',
        visibility: 'private',
        admission: 'automatic',
      }),
    })
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({ token: 'group', op: 'join', userId: 'friend', now }),
    })
    command({
      op: 'create-hidden-list-game',
      eventId: 'game-id',
      eventToken: 'game',
      groupToken: 'group',
      ownerId: 'viewer',
      format: '1v1',
      rosterLimit: 2000,
      now,
      timeZone: 'UTC',
    })
    fixture.call(fixture.operator, (ctx) => {
      ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('game-id')!, revealedAt: BigInt(now) })
      fixture.enter(ctx, 'game-id')
    })
    command({
      token: 'game',
      op: 'create-battle',
      ownerId: 'viewer',
      userId: 'viewer',
      id: 'battle',
      battleToken: 'battle',
      allyIds: [],
      opponentIds: ['friend'],
      initialCommands: [],
      now,
      expectedEntries: ['friend', 'viewer'].map((userId) => ({ userId, snapshot })),
    })
    const battlefield = { patternId: 'dawn', terrainLayoutId: 'layout' }
    const set = (ownerId: string) => command({ token: 'game', op: 'set-battlefield', ownerId, round: 0, table: 0, battlefield })
    const refused = set('friend')
    const applied = set('viewer')
    const logged = fixture.call(fixture.operator, (ctx) =>
      Array.from(ctx.db.commands.battleId.filter('battle')).map((row) => (JSON.parse(row.body) as { kind: string }).kind),
    )
    expect([refused, applied, logged.at(-1)]).toEqual(['forbidden', 'set', 'fix-battlefield'])
    command({ token: 'game', op: 'unseal', ownerId: 'viewer', userId: 'friend' })
    expect(fixture.call(fixture.operator, (ctx) => Array.from(ctx.db.eventBattlefields.eventId.filter('game-id')).length)).toBe(0)
  })

  it('hands a hidden-list game’s chess clock to its battle still in setup', () => {
    const fixture = setup()
    const now = Date.parse('2026-10-25T19:00:00Z')
    fixture.at(now / 1000)
    const command = (input: Record<string, unknown>) =>
      JSON.parse(module.sealedEventCommand(fixture.procedure(fixture.operator), { payload: JSON.stringify(input) })) as unknown
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        token: 'group',
        op: 'create',
        id: 'group-id',
        ownerId: 'viewer',
        now,
        name: 'Group',
        description: '',
        visibility: 'private',
        admission: 'automatic',
      }),
    })
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({ token: 'group', op: 'join', userId: 'friend', now }),
    })
    command({
      op: 'create-hidden-list-game',
      eventId: 'game-id',
      eventToken: 'game',
      groupToken: 'group',
      ownerId: 'viewer',
      format: '1v1',
      rosterLimit: 2000,
      now,
      timeZone: 'UTC',
    })
    fixture.call(fixture.operator, (ctx) => {
      ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('game-id')!, revealedAt: BigInt(now) })
      fixture.enter(ctx, 'game-id')
    })
    command({
      token: 'game',
      op: 'create-battle',
      ownerId: 'viewer',
      userId: 'viewer',
      id: 'battle',
      battleToken: 'battle',
      allyIds: [],
      opponentIds: ['friend'],
      initialCommands: [],
      now,
      expectedEntries: ['friend', 'viewer'].map((userId) => ({ userId, snapshot })),
    })
    command({ token: 'game', op: 'update', ownerId: 'viewer', clockLimitMinutes: 90 })
    const logged = fixture.call(fixture.operator, (ctx) =>
      Array.from(ctx.db.commands.battleId.filter('battle')).map((row) => JSON.parse(row.body) as unknown),
    )
    expect(logged.at(-1)).toEqual({ kind: 'fix-clock', minutes: 90 })
  })

  it('counts a group game’s players as playing again when the end of their battle is undone', () => {
    const fixture = setup()
    const now = Date.parse('2026-10-25T19:00:00Z')
    fixture.at(now / 1000)
    const command = (input: Record<string, unknown>) =>
      module.sealedEventCommand(fixture.procedure(fixture.operator), { payload: JSON.stringify(input) })
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        token: 'group',
        op: 'create',
        id: 'group-id',
        ownerId: 'viewer',
        now,
        name: 'Group',
        description: '',
        visibility: 'private',
        admission: 'automatic',
      }),
    })
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({ token: 'group', op: 'join', userId: 'friend', now }),
    })
    command({
      op: 'create-hidden-list-game',
      eventId: 'game-id',
      eventToken: 'game',
      groupToken: 'group',
      ownerId: 'viewer',
      format: '1v1',
      rosterLimit: 2000,
      now,
      timeZone: 'UTC',
    })
    fixture.call(fixture.operator, (ctx) => {
      ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find('game-id')!, revealedAt: BigInt(now) })
      fixture.enter(ctx, 'game-id')
    })
    command({
      token: 'game',
      op: 'create-battle',
      ownerId: 'viewer',
      userId: 'viewer',
      id: 'battle',
      battleToken: 'battle',
      allyIds: [],
      opponentIds: ['friend'],
      initialCommands: [],
      now,
      expectedEntries: ['friend', 'viewer'].map((userId) => ({ userId, snapshot })),
    })
    const submit = (expectedSeq: number, body: Record<string, unknown>) =>
      module.submitBattle(fixture.procedure(fixture.operator), {
        battleId: 'battle',
        userId: 'viewer',
        expectedSeq,
        body: JSON.stringify(body),
        now: BigInt(now * 1_000),
        externalRefusal: '',
      })
    const playing = () =>
      (JSON.parse(module.groupByToken(fixture.procedure(fixture.operator), { token: 'group' })) as { games: { playing: string[] }[] })
        .games[0]!.playing.length
    fixture.call(TestAuth.internal(), (ctx) =>
      ctx.db.commands.insert({
        key: JSON.stringify(['battle', 1]),
        battleId: 'battle',
        seq: 1,
        userId: 'viewer',
        at: BigInt(now * 1_000),
        body: JSON.stringify({ kind: 'begin-battle', firstPlayerId: 'viewer' }),
      }),
    )
    const before = playing()
    submit(1, { kind: 'end-battle', reason: 'conceded', concededBy: 'friend' })
    const ended = [playing(), playing()]
    submit(2, { kind: 'undo', target: 2 })
    expect([before, ...ended, playing()]).toEqual([2, 0, 0, 2])
  })

  it('offers only the current hidden-list game when starting a battle', () => {
    const fixture = setup()
    const now = Date.parse('2026-10-25T19:00:00Z')
    fixture.at(now / 1000)
    module.groupCommand(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        token: 'group',
        op: 'create',
        id: 'group-id',
        ownerId: 'viewer',
        now,
        name: 'Group',
        description: '',
        visibility: 'private',
        admission: 'automatic',
      }),
    })
    for (const name of ['older', 'newer']) {
      module.sealedEventCommand(fixture.procedure(fixture.operator), {
        payload: JSON.stringify({
          op: 'create-hidden-list-game',
          eventId: `${name}-id`,
          eventToken: name,
          groupToken: 'group',
          ownerId: 'viewer',
          format: '1v1',
          rosterLimit: 2000,
          now,
          timeZone: 'UTC',
        }),
      })
      fixture.call(fixture.operator, (ctx) => {
        ctx.db.sealedEvents.id.update({ ...ctx.db.sealedEvents.id.find(`${name}-id`)!, revealedAt: BigInt(now) })
        fixture.enter(ctx, `${name}-id`)
      })
    }
    const candidates = JSON.parse(
      module.sealedEventBattleCandidates(fixture.procedure(fixture.operator), { userId: 'viewer', participantIds: ['viewer', 'friend'] }),
    ) as { event: { token: string } }[]
    expect(candidates.map((candidate) => candidate.event.token)).toEqual(['newer'])
  })

  it('drops a Swiss tournament’s lists once its final round has finished', () => {
    const fixture = setup()
    module.createBattle(fixture.procedure(fixture.operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle',
        userId: 'viewer',
        allyIds: [],
        opponentIds: ['friend'],
        initialCommands: [],
        now: NOW,
      }),
    })
    fixture.call(fixture.operator, (ctx) => {
      insertTournament(ctx, { format: '1v1', rosterLimit: 2000, revealedAt: 2n, revealedBy: 'organizer', rounds: 1 })
      fixture.enter(ctx, 'event')
      ctx.db.roundPairings.insert({
        key: 'table',
        eventId: 'event',
        round: 1,
        table: 1,
        aId: 'viewer',
        bId: 'friend',
        battleId: 'battle',
      })
    })
    const playing = fixture.listed()
    fixture.finish('battle')
    expect([playing, fixture.listed()]).toEqual([['friend'], []])
  })
})

describe('saved action acknowledgements', () => {
  const saved = JSON.stringify(JSON.stringify({ rosterVisibility: 'private', battleSize: 1000 }))
  const input = () => ({
    id: '00000000-0000-4000-8000-000000000001',
    owner: 'creator',
    fingerprint: 'a'.repeat(64),
    createdAt: NOW * 1_000,
    name: 'set_player_defaults',
    args: ['creator', 'private', 1000, NOW * 1_000],
    reportApplied: true,
  })

  it('identifies the transaction that applied a saved action', () => {
    const { procedure, operator } = harness()
    expect(JSON.parse(module.syncProduct(procedure(operator), { payload: JSON.stringify(input()) }))).toEqual({
      result: saved,
      applied: true,
    })
  })

  it('does not report a replayed receipt as a newly applied action', () => {
    const { procedure, operator } = harness()
    const data = input()
    module.syncProduct(procedure(operator), { payload: JSON.stringify(data) })
    expect(JSON.parse(module.syncProduct(procedure(operator), { payload: JSON.stringify(data) }))).toEqual({
      result: saved,
      applied: false,
    })
  })

  it('preserves the response existing servers expect', () => {
    const { procedure, operator } = harness()
    const data = { ...input(), reportApplied: undefined }
    const first = module.syncProduct(procedure(operator), { payload: JSON.stringify(data) })
    expect([first, module.syncProduct(procedure(operator), { payload: JSON.stringify(data) })]).toEqual([saved, saved])
  })
})

describe('auth configuration', () => {
  it('refuses to initialize a database with an invalid issuer', () => {
    const test = createModuleTestHarness(spacetime, module)
    Object.assign(env, { AUTH_ISSUER: 'http://praetorium.gg/api/auth', AUTH_AUDIENCE: AUDIENCE, OPERATOR_IDENTITY: '00'.repeat(32) })
    expect(() => test.withReducerTx(TestAuth.internal(), (ctx) => module.init(ctx, {}))).toThrow('Invalid auth configuration')
  })

  it('serves an operator procedure to the configured operator', () => {
    const { operator, procedure } = harness()
    expect(module.operatorHealth(procedure(operator), {})).toBe(true)
  })

  it('refuses an operator procedure to anyone else', () => {
    const { procedure } = harness()
    expect(() => module.operatorHealth(procedure(stranger()), {})).toThrow('Operator required')
  })
})

describe('session access', () => {
  it('records a player session until its token expires', () => {
    const { test, call } = harness()
    call(player('session-1'), (ctx) => module.onConnect(ctx, {}))
    expect(test.db.sessionAccess.subject.find('session-1')).toMatchObject({ userId: 'user-of-session-1', expiresAt: BigInt(NOW + 300) })
  })

  it('refuses a token from another issuer', () => {
    const { call } = harness()
    expect(() => call(player('session-1', { iss: 'https://elsewhere.example/api/auth' }), (ctx) => module.onConnect(ctx, {}))).toThrow(
      'Invalid auth token',
    )
  })

  it('admits a SpacetimeDB guest without a session', () => {
    const { test, call } = harness()
    const claims = { iss: 'https://spacetime.example', sub: 'guest', aud: ['spacetimedb'] }
    const identity = call(signed(claims), (ctx) => ctx.sender.toHexString())
    call(signed({ ...claims, hex_identity: identity }), (ctx) => module.onConnect(ctx, {}))
    expect(test.db.sessionAccess.count()).toBe(0n)
  })

  it('ends access once the expiry timer runs after the token lapsed', () => {
    const { test, call, at } = harness()
    call(player('session-1'), (ctx) => module.onConnect(ctx, {}))
    const timer = test.db.accessExpiry.iter().next().value!
    at(NOW + 300)
    call(TestAuth.internal(), (ctx) => module.expireAccess(ctx, { timer }))
    expect(test.db.sessionAccess.subject.find('session-1')).toBeNull()
  })

  it('keeps access a later token renewed when an earlier expiry timer runs', () => {
    const { test, call, at } = harness()
    call(player('session-1'), (ctx) => module.onConnect(ctx, {}))
    const timer = test.db.accessExpiry.iter().next().value!
    at(NOW + 240)
    call(player('session-1', { accessExpiresAt: NOW + 540, exp: NOW + 540 }), (ctx) => module.onConnect(ctx, {}))
    at(NOW + 300)
    call(TestAuth.internal(), (ctx) => module.expireAccess(ctx, { timer }))
    expect(test.db.sessionAccess.subject.find('session-1')?.expiresAt).toBe(BigInt(NOW + 540))
  })
})

describe('public battle feed', () => {
  const feed = (procedure: ReturnType<typeof harness>['procedure'], operator: TestAuth) =>
    (
      JSON.parse(
        module.battleFeed(procedure(operator), {
          payload: JSON.stringify({
            scope: 'public',
            userId: null,
            viewerId: null,
            withUserId: null,
            hostToken: null,
            eventToken: null,
            since: null,
            before: null,
            limit: 10,
          }),
        }),
      ) as { battles: { battle: { token: string } }[] }
    ).battles.map((battle) => battle.battle.token)
  it('lists a battle whose only other seat is a guest', () => {
    const { operator, procedure } = harness()
    module.createBattle(procedure(operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: 'creator',
        allyIds: [],
        opponentIds: [],
        guestNames: ['Sam'],
        initialCommands: [],
        now: NOW * 1_000,
      }),
    })
    expect(feed(procedure, operator)).toEqual(['battle-token'])
  })

  const HOUR = 3_600
  const create = ({ operator, procedure }: ReturnType<typeof harness>, id: string, at = NOW) =>
    module.createBattle(procedure(operator), {
      payload: JSON.stringify({
        id,
        token: id,
        userId: `${id}-creator`,
        allyIds: [],
        opponentIds: [`${id}-opponent`],
        initialCommands: [],
        now: at * 1_000,
      }),
    })
  const begin = (host: ReturnType<typeof harness>, battleId: string, at: number) =>
    host.call(TestAuth.internal(), (ctx) => {
      const seq = Array.from(ctx.db.commands.battleId.filter(battleId)).length + 1
      const body = { kind: 'begin-battle', firstPlayerId: `${battleId}-creator` }
      ctx.db.commands.insert({
        key: JSON.stringify([battleId, seq]),
        battleId,
        seq,
        userId: `${battleId}-creator`,
        at: BigInt(at * 1_000),
        body: JSON.stringify(body),
      })
      ctx.db.battleActivity.battleId.delete(battleId)
      ctx.db.battleStarts.battleId.delete(battleId)
    })
  const play = ({ operator, procedure }: ReturnType<typeof harness>, battleId: string, at: number) =>
    expect(
      JSON.parse(
        module.submitBattle(procedure(operator), {
          battleId,
          userId: `${battleId}-creator`,
          expectedSeq: 0,
          body: JSON.stringify({ kind: 'set-deployment', patternId: null }),
          now: BigInt(at * 1_000),
          externalRefusal: '',
        }),
      ),
    ).toMatchObject({ result: { outcome: 'appended' } })
  const page = (
    { operator, procedure }: ReturnType<typeof harness>,
    order: 'oldest' | undefined,
    before: { at: number; id: string } | null = null,
  ) =>
    JSON.parse(
      module.battleFeed(procedure(operator), {
        payload: JSON.stringify({
          scope: 'public',
          userId: null,
          viewerId: null,
          withUserId: null,
          hostToken: null,
          eventToken: null,
          since: null,
          before,
          order,
          limit: 2,
        }),
      }),
    ) as { battles: { battle: { token: string } }[]; nextCursor: { at: number; id: string } | null }
  const DAY = 24 * HOUR
  const playedAcrossDays = () => {
    const host = harness()
    create(host, 'first')
    create(host, 'second', NOW + DAY + HOUR)
    create(host, 'third', NOW + 2 * DAY)
    create(host, 'fourth', NOW + 3 * DAY)
    host.at(NOW + 3 * DAY)
    feed(host.procedure, host.operator)
    play(host, 'first', NOW + 4 * DAY)
    return host
  }
  const pages = (host: ReturnType<typeof harness>, order?: 'oldest') => {
    const first = page(host, order)
    const second = page(host, order, first.nextCursor)
    return [first, second].map((read) => read.battles.map((row) => row.battle.token))
  }

  it('pages battles newest first by their play since the last read', () => {
    expect(pages(playedAcrossDays())).toEqual([
      ['first', 'fourth'],
      ['third', 'second'],
    ])
  })

  it('pages battles oldest first by their play since the last read', () => {
    expect(pages(playedAcrossDays(), 'oldest')).toEqual([
      ['second', 'third'],
      ['fourth', 'first'],
    ])
  })

  it('drops a battle left in setup for two days', () => {
    const host = harness()
    create(host, 'abandoned')
    host.at(NOW + 49 * HOUR)
    expect(feed(host.procedure, host.operator)).toEqual([])
  })

  it('keeps a started battle idle as long', () => {
    const host = harness()
    create(host, 'started')
    begin(host, 'started', NOW)
    host.at(NOW + 49 * HOUR)
    expect(feed(host.procedure, host.operator)).toEqual(['started'])
  })

  it("keeps an unstarted battle an event's pairing made", () => {
    const host = harness()
    create(host, 'fixture')
    host.call(TestAuth.internal(), (ctx) => ctx.db.eventBattles.insert({ battleId: 'fixture', eventId: 'league' }))
    host.at(NOW + 49 * HOUR)
    expect(feed(host.procedure, host.operator)).toEqual(['fixture'])
  })

  it('lists the most recently played battle first', () => {
    const host = harness()
    create(host, 'older')
    create(host, 'newer', NOW + HOUR)
    begin(host, 'older', NOW + 2 * HOUR)
    expect(feed(host.procedure, host.operator)).toEqual(['older', 'newer'])
  })
})

describe('friends battle feed', () => {
  it("lists only friends' battles the viewer is not in", () => {
    const { operator, procedure } = harness()
    const create = (id: string, userId: string, opponentId: string) =>
      module.createBattle(procedure(operator), {
        payload: JSON.stringify({ id, token: id, userId, allyIds: [], opponentIds: [opponentId], initialCommands: [], now: NOW * 1_000 }),
      })
    module.requestFriend(procedure(operator), { requesterId: 'viewer', addresseeId: 'friend', now: BigInt(NOW) })
    module.acceptFriend(procedure(operator), { requesterId: 'viewer', addresseeId: 'friend', now: BigInt(NOW) })
    create('friend-game', 'friend', 'stranger')
    create('shared-game', 'friend', 'viewer')
    create('stranger-game', 'stranger', 'other')
    const feed = JSON.parse(
      module.battleFeed(procedure(operator), {
        payload: JSON.stringify({
          scope: 'friends',
          userId: 'viewer',
          viewerId: 'viewer',
          withUserId: null,
          hostToken: null,
          eventToken: null,
          since: null,
          before: null,
          limit: 10,
        }),
      }),
    ) as { battles: { battle: { id: string } }[] }
    expect(feed.battles.map((row) => row.battle.id)).toEqual(['friend-game'])
  })
})

describe('battle changes', () => {
  const create = ({ operator, procedure }: ReturnType<typeof harness>, id: string) =>
    module.createBattle(procedure(operator), {
      payload: JSON.stringify({
        id,
        token: `${id}-token`,
        userId: `${id}-creator`,
        allyIds: [],
        opponentIds: [`${id}-opponent`],
        initialCommands: [],
        now: NOW,
      }),
    })
  const changes = ({ operator, procedure }: ReturnType<typeof harness>, after: number) =>
    JSON.parse(module.battleChanges(procedure(operator), { after: BigInt(after) })) as { cursor: number; battleIds: string[] }

  it('names only the battles changed after a cursor, deleted ones included', () => {
    const host = harness()
    for (const id of ['one', 'two', 'three']) create(host, id)
    const { cursor } = changes(host, 0)
    module.submitBattle(host.procedure(host.operator), {
      battleId: 'one',
      userId: 'one-creator',
      expectedSeq: 0,
      body: JSON.stringify({ kind: 'set-setup-step', step: 1 }),
      now: BigInt(NOW),
      externalRefusal: '',
    })
    host.call(host.operator, (ctx) => module.deleteUserData(ctx, { userId: 'two-creator' }))
    expect(changes(host, cursor).battleIds.toSorted()).toEqual(['one', 'two'])
  })

  it('indexes battles from before the index when read from the start', () => {
    const host = harness()
    create(host, 'old')
    host.call(TestAuth.internal(), (ctx) => ctx.db.battleChanges.battleId.delete('old'))
    expect(changes(host, 0).battleIds).toEqual(['old'])
  })

  it('leaves deleted battles out when read from the start', () => {
    const host = harness()
    for (const id of ['kept', 'gone']) create(host, id)
    host.call(host.operator, (ctx) => module.deleteUserData(ctx, { userId: 'gone-creator' }))
    expect(changes(host, 0).battleIds).toEqual(['kept'])
  })
})

describe('scoring drafts', () => {
  const moment = (phase: string, since: number) => JSON.stringify(['turn', since, 'creator', phase])
  function playing() {
    const host = harness()
    module.createBattle(host.procedure(host.operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: 'creator',
        allyIds: [],
        opponentIds: ['opponent'],
        initialCommands: [],
        now: NOW,
      }),
    })
    host.call(TestAuth.internal(), (ctx) =>
      ctx.db.commands.insert({
        key: JSON.stringify(['battle', 1]),
        battleId: 'battle',
        seq: 1,
        userId: 'creator',
        at: BigInt(NOW),
        body: JSON.stringify({ kind: 'begin-battle', firstPlayerId: 'creator' }),
      }),
    )
    let seq = 1
    // Every step must land, so a refused command or a stale save cannot leave the drafts empty for the wrong reason.
    const submit = (body: Record<string, unknown>) => {
      const { result } = JSON.parse(
        module.submitBattle(host.procedure(host.operator), {
          battleId: 'battle',
          userId: 'creator',
          expectedSeq: seq,
          body: JSON.stringify(body),
          now: BigInt(NOW),
          externalRefusal: '',
        }),
      ) as { result: { outcome: string; seq?: number } }
      expect(result).toEqual({ outcome: 'appended', seq: seq + 1 })
      seq += 1
    }
    const send = (userId: string, phase: string, since: number, answers: Record<string, number[]> = { primary: [1, 0] }) =>
      (
        JSON.parse(
          module.saveScoringDraft(host.procedure(host.operator), {
            battleId: 'battle',
            userId,
            body: JSON.stringify({ moment: moment(phase, since), playerId: 'creator', answers }),
          }),
        ) as { outcome: string }
      ).outcome
    const save = (userId: string, phase: string, since: number, answers?: Record<string, number[]>) =>
      expect(send(userId, phase, since, answers)).toBe('saved')
    const drafts = () =>
      (JSON.parse(module.scoringDrafts(host.procedure(host.operator), { battleId: 'battle' })) as { answers: unknown }[]).map(
        (draft) => draft.answers,
      )
    return { submit, send, save, drafts }
  }

  it('keeps one draft per prompt, holding whatever either phone pressed last', () => {
    const battle = playing()
    battle.save('creator', 'command', 1, { primary: [1, 0] })
    battle.save('opponent', 'command', 1, { primary: [0, 1] })
    expect(battle.drafts()).toEqual([{ primary: [0, 1] }])
  })

  it('keeps the answers through a command that leaves the moment as it was', () => {
    const battle = playing()
    battle.save('creator', 'command', 1)
    battle.submit({ kind: 'pause-clock' })
    expect(battle.drafts()).toHaveLength(1)
  })

  it('keeps the answers when a missed score is recorded for an earlier moment', () => {
    const battle = playing()
    battle.submit({ kind: 'advance', playerId: 'creator' })
    battle.save('opponent', 'movement', 2)
    battle.submit({
      kind: 'score-settlement',
      playerId: 'creator',
      scores: [{ category: 'primary', delta: 1 }],
      missed: { round: 1, phase: 'command', turn: 'creator' },
    })
    expect(battle.drafts()).toHaveLength(1)
  })

  it('drops the answers once the phase they were for ends', () => {
    const battle = playing()
    battle.save('opponent', 'command', 1)
    battle.submit({ kind: 'advance', playerId: 'creator' })
    expect(battle.drafts()).toEqual([])
  })

  it('drops the answers when an undo moves the battle back past their moment', () => {
    const battle = playing()
    battle.submit({ kind: 'advance', playerId: 'creator' })
    battle.save('creator', 'movement', 2)
    battle.submit({ kind: 'undo', target: 2 })
    expect(battle.drafts()).toEqual([])
  })

  it('refuses answers sent for a phase that was undone and played again', () => {
    const battle = playing()
    battle.submit({ kind: 'advance', playerId: 'creator' })
    battle.submit({ kind: 'undo', target: 2 })
    battle.submit({ kind: 'advance', playerId: 'creator' })
    expect([battle.send('creator', 'movement', 2), battle.drafts()]).toEqual(['stale', []])
  })

  it('leaves the stored answers alone when another device sends ones for a moment already left', () => {
    const battle = playing()
    battle.submit({ kind: 'advance', playerId: 'creator' })
    battle.save('creator', 'movement', 2)
    expect([battle.send('opponent', 'command', 1), battle.drafts()]).toEqual(['stale', [{ primary: [1, 0] }]])
  })
})

describe('battle commands', () => {
  const creator = 'creator'
  const create = (procedure: ReturnType<typeof harness>['procedure'], operator: TestAuth, initialCommands: unknown[] = []) =>
    module.createBattle(procedure(operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: creator,
        allyIds: [],
        opponentIds: ['opponent'],
        initialCommands,
        now: NOW,
      }),
    })
  const submit = (
    procedure: ReturnType<typeof harness>['procedure'],
    operator: TestAuth,
    input: {
      userId?: string
      expectedSeq: number
      externalRefusal?: string
      sync?: { operationId: string; fingerprint: string; at: number; reportApplied?: boolean }
    },
  ) =>
    JSON.parse(
      module.submitBattle(procedure(operator), {
        battleId: 'battle',
        userId: input.userId ?? creator,
        expectedSeq: input.expectedSeq,
        body: JSON.stringify({ kind: 'set-setup-step', step: 1, ...(input.sync ? { $sync: input.sync } : {}) }),
        now: BigInt(NOW),
        externalRefusal: input.externalRefusal ?? '',
      }),
    ) as { result: { outcome: string; reason?: string }; applied?: boolean }

  it('reports the atomic application of a synced command only once', () => {
    const { operator, procedure } = harness()
    create(procedure, operator)
    const input = {
      expectedSeq: 0,
      sync: { operationId: '00000000-0000-4000-8000-000000000001', fingerprint: 'a'.repeat(64), at: NOW, reportApplied: true },
    }
    expect([submit(procedure, operator, input).applied, submit(procedure, operator, input).applied]).toEqual([true, false])
  })

  it.each([undefined, { operationId: '00000000-0000-4000-8000-000000000001', fingerprint: 'a'.repeat(64), at: NOW }])(
    'preserves the legacy command response when no applied report is requested (%j)',
    (sync) => {
      const { operator, procedure } = harness()
      create(procedure, operator)
      expect(submit(procedure, operator, { expectedSeq: 0, sync })).not.toHaveProperty('applied')
    },
  )

  it.each([{ expectedSeq: 1 }, { expectedSeq: 0, externalRefusal: 'private refusal details' }])(
    'does not report a new application when a synced command is refused or stale (%j)',
    (input) => {
      const { test, operator, procedure } = harness()
      create(procedure, operator)
      const result = submit(procedure, operator, {
        ...input,
        sync: { operationId: '00000000-0000-4000-8000-000000000001', fingerprint: 'a'.repeat(64), at: NOW, reportApplied: true },
      })
      expect([result.applied, test.db.commands.count()]).toEqual([false, 0n])
    },
  )

  it('appends a command at the expected sequence', () => {
    const { operator, procedure } = harness()
    create(procedure, operator)
    expect(submit(procedure, operator, { expectedSeq: 0 }).result.outcome).toBe('appended')
  })

  it('answers a command built on an older sequence as stale without appending it', () => {
    const { test, operator, procedure } = harness()
    create(procedure, operator)
    submit(procedure, operator, { expectedSeq: 0 })
    expect([submit(procedure, operator, { expectedSeq: 0 }).result.outcome, test.db.commands.count()]).toEqual(['stale', 1n])
  })

  it('refuses a player who is not seated without appending', () => {
    const { test, operator, procedure } = harness()
    create(procedure, operator)
    expect([submit(procedure, operator, { userId: 'outsider', expectedSeq: 0 }).result.outcome, test.db.commands.count()]).toEqual([
      'refused',
      0n,
    ])
  })

  it('records nothing when the web server refuses the command', () => {
    const { test, operator, procedure } = harness()
    create(procedure, operator)
    expect([
      submit(procedure, operator, { expectedSeq: 0, externalRefusal: 'choose a deployment' }).result.outcome,
      test.db.commands.count(),
    ]).toEqual(['refused', 0n])
  })

  it('creates no battle when its first command is refused', () => {
    const { test, operator, procedure } = harness()
    expect(() => create(procedure, operator, [{ kind: 'begin-battle', firstPlayerId: 'stranger' }])).toThrow()
    expect(test.db.battles.count()).toBe(0n)
  })

  it("moves a battle to the top of its player's feed when it takes a command after the feed was read", () => {
    const { operator, procedure } = harness()
    create(procedure, operator)
    module.createBattle(procedure(operator), {
      payload: JSON.stringify({
        id: 'later',
        token: 'later-token',
        userId: creator,
        allyIds: [],
        opponentIds: ['opponent'],
        initialCommands: [],
        now: NOW + 1,
      }),
    })
    const feed = () =>
      (
        JSON.parse(
          module.battleFeed(procedure(operator), {
            payload: JSON.stringify({
              scope: 'user',
              userId: creator,
              viewerId: creator,
              withUserId: null,
              hostToken: null,
              eventToken: null,
              since: null,
              before: null,
              limit: 10,
            }),
          }),
        ) as { battles: { battle: { id: string } }[] }
      ).battles.map((row) => row.battle.id)
    feed()
    module.submitBattle(procedure(operator), {
      battleId: 'battle',
      userId: creator,
      expectedSeq: 0,
      body: JSON.stringify({ kind: 'set-setup-step', step: 1 }),
      now: BigInt(NOW + 2),
      externalRefusal: '',
    })
    expect(feed()).toEqual(['battle', 'later'])
  })
})

describe('guest seats', () => {
  const create = (procedure: ReturnType<typeof harness>['procedure'], operator: TestAuth, seats: Record<string, unknown>) =>
    JSON.parse(
      module.createBattle(procedure(operator), {
        payload: JSON.stringify({
          id: 'battle',
          token: 'battle-token',
          userId: 'host',
          allyIds: [],
          opponentIds: [],
          ...seats,
          now: NOW * 1_000,
        }),
      }),
    ) as { seats: { id: string; side: number; automated: boolean; guestName?: string }[] }
  const publicFeed = (procedure: ReturnType<typeof harness>['procedure'], operator: TestAuth) =>
    (
      JSON.parse(
        module.battleFeed(procedure(operator), {
          payload: JSON.stringify({
            scope: 'public',
            userId: null,
            viewerId: null,
            withUserId: null,
            hostToken: null,
            eventToken: null,
            since: null,
            before: null,
            limit: 10,
          }),
        }),
      ) as { battles: { battle: { id: string } }[] }
    ).battles.map((row) => row.battle.id)

  it('seats a guest the host names, played by the table', () => {
    const { operator, procedure } = harness()
    expect(create(procedure, operator, { guestNames: ['Alex'], initialCommands: [] }).seats[1]).toEqual({
      id: 'guest:battle:0',
      side: 1,
      automated: true,
      guestName: 'Alex',
    })
  })

  it('refuses an account seat that claims a guest seat', () => {
    const { operator, procedure } = harness()
    expect(() => create(procedure, operator, { opponentIds: ['guest:other:0'], initialCommands: [] })).toThrow('Invalid battle seats')
  })

  it('keeps no product revisions for a guest', () => {
    const { test, operator, procedure } = harness()
    create(procedure, operator, { guestNames: ['Alex'], initialCommands: [] })
    expect(Array.from(test.db.productRevisions.userId.filter('guest:battle:0'))).toEqual([])
  })

  it('refuses a friendship with a guest', () => {
    const { operator, procedure } = harness()
    create(procedure, operator, { guestNames: ['Alex'], initialCommands: [] })
    expect(() =>
      module.requestFriend(procedure(operator), { requesterId: 'host', addresseeId: 'guest:battle:0', now: BigInt(NOW) }),
    ).toThrow('Invalid friendship')
  })

  it('lists a guest battle publicly', () => {
    const { operator, procedure } = harness()
    create(procedure, operator, { guestNames: ['Alex'], initialCommands: [] })
    expect(publicFeed(procedure, operator)).toEqual(['battle'])
  })
})

describe('guest devices', () => {
  const GUEST = 'guest:battle:0'
  const setup = () => {
    const h = harness()
    module.createBattle(h.procedure(h.operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: 'host',
        allyIds: [],
        opponentIds: [],
        guestNames: ['Alex'],
        initialCommands: [],
        now: NOW * 1_000,
      }),
    })
    const read = <T>(json: string) => JSON.parse(json) as T
    const invite = (seatId = GUEST, replace = false) => {
      const input = { battleId: 'battle', seatId, invite: replace ? 'renewed' : 'first' }
      const procedure = h.procedure(h.operator)
      return read<string>(replace ? module.replaceGuestInvite(procedure, input) : module.guestInvite(procedure, input))
    }
    const join = (code: string, deviceHash = 'a'.repeat(64)) =>
      read<unknown>(module.joinGuestSeat(h.procedure(h.operator), { invite: code, deviceHash, now: BigInt(NOW * 1_000) }))
    const device = () => read<unknown>(module.guestDevice(h.procedure(h.operator), { seatId: GUEST }))
    const seat = () =>
      read<{ seats: { id: string; automated: boolean }[] }>(
        module.battleForOperator(h.procedure(h.operator), { battleId: 'battle' }),
      ).seats.find((one) => one.id === GUEST)
    const finish = () =>
      h.call(TestAuth.internal(), (ctx) => {
        for (const [seq, body] of [
          { kind: 'begin-battle', firstPlayerId: 'host' },
          { kind: 'end-battle', reason: 'conceded', concededBy: GUEST },
        ].entries())
          ctx.db.commands.insert({
            key: JSON.stringify(['battle', seq + 1]),
            battleId: 'battle',
            seq: seq + 1,
            userId: seq ? GUEST : 'host',
            at: BigInt(NOW * 1_000),
            body: JSON.stringify(body),
          })
      })
    const claim = (deviceHash = 'a'.repeat(64), userId = 'newcomer') =>
      read<unknown>(
        module.claimGuestSeat(h.procedure(h.operator), { battleId: 'battle', seatId: GUEST, userId, deviceHash, now: BigInt(NOW * 1_000) }),
      )
    return { ...h, invite, join, device, seat, finish, claim }
  }

  /** The host's battle as a list reads it, from the stored digest when its key still names the battle. */
  const digest = (h: ReturnType<typeof setup>, revision = 'release') =>
    (
      JSON.parse(
        module.battleFeed(h.procedure(h.operator), {
          payload: JSON.stringify({
            scope: 'user',
            userId: 'host',
            viewerId: null,
            withUserId: null,
            hostToken: null,
            eventToken: null,
            since: null,
            before: null,
            limit: 1,
            digests: revision,
          }),
        }),
      ) as { battles: { digest: BattleDigest }[] }
    ).battles[0]!.digest

  it('folds commands written after a battle was last listed', () => {
    const h = setup()
    digest(h)
    h.finish()
    expect(digest(h).status).toBe('finished')
  })

  it('folds again for a release that did not fold the stored digest', () => {
    const h = setup()
    digest(h)
    h.call(TestAuth.internal(), (ctx) => {
      const stored = ctx.db.battleDigests.battleId.find('battle')!
      ctx.db.battleDigests.battleId.update({ ...stored, digest: JSON.stringify({ ...JSON.parse(stored.digest), round: 9 }) })
    })
    expect(digest(h, 'next-release').round).toBe(0)
  })

  it('keeps one invite per guest seat', () => {
    const { invite } = setup()
    invite()
    expect(invite()).toBe('first')
  })

  it('refuses an invite for a seat that is not a guest', () => {
    const { invite } = setup()
    expect(() => invite('host')).toThrow('Invalid guest seat')
  })

  it('seats the device that opens the invite', () => {
    const { invite, join } = setup()
    expect(join(invite())).toEqual({ battleId: 'battle', token: 'battle-token', seatId: GUEST })
  })

  it('refuses a second device once the guest has joined', () => {
    const { invite, join } = setup()
    const code = invite()
    join(code)
    expect(join(code, 'b'.repeat(64))).toBe('taken')
  })

  it('refuses an invite the host replaced', () => {
    const { invite, join } = setup()
    const code = invite()
    invite(GUEST, true)
    expect(join(code)).toBe('missing')
  })

  it('remembers only the hash of the joined device', () => {
    const { invite, join, device } = setup()
    join(invite())
    expect(device()).toEqual({ battleId: 'battle', token: 'battle-token', deviceHash: 'a'.repeat(64), joinedAt: NOW * 1_000 })
  })

  it('keeps the table playing a guest seat a device joined', () => {
    const { invite, join, seat } = setup()
    join(invite())
    expect(seat()?.automated).toBe(true)
  })

  it('forgets guest devices with their battle', () => {
    const { test, invite, join, operator, procedure } = setup()
    join(invite())
    module.deleteBattleForOperator(procedure(operator), { battleId: 'battle' })
    expect(test.db.guestSeats.count()).toBe(0n)
  })

  it('moves a finished battle onto the account that claims the guest seat', () => {
    const { invite, join, finish, claim, operator, procedure } = setup()
    join(invite())
    finish()
    expect(claim()).toBe('claimed')
    const data = JSON.parse(module.battleForOperator(procedure(operator), { battleId: 'battle' })) as {
      seats: { id: string; guestName?: string }[]
      log: { by: string; command: { concededBy?: string } }[]
    }
    expect([data.seats.map((one) => one.id), data.log.at(-1)?.by, data.log.at(-1)?.command.concededBy, data.seats[1]?.guestName]).toEqual([
      ['host', 'newcomer'],
      'newcomer',
      'newcomer',
      undefined,
    ])
  })

  it('refuses a claim from a device that did not join', () => {
    const { invite, join, finish, claim } = setup()
    join(invite())
    finish()
    expect(claim('b'.repeat(64))).toBe('this device is not playing that seat')
  })

  it('refuses a claim before the battle finishes', () => {
    const { invite, join, claim } = setup()
    join(invite())
    expect(claim()).toBe('finish the battle before adding it to your record')
  })

  it('refuses a claim from the host', () => {
    const { invite, join, finish, claim } = setup()
    join(invite())
    finish()
    expect(claim('a'.repeat(64), 'host')).toBe('you already have a seat in this battle')
  })

  it('credits the host, not the claimant, with recruiting the guest', () => {
    const { invite, join, finish, claim, operator, procedure } = setup()
    join(invite())
    finish()
    claim()
    const recruits = (userId: string) =>
      (JSON.parse(module.achievementFactsByUser(procedure(operator), { userId })) as { recruits: unknown[] }).recruits
    expect([recruits('host'), recruits('newcomer')]).toEqual([[{ userId: 'newcomer', startedAt: NOW * 1_000, at: NOW * 1_000 }], []])
  })

  it('credits nobody with recruiting the opponent of a copied battle', () => {
    const h = harness()
    const link = (playerId: string, userId: string) =>
      module.linkExternalAccount(h.procedure(h.operator), {
        payload: JSON.stringify({ source: 'battlebase', playerId, userId, name: playerId }),
      })
    link('me', 'importer')
    module.createBattle(h.procedure(h.operator), {
      payload: JSON.stringify({
        id: 'copied',
        token: 'copied-token',
        userId: 'importer',
        allyIds: [],
        opponentIds: [],
        guestNames: ['Them'],
        initialCommands: [],
        now: NOW * 1_000,
        imported: { source: 'battlebase', sourceId: 'source', times: [], players: ['me', 'them'] },
      }),
    })
    h.call(TestAuth.internal(), (ctx) => {
      for (const [seq, body] of [
        { kind: 'begin-battle', firstPlayerId: 'importer' },
        { kind: 'end-battle', reason: 'conceded', concededBy: 'importer' },
      ].entries())
        ctx.db.commands.insert({
          key: JSON.stringify(['copied', seq + 1]),
          battleId: 'copied',
          seq: seq + 1,
          userId: 'importer',
          at: BigInt(NOW * 1_000),
          body: JSON.stringify(body),
        })
    })
    link('them', 'opponent')
    const facts = JSON.parse(module.achievementFactsByUser(h.procedure(h.operator), { userId: 'importer' })) as { recruits: unknown[] }
    expect(facts.recruits).toEqual([])
  })

  it('leaves every logged command as it was written when a guest claims', () => {
    const { test, invite, join, finish, claim } = setup()
    join(invite())
    finish()
    const commands = () => Array.from(test.db.commands.battleId.filter('battle'))
    const written = commands()
    claim()
    expect(commands()).toEqual(written)
  })

  it('names the claimant in their battle feed', () => {
    const { invite, join, finish, claim, operator, procedure } = setup()
    join(invite())
    finish()
    claim()
    const feed = JSON.parse(
      module.battleFeed(procedure(operator), {
        payload: JSON.stringify({
          scope: 'user',
          userId: 'newcomer',
          viewerId: 'newcomer',
          withUserId: null,
          hostToken: null,
          eventToken: null,
          since: null,
          before: null,
          limit: 10,
        }),
      }),
    ) as { battles: { log: { by: string; command: { concededBy?: string } }[] }[] }
    expect(feed.battles.map(({ log }) => [log.at(-1)?.by, log.at(-1)?.command.concededBy])).toEqual([['newcomer', 'newcomer']])
  })

  it('lets the claimant act as their account when the battle reopens', () => {
    const { invite, join, finish, claim, operator, procedure } = setup()
    join(invite())
    finish()
    claim()
    const submitted = JSON.parse(
      module.submitBattle(procedure(operator), {
        battleId: 'battle',
        userId: 'newcomer',
        expectedSeq: 2,
        body: JSON.stringify({ kind: 'reopen-battle' }),
        now: BigInt(NOW * 1_000),
        externalRefusal: '',
      }),
    ) as { result: { outcome: string } }
    expect(submitted.result.outcome).toBe('appended')
  })

  describe('realtime', () => {
    const HASH = 'a'.repeat(64)
    const device = (hash = HASH, payload: Record<string, unknown> = {}) =>
      player(`guest-device:${hash}`, { userId: GUEST, tokenType: 'spacetime-guest', ...payload })
    const connected = () => {
      const h = setup()
      h.join(h.invite())
      const auth = device()
      h.call(auth, (ctx) => module.onConnect(ctx, {}))
      return { ...h, auth }
    }
    const otherBattle = (h: ReturnType<typeof harness>) =>
      module.createBattle(h.procedure(h.operator), {
        payload: JSON.stringify({
          id: 'other',
          token: 'other-token',
          userId: 'stranger',
          allyIds: [],
          opponentIds: [],
          guestNames: ['Blake'],
          initialCommands: [],
          now: NOW * 1_000,
        }),
      })

    it('admits the device that holds the guest seat as that seat', () => {
      const { test } = connected()
      expect(test.db.sessionAccess.subject.find(`guest-device:${HASH}`)?.userId).toBe(GUEST)
    })

    it('refuses a device that does not hold the seat', () => {
      const { invite, join, call } = setup()
      join(invite())
      expect(() => call(device('b'.repeat(64)), (ctx) => module.onConnect(ctx, {}))).toThrow('Invalid auth token')
    })

    it('refuses a guest token that names an account', () => {
      const { invite, join, call } = setup()
      join(invite())
      expect(() => call(device(HASH, { userId: 'host' }), (ctx) => module.onConnect(ctx, {}))).toThrow('Invalid auth token')
    })

    it('refuses an account token that names a guest seat', () => {
      const { invite, join, call } = setup()
      join(invite())
      expect(() => call(player(`guest-device:${HASH}`, { userId: GUEST }), (ctx) => module.onConnect(ctx, {}))).toThrow(
        'Invalid auth token',
      )
    })

    it('refuses a guest whose session has lapsed', () => {
      const { invite, join, call, at } = setup()
      join(invite())
      const later = NOW + 31 * 24 * 60 * 60
      at(later)
      expect(() => call(device(HASH, { accessExpiresAt: later + 300, exp: later + 300 }), (ctx) => module.onConnect(ctx, {}))).toThrow(
        'Invalid auth token',
      )
    })

    it('signals the guest when their battle moves', () => {
      const { test, call, auth, finish } = connected()
      call(auth, (ctx) => module.watchBattle(ctx, { battleId: 'battle' }))
      finish()
      expect(module.myBattleSignals(test.viewContext(auth))).toEqual([{ battleId: 'battle', seq: 2 }])
    })

    it('refuses to let a guest watch another battle', () => {
      const h = connected()
      otherBattle(h)
      expect(() => h.call(h.auth, (ctx) => module.watchBattle(ctx, { battleId: 'other' }))).toThrow('Battle unavailable')
    })

    it('gives a guest no account or admin signals', () => {
      const { test, auth } = connected()
      expect([module.myProductSignals(test.viewContext(auth)), module.myAdminSignals(test.viewContext(auth))]).toEqual([[], []])
    })

    it('ends the guest’s realtime session when the host takes the seat back', () => {
      const { test, call, auth, invite } = connected()
      call(auth, (ctx) => module.watchBattle(ctx, { battleId: 'battle' }))
      invite(GUEST, true)
      expect(module.myBattleSignals(test.viewContext(auth))).toEqual([])
    })

    it('ends the guest’s realtime session when they claim the seat', () => {
      const { test, finish, claim } = connected()
      finish()
      claim()
      expect(test.db.sessionAccess.subject.find(`guest-device:${HASH}`)).toBeNull()
    })
  })
})

describe('roster lock', () => {
  const roster = (picks: string) =>
    JSON.stringify({
      id: 'roster',
      userId: 'owner',
      name: 'Finished list',
      automaticName: false,
      catalogueId: 'catalogue-proof',
      detachmentId: '["detachment-proof"]',
      disposition: null,
      limit: 1_000,
      picks,
      prep: null,
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      baseRosterId: null,
      visibility: 'private',
      source: 'editable',
      now: NOW,
    })

  it('stores a save from a server that starts choices on their printed default as it arrives', () => {
    const { test, operator, procedure } = harness()
    const payload = { ...JSON.parse(roster('[{"entryId":"unit-proof"}]')), printedDefaults: true }
    module.saveRoster(procedure(operator), { payload: JSON.stringify(payload) })
    expect(test.db.rosters.id.find('roster')).toMatchObject({ picks: '[{"entryId":"unit-proof"}]', printedDefaults: true })
  })

  it('keeps the cheapest choices of a save from an older server', () => {
    const { test, operator, procedure } = harness()
    module.saveRoster(procedure(operator), { payload: roster('[{"entryId":"unit-proof"}]') })
    expect(test.db.rosters.id.find('roster')).toMatchObject({ picks: '[{"entryId":"unit-proof","floor":true}]', printedDefaults: true })
  })

  it('refuses a content save to a locked roster and keeps its picks', () => {
    const { test, operator, procedure } = harness()
    module.saveRoster(procedure(operator), { payload: roster('[{"entryId":"unit-proof"}]') })
    module.setRosterLocked(procedure(operator), { id: 'roster', userId: 'owner', locked: true, now: BigInt(NOW + 1) })
    expect([module.saveRoster(procedure(operator), { payload: roster('[]') }), test.db.rosters.id.find('roster')?.picks]).toEqual([
      'locked',
      '[{"entryId":"unit-proof","floor":true}]',
    ])
  })
})

describe('changing several rosters together', () => {
  const save = (setup: ReturnType<typeof harness>, id: string, userId = 'owner') =>
    module.saveRoster(setup.procedure(setup.operator), {
      payload: JSON.stringify({
        id,
        userId,
        name: id,
        automaticName: false,
        catalogueId: 'catalogue-proof',
        detachmentId: null,
        disposition: null,
        limit: 1_000,
        picks: '[]',
        prep: null,
        tags: '[]',
        waivedRules: '[]',
        optionalRules: '[]',
        borrowedDetachmentId: null,
        baseRosterId: null,
        visibility: 'private',
        source: 'editable',
        now: NOW,
      }),
    })
  const change = (setup: ReturnType<typeof harness>, ids: string[], action: string) =>
    module.changeRosters(setup.procedure(setup.operator), { ids, userId: 'owner', action, now: BigInt(NOW + 1) })
  const rows = (setup: ReturnType<typeof harness>) => Array.from(setup.test.db.rosters.iter()).sort((a, b) => a.id.localeCompare(b.id))

  it('archives every roster in the batch', () => {
    const setup = harness()
    save(setup, 'first')
    save(setup, 'second')
    change(setup, ['first', 'second'], 'archive')
    expect(rows(setup).map((row) => row.archived)).toEqual([true, true])
  })

  it('deletes every roster in the batch', () => {
    const setup = harness()
    save(setup, 'first')
    save(setup, 'second')
    change(setup, ['first', 'second'], 'delete')
    expect(rows(setup)).toEqual([])
  })

  it('deletes none of the batch when one roster belongs to someone else', () => {
    const setup = harness()
    save(setup, 'first')
    save(setup, 'theirs', 'other')
    change(setup, ['first', 'theirs'], 'delete')
    expect(rows(setup).map((row) => row.id)).toEqual(['first', 'theirs'])
  })

  it('changes no visibility in the batch when one roster belongs to someone else', () => {
    const setup = harness()
    save(setup, 'first')
    save(setup, 'theirs', 'other')
    change(setup, ['first', 'theirs'], 'unlisted')
    expect(rows(setup).map((row) => row.visibility)).toEqual(['private', 'private'])
  })
})

describe('saved unit loadouts', () => {
  const loadout = (id: string, userId = 'owner', pick: object = { entryId: 'captain', choices: { pistol: 'plasma' } }) => ({
    id,
    userId,
    payload: JSON.stringify({ name: 'Plasma Captain', catalogueId: 'sm', pick }),
    at: BigInt(NOW),
  })
  const saved = (setup: ReturnType<typeof harness>, userId = 'owner') =>
    JSON.parse(module.unitLoadoutsByUser(setup.procedure(setup.operator), { userId })) as { id: string; name: string }[]

  it('lists a saved loadout to its owner', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    expect(saved(setup).map((row) => row.id)).toEqual(['one'])
  })

  it('lists nothing of another player’s loadouts', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    expect(saved(setup, 'other')).toEqual([])
  })

  it('refuses a caller other than the operator', () => {
    const setup = harness()
    expect(() => module.saveUnitLoadout(setup.procedure(stranger()), loadout('one'))).toThrow('Operator required')
  })

  it('refuses a loadout carrying a private note', () => {
    const setup = harness()
    expect(() =>
      module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one', 'owner', { entryId: 'captain', note: 'secret' })),
    ).toThrow('Invalid loadout')
  })

  it('lists a loadout’s joined units back to its owner', () => {
    const setup = harness()
    const joined = [{ entryId: 'lieutenant', attachedTo: 0 }]
    module.saveUnitLoadout(setup.procedure(setup.operator), {
      ...loadout('one'),
      payload: JSON.stringify({ name: 'Command', catalogueId: 'sm', pick: { entryId: 'intercessors' }, joined }),
    })
    expect(saved(setup)).toMatchObject([{ joined }])
  })

  it('refuses another loadout once the library is full', () => {
    const setup = harness()
    for (let index = 0; index < UNIT_LOADOUTS_MAX; index++) module.saveUnitLoadout(setup.procedure(setup.operator), loadout(`l-${index}`))
    expect(module.saveUnitLoadout(setup.procedure(setup.operator), loadout('extra'))).toBe('full')
  })

  it('keeps a retried save once', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    expect(saved(setup)).toHaveLength(1)
  })

  it('refuses a save over another player’s loadout ID', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    expect(module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one', 'other'))).toBe('refused')
  })

  it('leaves another player’s loadout when asked to delete it', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    module.deleteUnitLoadout(setup.procedure(setup.operator), { id: 'one', userId: 'other' })
    expect(saved(setup)).toHaveLength(1)
  })

  it('deletes a loadout for its owner', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    module.deleteUnitLoadout(setup.procedure(setup.operator), { id: 'one', userId: 'owner' })
    expect(saved(setup)).toEqual([])
  })

  it('renames a loadout for its owner, keeping its pick and creation time', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    module.renameUnitLoadout(setup.procedure(setup.operator), { id: 'one', userId: 'owner', name: '  Melta Captain  ' })
    expect(saved(setup)).toEqual([
      { id: 'one', name: 'Melta Captain', catalogueId: 'sm', pick: { entryId: 'captain', choices: { pistol: 'plasma' } }, createdAt: NOW },
    ])
  })

  it('leaves another player’s loadout when asked to rename it', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    module.renameUnitLoadout(setup.procedure(setup.operator), { id: 'one', userId: 'other', name: 'Taken' })
    expect(saved(setup)).toMatchObject([{ name: 'Plasma Captain' }])
  })

  it.each(['   ', 'x'.repeat(UNIT_LOADOUT_NAME_MAX_LENGTH + 1)])('refuses a rename to an invalid name', (name) => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    expect(() => module.renameUnitLoadout(setup.procedure(setup.operator), { id: 'one', userId: 'owner', name })).toThrow('Invalid loadout')
  })

  it('deletes loadouts with the account', () => {
    const setup = harness()
    module.saveUnitLoadout(setup.procedure(setup.operator), loadout('one'))
    setup.call(setup.operator, (ctx) => module.deleteUserData(ctx, { userId: 'owner' }))
    expect(setup.test.db.unitLoadouts.id.find('one')).toBeNull()
  })
})

describe('ability reminders', () => {
  const timings = (turn: string) => [{ moment: 'turn-start', phase: null, turn }]
  const reminder = (key = 'datasheet:lightning', turn = 'your-turn') => ({
    key,
    ability: 'Living Lightning',
    description: '',
    timings: timings(turn),
  })
  const save = (setup: ReturnType<typeof harness>, value: object = reminder(), userId = 'owner', at = NOW) =>
    JSON.parse(
      module.saveAbilityReminder(setup.procedure(setup.operator), { userId, payload: JSON.stringify(value), at: BigInt(at) }),
    ) as string
  const listed = (setup: ReturnType<typeof harness>, userId = 'owner') =>
    JSON.parse(module.abilityRemindersByUser(setup.procedure(setup.operator), { userId })) as ReturnType<typeof reminder>[]
  const rosterRow = (id: string, updatedAt: number, reminders: object[]) =>
    JSON.stringify({
      id,
      userId: 'owner',
      name: id,
      automaticName: false,
      catalogueId: 'catalogue-proof',
      detachmentId: '[]',
      disposition: null,
      limit: 1_000,
      picks: '[]',
      prep: JSON.stringify({ stratagems: [], secondaries: [], reminders, remindersEnabled: true }),
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      baseRosterId: null,
      visibility: 'private',
      source: 'editable',
      now: updatedAt,
    })
  const unitAlert = (index: number, turn = 'your-turn') => ({
    ...reminder(`datasheet:lightning:${index}`, turn),
    unit: { index, name: 'Plasmancer' },
  })

  it('lists a saved alert to its owner', () => {
    const setup = harness()
    save(setup)
    expect(listed(setup)).toEqual([reminder()])
  })

  it('lists nothing of another player’s alerts', () => {
    const setup = harness()
    save(setup)
    expect(listed(setup, 'other')).toEqual([])
  })

  it('refuses a caller other than the operator', () => {
    const setup = harness()
    expect(() =>
      module.saveAbilityReminder(setup.procedure(stranger()), { userId: 'owner', payload: JSON.stringify(reminder()), at: 1n }),
    ).toThrow('Operator required')
  })

  it('refuses an alert tied to one unit', () => {
    const setup = harness()
    expect(() => save(setup, unitAlert(0))).toThrow('Invalid reminder')
  })

  it('replaces the timings of an ability already set', () => {
    const setup = harness()
    save(setup)
    save(setup, reminder('datasheet:lightning', 'opponent-turn'))
    expect(listed(setup)).toEqual([reminder('datasheet:lightning', 'opponent-turn')])
  })

  it('refuses another ability once the limit is reached', () => {
    const setup = harness()
    for (let index = 0; index < ABILITY_REMINDERS_MAX; index++) save(setup, reminder(`datasheet:${index}`))
    expect(save(setup, reminder('datasheet:extra'))).toBe('full')
  })

  it('deletes an alert for its owner', () => {
    const setup = harness()
    save(setup)
    setup.call(setup.operator, (ctx) => module.deleteAbilityReminder(ctx, { userId: 'owner', key: 'datasheet:lightning' }))
    expect(listed(setup)).toEqual([])
  })

  it('deletes alerts with the account', () => {
    const setup = harness()
    save(setup)
    setup.call(setup.operator, (ctx) => module.deleteUserData(ctx, { userId: 'owner' }))
    expect(setup.test.db.abilityReminders.count()).toBe(0n)
  })

  it('moves an older build’s roster alerts to the account', () => {
    const setup = harness()
    module.saveRoster(setup.procedure(setup.operator), { payload: rosterRow('roster', NOW, [unitAlert(2)]) })
    expect(listed(setup)).toEqual([reminder()])
  })

  it('keeps no alerts in a saved roster', () => {
    const setup = harness()
    module.saveRoster(setup.procedure(setup.operator), { payload: rosterRow('roster', NOW, [unitAlert(2)]) })
    expect(JSON.parse(setup.test.db.rosters.id.find('roster')!.prep!)).not.toHaveProperty('reminders')
  })

  it('keeps an account alert set after the roster was saved', () => {
    const setup = harness()
    save(setup, reminder('datasheet:lightning', 'opponent-turn'), 'owner', NOW + 10)
    module.saveRoster(setup.procedure(setup.operator), { payload: rosterRow('roster', NOW, [unitAlert(2)]) })
    expect(listed(setup)).toEqual([reminder('datasheet:lightning', 'opponent-turn')])
  })

  it('lets a player at the limit change an alert they hold', () => {
    const setup = harness()
    for (let index = 0; index < ABILITY_REMINDERS_MAX; index++) save(setup, reminder(`datasheet:${index}`))
    expect(save(setup, reminder('datasheet:0', 'opponent-turn'))).toBe('saved')
  })

  it('never lets a saved roster replace an alert the account holds', () => {
    const setup = harness()
    save(setup, reminder('datasheet:lightning', 'opponent-turn'), 'owner', NOW - 10)
    module.saveRoster(setup.procedure(setup.operator), { payload: rosterRow('roster', NOW, [unitAlert(2)]) })
    expect(listed(setup)).toEqual([reminder('datasheet:lightning', 'opponent-turn')])
  })

  it('keeps a roster’s alerts the full account could not take', () => {
    const setup = harness()
    for (let index = 0; index < ABILITY_REMINDERS_MAX; index++) save(setup, reminder(`datasheet:${index}`))
    module.saveRoster(setup.procedure(setup.operator), { payload: rosterRow('roster', NOW, [unitAlert(2)]) })
    expect(JSON.parse(setup.test.db.rosters.id.find('roster')!.prep!).reminders).toEqual([unitAlert(2)])
  })

  const stored = (setup: ReturnType<typeof harness>, rosters: readonly (readonly [string, bigint, string])[]) =>
    setup.call(setup.operator, (ctx) => {
      for (const [id, updatedAt, turn] of rosters)
        ctx.db.rosters.insert({
          ...JSON.parse(rosterRow(id, 0, [unitAlert(0, turn)])),
          createdAt: 1n,
          updatedAt,
          detachmentId: '[]',
          disposition: undefined,
          borrowedDetachmentId: undefined,
          automaticName: false,
          locked: false,
          archived: false,
          baseRosterId: undefined,
          copiedFromRosterId: undefined,
          pointsBudget: undefined,
        })
    })

  it('migrates stored rosters, keeping the most recently saved timings', () => {
    const setup = harness()
    stored(setup, [
      ['newer', 9n, 'opponent-turn'],
      ['older', 3n, 'your-turn'],
    ])
    module.migrateProductData(setup.procedure(setup.operator), { table: 'rosters', keys: ['newer', 'older'] })
    expect(listed(setup).map((row) => row.timings)).toEqual([timings('opponent-turn')])
  })

  describe('alerts on upgrades once listed as wargear', () => {
    const old = { ...reminder('wargear:memento'), ability: 'Memento Moritoi (Upgrade)' }
    const migrate = (setup: ReturnType<typeof harness>) =>
      module.migrateProductData(setup.procedure(setup.operator), { table: 'ability_reminders', keys: [JSON.stringify(['owner', old.key])] })

    it('moves one to its current key', () => {
      const setup = harness()
      save(setup, old)
      migrate(setup)
      expect(listed(setup)).toEqual([{ ...old, key: 'upgrade:memento', ability: 'Memento Moritoi' }])
    })

    it('keeps the alert already set again under the current key', () => {
      const setup = harness()
      const newer = reminder('upgrade:memento', 'opponent-turn')
      save(setup, old)
      save(setup, newer)
      migrate(setup)
      expect(listed(setup)).toEqual([newer])
    })
  })

  it('migrates a roster saved at the same time without replacing the alert it found', () => {
    const setup = harness()
    stored(setup, [
      ['first', 5n, 'opponent-turn'],
      ['second', 5n, 'your-turn'],
    ])
    module.migrateProductData(setup.procedure(setup.operator), { table: 'rosters', keys: ['first', 'second'] })
    expect(listed(setup).map((row) => row.timings)).toEqual([timings('opponent-turn')])
  })
})

describe('collection counts', () => {
  const key = JSON.stringify(['owner', 'warriors'])
  const owned = (models: number, built: number, painted: number) => {
    const setup = harness()
    setup.call(setup.operator, (ctx) => module.setCollectionModels(ctx, { userId: 'owner', entryId: 'warriors', models, at: BigInt(NOW) }))
    setup.call(setup.operator, (ctx) => module.setCollectionProgress(ctx, { userId: 'owner', entryId: 'warriors', built, painted }))
    return setup
  }
  const row = ({ test }: ReturnType<typeof harness>) => {
    const found = test.db.collection.key.find(key)
    return { models: found?.models, built: found?.built, painted: found?.painted }
  }
  const imported = (setup: ReturnType<typeof harness>, rows: unknown[], replace = false) =>
    JSON.parse(
      module.importCollection(setup.procedure(setup.operator), { userId: 'owner', rows: JSON.stringify(rows), replace, at: BigInt(NOW) }),
    ) as unknown

  it('keeps built and painted counts', () => {
    expect(row(owned(10, 6, 2))).toEqual({ models: 10, built: 6, painted: 2 })
  })

  it('lowers built and painted counts above what is owned', () => {
    expect(row(owned(10, 20, 15))).toEqual({ models: 10, built: 10, painted: 10 })
  })

  it('lowers built and painted counts when fewer models are owned', () => {
    const setup = owned(10, 8, 5)
    setup.call(setup.operator, (ctx) =>
      module.setCollectionModels(ctx, { userId: 'owner', entryId: 'warriors', models: 4, at: BigInt(NOW) }),
    )
    expect(row(setup)).toEqual({ models: 4, built: 4, painted: 4 })
  })

  it('refuses progress for a datasheet that is not in the collection', () => {
    const { call, operator } = harness()
    expect(() =>
      call(operator, (ctx) => module.setCollectionProgress(ctx, { userId: 'owner', entryId: 'warriors', built: 1, painted: 0 })),
    ).toThrow('Add this datasheet')
  })

  it('removes a wish set to zero', () => {
    const { test, call, operator } = harness()
    call(operator, (ctx) => module.setCollectionWanted(ctx, { userId: 'owner', entryId: 'warriors', wanted: 5, at: BigInt(NOW) }))
    call(operator, (ctx) => module.setCollectionWanted(ctx, { userId: 'owner', entryId: 'warriors', wanted: 0, at: BigInt(NOW) }))
    expect(test.db.collectionWishes.key.find(key)).toBeNull()
  })

  it('imports a datasheet the collection lacks', () => {
    const setup = harness()
    imported(setup, [{ entryId: 'warriors', models: 10, built: 4, painted: 1, wanted: 0 }])
    expect(row(setup)).toEqual({ models: 10, built: 4, painted: 1 })
  })

  it('keeps saved counts an import differs from', () => {
    const setup = owned(10, 6, 2)
    expect([imported(setup, [{ entryId: 'warriors', models: 20, built: 0, painted: 0, wanted: 3 }]), row(setup)]).toEqual([
      { added: 1, replaced: 0, kept: 1 },
      { models: 10, built: 6, painted: 2 },
    ])
  })

  it('adds a wish beside identical owned counts without keeping anything', () => {
    const setup = owned(10, 6, 2)
    expect(imported(setup, [{ entryId: 'warriors', models: 10, built: 6, painted: 2, wanted: 3 }])).toEqual({
      added: 1,
      replaced: 0,
      kept: 0,
    })
  })

  it('replaces saved counts when asked', () => {
    const setup = owned(10, 6, 2)
    imported(setup, [{ entryId: 'warriors', models: 20, built: 0, painted: 0, wanted: 0 }], true)
    expect(row(setup)).toEqual({ models: 20, built: 0, painted: 0 })
  })

  it('refuses an import that lists a datasheet twice', () => {
    const setup = harness()
    const rows = [{ entryId: 'warriors', models: 1, built: 0, painted: 0, wanted: 0 }]
    expect(() => imported(setup, [...rows, ...rows])).toThrow()
  })

  const linked = (setup: ReturnType<typeof harness>, countsAs: string[]) =>
    setup.call(setup.operator, (ctx) => module.setCollectionCountsAs(ctx, { userId: 'owner', entryId: 'warriors', countsAs }))
  const links = ({ test }: ReturnType<typeof harness>) => test.db.collection.key.find(key)?.countsAs

  it('saves what the models also count as without repeats or the datasheet itself', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['immortals', 'warriors', 'deathmarks', 'immortals'])
    expect(links(setup)).toEqual(['deathmarks', 'immortals'])
  })

  it('clears links set to none', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['immortals'])
    linked(setup, [])
    expect(links(setup)).toBeUndefined()
  })

  it('refuses links for a datasheet that is not in the collection', () => {
    expect(() => linked(harness(), ['immortals'])).toThrow('Add this datasheet')
  })

  it('refuses more links than a datasheet holds', () => {
    expect(() =>
      linked(
        owned(2, 0, 0),
        Array.from({ length: 33 }, (_, index) => `sheet-${index}`),
      ),
    ).toThrow()
  })

  it('keeps links when the count changes', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['immortals'])
    setup.call(setup.operator, (ctx) =>
      module.setCollectionModels(ctx, { userId: 'owner', entryId: 'warriors', models: 3, at: BigInt(NOW) }),
    )
    expect(links(setup)).toEqual(['immortals'])
  })

  it('imports links with a new datasheet', () => {
    const setup = harness()
    imported(setup, [{ entryId: 'warriors', models: 2, built: 0, painted: 0, wanted: 0, countsAs: ['immortals'] }])
    expect(links(setup)).toEqual(['immortals'])
  })

  it('adds imported links to a datasheet without any', () => {
    const setup = owned(2, 0, 0)
    expect([
      imported(setup, [{ entryId: 'warriors', models: 2, built: 0, painted: 0, wanted: 0, countsAs: ['immortals'] }]),
      links(setup),
    ]).toEqual([{ added: 1, replaced: 0, kept: 0 }, ['immortals']])
  })

  it('keeps saved links an import differs from', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['deathmarks'])
    expect([
      imported(setup, [{ entryId: 'warriors', models: 2, built: 0, painted: 0, wanted: 0, countsAs: ['immortals'] }]),
      links(setup),
    ]).toEqual([{ added: 0, replaced: 0, kept: 1 }, ['deathmarks']])
  })

  const PHOTO = '00000000-0000-4000-8000-000000000001'
  const photoAs = (setup: ReturnType<typeof harness>, shows: string) =>
    setup.call(setup.operator, (ctx) =>
      module.setCollectionPhotoAs(ctx, { userId: 'owner', entryId: 'warriors', shows, photoId: PHOTO, at: BigInt(NOW) }),
    )

  it('files a photo under a datasheet the models count as', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['immortals'])
    photoAs(setup, 'immortals')
    expect(
      JSON.parse(module.datasheetPhotos(setup.procedure(setup.operator), { entryId: 'immortals', viewerId: undefined, limit: 10 })),
    ).toMatchObject([{ photoId: PHOTO }])
  })

  it('keeps a variant photo with the row it belongs to', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['immortals'])
    photoAs(setup, 'immortals')
    expect(JSON.parse(module.collectionByUser(setup.procedure(setup.operator), { userId: 'owner' }))).toMatchObject([
      { entryId: 'warriors', photoIds: [PHOTO], photoShows: { [PHOTO]: 'immortals' } },
    ])
  })

  it('refuses a photo of a datasheet the models do not count as', () => {
    expect(() => photoAs(owned(2, 0, 0), 'immortals')).toThrow('Choose a datasheet')
  })

  it('replaces saved links when asked', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['deathmarks'])
    imported(setup, [{ entryId: 'warriors', models: 2, built: 0, painted: 0, wanted: 0, countsAs: ['immortals'] }], true)
    expect(links(setup)).toEqual(['immortals'])
  })

  it('keeps saved links when an import lists none', () => {
    const setup = owned(2, 0, 0)
    linked(setup, ['deathmarks'])
    imported(setup, [{ entryId: 'warriors', models: 4, built: 0, painted: 0, wanted: 0 }], true)
    expect(links(setup)).toEqual(['deathmarks'])
  })

  it('deletes wishes with the account', () => {
    const { test, call, operator } = harness()
    call(operator, (ctx) => module.setCollectionWanted(ctx, { userId: 'owner', entryId: 'warriors', wanted: 5, at: BigInt(NOW) }))
    call(operator, (ctx) => module.deleteUserData(ctx, { userId: 'owner' }))
    expect(test.db.collectionWishes.key.find(key)).toBeNull()
  })
})

describe('roster discovery', () => {
  const save = (procedure: ReturnType<typeof harness>['procedure'], operator: TestAuth, id: string, userId: string) =>
    module.saveRoster(procedure(operator), {
      payload: JSON.stringify({
        id,
        userId,
        name: id,
        automaticName: false,
        catalogueId: 'catalogue-proof',
        detachmentId: '["detachment-proof"]',
        disposition: null,
        limit: 1_000,
        picks: '[]',
        prep: null,
        tags: '[]',
        waivedRules: '[]',
        optionalRules: '[]',
        borrowedDetachmentId: null,
        baseRosterId: null,
        visibility: 'public',
        source: 'editable',
        now: NOW,
      }),
    })
  const friendsPage = (procedure: ReturnType<typeof harness>['procedure'], operator: TestAuth) =>
    (
      JSON.parse(
        module.discoverRosters(procedure(operator), {
          payload: JSON.stringify({
            audience: 'friends',
            viewerId: 'viewer',
            catalogueIds: null,
            detachmentIds: null,
            before: null,
            limit: 10,
          }),
        }),
      ) as { rows: { id: string }[] }
    ).rows.map((row) => row.id)

  it('lists only accepted friends to the friends audience', () => {
    const { operator, procedure } = harness()
    save(procedure, operator, 'friend-list', 'friend')
    save(procedure, operator, 'pending-list', 'pending')
    save(procedure, operator, 'stranger-list', 'stranger')
    module.requestFriend(procedure(operator), { requesterId: 'viewer', addresseeId: 'friend', now: BigInt(NOW) })
    module.acceptFriend(procedure(operator), { requesterId: 'viewer', addresseeId: 'friend', now: BigInt(NOW) })
    module.requestFriend(procedure(operator), { requesterId: 'pending', addresseeId: 'viewer', now: BigInt(NOW) })
    expect(friendsPage(procedure, operator)).toEqual(['friend-list'])
  })
})

describe('recent matchups', () => {
  const remember = (setup: ReturnType<typeof harness>, pairing: string, at: number, shared = `link-${pairing}`) =>
    setup.call(setup.operator, (ctx) =>
      module.rememberMatchup(ctx, {
        userId: 'owner',
        pairing,
        shared,
        attacker: 'Intercessor Squad',
        defender: 'Necron Warriors',
        at: BigInt(at),
      }),
    )
  const recent = (setup: ReturnType<typeof harness>) =>
    (JSON.parse(module.recentMatchupsByUser(setup.procedure(setup.operator), { userId: 'owner' })) as { shared: string }[]).map(
      (entry) => entry.shared,
    )

  it('lists pairings newest first', () => {
    const setup = harness()
    remember(setup, 'a', 1)
    remember(setup, 'b', 2)
    expect(recent(setup)).toEqual(['link-b', 'link-a'])
  })

  it('replaces a pairing with its latest settings', () => {
    const setup = harness()
    remember(setup, 'a', 1)
    remember(setup, 'b', 2)
    remember(setup, 'a', 3, 'edited')
    expect(recent(setup)).toEqual(['edited', 'link-b'])
  })

  it('keeps only the six latest pairings', () => {
    const setup = harness()
    for (let index = 0; index < 7; index += 1) remember(setup, String(index), index)
    expect(recent(setup)).toEqual(['6', '5', '4', '3', '2', '1'].map((pairing) => `link-${pairing}`))
  })

  it('forgets a pairing', () => {
    const setup = harness()
    remember(setup, 'a', 1)
    remember(setup, 'b', 2)
    setup.call(setup.operator, (ctx) => module.forgetMatchup(ctx, { userId: 'owner', pairing: 'a' }))
    expect(recent(setup)).toEqual(['link-b'])
  })

  it('refuses a matchup from anyone but the operator', () => {
    const setup = harness()
    expect(() =>
      setup.call(player('owner'), (ctx) =>
        module.rememberMatchup(ctx, { userId: 'owner', pairing: 'a', shared: 'link', attacker: 'a', defender: 'b', at: 1n }),
      ),
    ).toThrow()
  })

  it('forgets every pairing with the account', () => {
    const setup = harness()
    remember(setup, 'a', 1)
    setup.call(setup.operator, (ctx) => module.deleteUserData(ctx, { userId: 'owner' }))
    expect(recent(setup)).toEqual([])
  })
})

describe('battle choice picks', () => {
  const picks = (army: string) => JSON.stringify({ army: { 'Doctrina Imperatives': [army] }, lineUp: 'a,b', units: {} })
  const save = (setup: ReturnType<typeof harness>, scope: string, army: string, at: number) =>
    setup.call(setup.operator, (ctx) => module.setBattleChoices(ctx, { userId: 'owner', scope, picks: picks(army), at: BigInt(at) }))
  const read = (setup: ReturnType<typeof harness>, scope: string) =>
    JSON.parse(module.battleChoices(setup.procedure(setup.operator), { userId: 'owner', scope })) as unknown

  it('keeps the latest picks for a scope', () => {
    const setup = harness()
    save(setup, 'roster:a', 'Protector Imperative', 1)
    save(setup, 'roster:a', 'Conqueror Imperative', 2)
    expect(read(setup, 'roster:a')).toEqual(JSON.parse(picks('Conqueror Imperative')))
  })

  it('reads nothing for a scope never picked in', () => {
    expect(read(harness(), 'roster:a')).toBeNull()
  })

  it('drops the oldest scope past the limit', () => {
    const setup = harness()
    for (let index = 0; index <= BATTLE_CHOICE_SCOPE_LIMIT; index += 1) save(setup, `roster:${index}`, 'Protector Imperative', index)
    expect(read(setup, 'roster:0')).toBeNull()
  })

  it('refuses picks of another shape', () => {
    const setup = harness()
    expect(() =>
      setup.call(setup.operator, (ctx) => module.setBattleChoices(ctx, { userId: 'owner', scope: 'roster:a', picks: '{}', at: 1n })),
    ).toThrow()
  })

  it('refuses picks from anyone but the operator', () => {
    const setup = harness()
    expect(() =>
      setup.call(player('owner'), (ctx) =>
        module.setBattleChoices(ctx, { userId: 'owner', scope: 'roster:a', picks: picks('Protector Imperative'), at: 1n }),
      ),
    ).toThrow()
  })

  it('forgets every pick with the account', () => {
    const setup = harness()
    save(setup, 'roster:a', 'Protector Imperative', 1)
    setup.call(setup.operator, (ctx) => module.deleteUserData(ctx, { userId: 'owner' }))
    expect(read(setup, 'roster:a')).toBeNull()
  })
})

describe('administrator photo list', () => {
  const photo = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
  function setup() {
    const host = harness()
    host.call(host.operator, (ctx) => {
      const insert = (index: number, userId: string, at: bigint, review?: string) =>
        ctx.db.collectionPhotos.insert({ photoId: photo(index), key: 'private', userId, entryId: 'warriors', at, likes: 0, review })
      insert(1, 'owner', 1n)
      insert(2, 'owner', 2n)
      insert(3, 'owner', 2n)
      insert(4, 'other', 3n)
      insert(5, 'owner', 4n, 'held')
      insert(6, 'owner', 5n, 'flagged')
      insert(7, 'owner', 6n, 'kept')
    })
    return host
  }
  type Page = { photos: { photoId: string; kept: boolean }[]; nextCursor: { at: number; id: string } | null }
  const list = (host: ReturnType<typeof setup>, input: object) =>
    JSON.parse(
      module.adminCollectionPhotos(host.procedure(host.operator), {
        payload: JSON.stringify({ before: null, limit: 100, ...input }),
      }),
    ) as Page
  const ids = (page: Page) => page.photos.map((row) => row.photoId)

  it('lists photos awaiting no review, newest first', () => {
    expect(ids(list(setup(), {}))).toEqual([photo(7), photo(4), photo(3), photo(2), photo(1)])
  })

  it('continues after a page that ends between photos uploaded at the same moment', () => {
    const host = setup()
    const first = list(host, { limit: 3 })
    expect([ids(first), ids(list(host, { before: first.nextCursor }))]).toEqual([
      [photo(7), photo(4), photo(3)],
      [photo(2), photo(1)],
    ])
  })

  it('says which photos an administrator kept before', () => {
    expect(list(setup(), {}).photos.map((row) => row.kept)).toEqual([true, false, false, false, false])
  })

  it('ends without a cursor on the last page', () => {
    expect(list(setup(), { limit: 5 }).nextCursor).toBeNull()
  })

  it('keeps the list private to the operator', () => {
    const host = setup()
    expect(() =>
      module.adminCollectionPhotos(host.procedure(player('reader')), {
        payload: JSON.stringify({ before: null, limit: 1 }),
      }),
    ).toThrow('Operator required')
  })
})

describe('collection photo thumbnail inventory', () => {
  function setup() {
    const host = harness()
    const ids = Array.from({ length: 102 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
    host.call(host.operator, (ctx) => {
      for (const photoId of ids.toReversed())
        ctx.db.collectionPhotos.insert({ photoId, key: 'private', userId: 'owner', entryId: 'warriors', at: 1n, likes: 0, review: 'held' })
    })
    return { ...host, ids }
  }

  it('includes held photos in stable pages capped at one hundred', () => {
    const host = setup()
    expect(JSON.parse(module.collectionPhotoIds(host.procedure(host.operator), { after: undefined, limit: 1000 }))).toEqual(
      host.ids.slice(0, 100),
    )
  })

  it('continues after the previous page without repeating its last photo', () => {
    const host = setup()
    expect(JSON.parse(module.collectionPhotoIds(host.procedure(host.operator), { after: host.ids[99], limit: 100 }))).toEqual(
      host.ids.slice(100),
    )
  })

  it('keeps the inventory private to the operator', () => {
    const host = setup()
    expect(() => module.collectionPhotoIds(host.procedure(player('reader')), { after: undefined, limit: 100 })).toThrow('Operator required')
  })

  it('queues an unregistered photo once so failed upload cleanup can retry', () => {
    const host = setup()
    const photoId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    for (let attempt = 0; attempt < 2; attempt++) host.call(host.operator, (ctx) => module.queueCollectionPhotoDeletion(ctx, { photoId }))
    expect(JSON.parse(module.collectionPhotoDeletions(host.procedure(host.operator), { limit: 100 }))).toEqual([photoId])
  })

  it('keeps live photos out of the cleanup queue', () => {
    const host = setup()
    host.call(host.operator, (ctx) => module.queueCollectionPhotoDeletion(ctx, { photoId: host.ids[0]! }))
    expect(JSON.parse(module.collectionPhotoDeletions(host.procedure(host.operator), { limit: 100 }))).toEqual([])
  })

  it('requires the operator to queue orphan cleanup', () => {
    const host = setup()
    expect(() => host.call(player('reader'), (ctx) => module.queueCollectionPhotoDeletion(ctx, { photoId: host.ids[0]! }))).toThrow(
      'Operator required',
    )
  })
})

describe('derived standings and medals', () => {
  /** A player with product revisions, checked against definitions `v`, and a save of what a check at `revision` found. */
  function medals() {
    const h = harness()
    module.syncAchievementDefinitions(h.procedure(h.operator), { version: 'v' })
    h.call(h.operator, (ctx) => {
      ctx.db.productRevisions.insert({ key: '["player","rosters"]', userId: 'player', scope: 'rosters', revision: 1n })
      ctx.db.achievementChecks.insert({ userId: 'player', revision: 1n, checked: 0n, quiet: false })
    })
    const save = (revision: number, earned: string[], definitions = 'v') =>
      module.saveAchievements(h.procedure(h.operator), {
        payload: JSON.stringify({
          userId: 'player',
          revision,
          definitions,
          earned: earned.map((achievementId) => ({ achievementId, earnedAt: 1 })),
        }),
      })
    const recheck = () =>
      h.call(h.operator, (ctx) => {
        const check = ctx.db.achievementChecks.userId.find('player')!
        ctx.db.achievementChecks.userId.update({ ...check, revision: check.revision + 1n })
      })
    const status = () =>
      JSON.parse(module.achievementStatus(h.procedure(h.operator), { userId: 'player' })) as {
        earned: { achievementId: string; seen: boolean }[]
      }
    return { h, save, recheck, status }
  }

  it('leaves a player to be checked again when a write lands during their check', () => {
    const { save, recheck } = medals()
    recheck()
    expect(save(1, ['first-blood'])).toBe(false)
  })

  it('refuses a check against other medals than every player was checked against', () => {
    const { save } = medals()
    expect(save(1, ['first-blood'], 'older')).toBe(false)
  })

  it('does not announce again a medal lost and earned back', () => {
    const { h, save, recheck, status } = medals()
    save(1, ['first-blood'])
    module.markAchievementsSeen(h.procedure(h.operator), { userId: 'player', achievementIds: ['first-blood'] })
    recheck()
    save(2, [])
    recheck()
    save(3, ['first-blood'])
    expect(status().earned).toEqual([{ achievementId: 'first-blood', earnedAt: 1, seen: true }])
  })

  it('lets a server with a catalogue replace ratings a server without one just wrote', () => {
    const h = harness()
    h.call(h.operator, (ctx) =>
      ctx.db.derivedState.insert({
        name: 'standings',
        cursor: 0n,
        seen: 0n,
        version: '1',
        ratings: '1:',
        versionsAt: BigInt(NOW) * 1_000n,
        ratingsFrom: undefined,
        replays: 0n,
        holder: '',
        heldUntil: 0n,
      }),
    )
    const claim = JSON.parse(module.claimStandingsRefresh(h.procedure(h.operator), { holder: 'server', results: '1', ratings: '1:armies' }))
    expect(claim.state).toBe('claimed')
  })

  it('finds the standings refresh busy while another server holds it', () => {
    const h = harness()
    const claim = (holder: string) =>
      JSON.parse(module.claimStandingsRefresh(h.procedure(h.operator), { holder, results: '1', ratings: '1' })) as { state: string }
    claim('first')
    expect(claim('second').state).toBe('busy')
  })
})

describe('notices', () => {
  const DAY = 24 * 60 * 60 * 1000
  const friendRequest = (actorId: string, recipientIds: string[]) => ({ kind: 'friend-requested', actorId, recipientIds })
  const store = (h: ReturnType<typeof harness>, now: number, ...notices: object[]) =>
    module.storeNotices(h.procedure(h.operator), { payload: JSON.stringify({ now, notices }) })
  const listed = (h: ReturnType<typeof harness>, userId: string, now: number) =>
    JSON.parse(module.noticesByUser(h.procedure(h.operator), { userId, now: BigInt(now) })) as {
      id: string
      actorId: string
      at: number
      readAt: number | null
    }[]

  it('keeps a notice for each recipient but not for the player who caused it', () => {
    const h = harness()
    store(h, 1, friendRequest('alice', ['alice', 'bob']))
    expect([listed(h, 'alice', 1).length, listed(h, 'bob', 1).length]).toEqual([0, 1])
  })

  it('keeps no notices for a practice opponent', () => {
    const h = harness()
    h.call(h.operator, (ctx) => ctx.db.practiceOpponents.insert({ userId: 'practice' }))
    store(h, 1, friendRequest('alice', ['practice']))
    expect(listed(h, 'practice', 1)).toEqual([])
  })

  it('lists the newest notice first', () => {
    const h = harness()
    store(h, 1, friendRequest('alice', ['bob']))
    store(h, 2, friendRequest('carol', ['bob']))
    expect(listed(h, 'bob', 2).map((notice) => notice.actorId)).toEqual(['carol', 'alice'])
  })

  it('drops the oldest notice past the limit', () => {
    const h = harness()
    for (let at = 1; at <= NOTICES_PER_USER + 1; at++) store(h, at, friendRequest(`player-${at}`, ['bob']))
    expect(listed(h, 'bob', NOTICES_PER_USER + 1).at(-1)?.actorId).toBe('player-2')
  })

  it('deletes a notice past its retention when the list is read', () => {
    const h = harness()
    store(h, 1, friendRequest('alice', ['bob']))
    listed(h, 'bob', 1 + NOTICE_RETENTION_MS + DAY)
    expect(h.call(h.operator, (ctx) => Array.from(ctx.db.notices.userId.filter('bob')).length)).toBe(0)
  })

  it('refuses a notice of a kind it does not know', () => {
    const h = harness()
    expect(() => store(h, 1, { kind: 'turn-started', actorId: 'alice', recipientIds: ['bob'] })).toThrow()
  })

  it('marks only the reader’s own notices read', () => {
    const h = harness()
    store(h, 1, friendRequest('alice', ['bob', 'carol']))
    const [bobs] = listed(h, 'bob', 1)
    const [carols] = listed(h, 'carol', 1)
    module.markNoticesRead(h.procedure(h.operator), { userId: 'bob', ids: [bobs!.id, carols!.id], now: 5n })
    expect([listed(h, 'bob', 5)[0]?.readAt, listed(h, 'carol', 5)[0]?.readAt]).toEqual([5, null])
  })

  it('lists a new-battle notice while the battle exists', () => {
    const h = harness()
    h.call(h.operator, (ctx) => ctx.db.battles.insert({ id: 'battle', token: 'kept', createdAt: 1n }))
    store(h, 1, { kind: 'battle-created', actorId: 'alice', recipientIds: ['bob'], battleToken: 'kept', sealedEvent: false })
    expect(listed(h, 'bob', 1)).toHaveLength(1)
  })

  it('stops listing a new-battle notice once the battle is deleted', () => {
    const h = harness()
    h.call(h.operator, (ctx) => ctx.db.battles.insert({ id: 'battle', token: 'gone', createdAt: 1n }))
    store(h, 1, { kind: 'battle-created', actorId: 'alice', recipientIds: ['bob'], battleToken: 'gone', sealedEvent: false })
    module.deleteBattleForOperator(h.procedure(h.operator), { battleId: 'battle' })
    expect(listed(h, 'bob', 1)).toEqual([])
  })

  it('stops listing a group notice once the group is gone', () => {
    const h = harness()
    store(h, 1, { kind: 'group-member-accepted', actorId: 'alice', recipientIds: ['bob'], groupToken: 'gone', subjectName: 'Old name' })
    expect(listed(h, 'bob', 1)).toEqual([])
  })

  it('marks a friend request read once its recipient accepts it', () => {
    const h = harness()
    module.requestFriend(h.procedure(h.operator), { requesterId: 'alice', addresseeId: 'bob', now: 1n })
    store(h, 1, friendRequest('alice', ['bob']))
    module.acceptFriend(h.procedure(h.operator), { requesterId: 'alice', addresseeId: 'bob', now: 2n })
    expect(listed(h, 'bob', 2)[0]?.readAt).not.toBeNull()
  })

  it('marks a friend request read once its recipient declines it', () => {
    const h = harness()
    module.requestFriend(h.procedure(h.operator), { requesterId: 'alice', addresseeId: 'bob', now: 1n })
    store(h, 1, friendRequest('alice', ['bob']))
    module.rejectFriend(h.procedure(h.operator), { requesterId: 'alice', addresseeId: 'bob' })
    expect(listed(h, 'bob', 2)[0]?.readAt).not.toBeNull()
  })

  it('leaves another player’s friend request unread', () => {
    const h = harness()
    module.requestFriend(h.procedure(h.operator), { requesterId: 'alice', addresseeId: 'bob', now: 1n })
    store(h, 1, friendRequest('carol', ['bob']))
    module.acceptFriend(h.procedure(h.operator), { requesterId: 'alice', addresseeId: 'bob', now: 2n })
    expect(listed(h, 'bob', 2)[0]?.readAt).toBeNull()
  })

  it('marks a join request read for every organizer once one of them answers it', () => {
    const h = harness()
    const group = (input: Record<string, unknown>) =>
      module.groupCommand(h.procedure(h.operator), { payload: JSON.stringify({ token: 'group', ...input }) })
    group({
      op: 'create',
      id: 'group-id',
      ownerId: 'owner',
      now: NOW,
      name: 'Group',
      description: '',
      visibility: 'private',
      admission: 'approval',
    })
    group({ op: 'join', userId: 'admin', now: NOW })
    group({ op: 'moderate', actorId: 'owner', userId: 'admin', accept: true })
    group({ op: 'set-admins', actorId: 'owner', userIds: ['admin'] })
    group({ op: 'join', userId: 'player', now: NOW })
    store(h, NOW, { kind: 'group-member-requested', actorId: 'player', recipientIds: ['owner', 'admin'], groupToken: 'group' })
    group({ op: 'moderate', actorId: 'admin', userId: 'player', accept: false })
    expect(listed(h, 'owner', NOW)[0]?.readAt).not.toBeNull()
  })

  it('marks an entry request read once the organizer accepts it', () => {
    const h = harness()
    h.call(h.operator, (ctx) => {
      insertTournament(ctx)
      ctx.db.tournaments.id.update({ ...ctx.db.tournaments.id.find('sealed-event')!, admission: 'approval' })
    })
    const command = (input: Record<string, unknown>) =>
      module.sealedEventCommand(h.procedure(h.operator), {
        payload: JSON.stringify({ token: 'sealed-event', eventToken: 'event', memberLimit: 128, ...input }),
      })
    command({ op: 'join', userId: 'entrant', now: NOW })
    store(h, NOW, {
      kind: 'sealed-event-entry-requested',
      actorId: 'entrant',
      recipientIds: ['organizer'],
      sealedEventToken: 'sealed-event',
      eventToken: 'event',
    })
    command({ op: 'moderate', ownerId: 'organizer', userId: 'entrant', status: 'accepted' })
    expect(listed(h, 'organizer', NOW)[0]?.readAt).not.toBeNull()
  })

  it('marks an entry request read once the organizer adds that player', () => {
    const h = harness()
    h.call(h.operator, (ctx) => {
      insertTournament(ctx)
      ctx.db.tournaments.id.update({ ...ctx.db.tournaments.id.find('sealed-event')!, admission: 'approval' })
    })
    const command = (input: Record<string, unknown>) =>
      module.sealedEventCommand(h.procedure(h.operator), {
        payload: JSON.stringify({ token: 'sealed-event', eventToken: 'event', memberLimit: 128, ...input }),
      })
    module.requestFriend(h.procedure(h.operator), { requesterId: 'organizer', addresseeId: 'entrant', now: 1n })
    module.acceptFriend(h.procedure(h.operator), { requesterId: 'organizer', addresseeId: 'entrant', now: 1n })
    command({ op: 'join', userId: 'entrant', now: NOW })
    store(h, NOW, {
      kind: 'sealed-event-entry-requested',
      actorId: 'entrant',
      recipientIds: ['organizer'],
      sealedEventToken: 'sealed-event',
      eventToken: 'event',
    })
    command({ op: 'add', ownerId: 'organizer', userIds: ['entrant'], now: NOW })
    expect(listed(h, 'organizer', NOW)[0]?.readAt).not.toBeNull()
  })

  const invited = (...joiners: string[]) => {
    const h = harness()
    module.createBattle(h.procedure(h.operator), {
      payload: JSON.stringify({
        id: 'battle',
        token: 'battle-token',
        userId: 'alice',
        allyIds: [],
        opponentIds: [],
        draft: true,
        initialCommands: [
          {
            kind: 'configure-battle',
            limit: null,
            missionPackId: null,
            terrainLayoutId: null,
            twistId: null,
            teamBattle: false,
            playerCount: 2,
            places: [1, 1],
            clockLimitMinutes: null,
          },
        ],
        now: NOW,
      }),
    })
    module.battleInvite(h.procedure(h.operator), { battleId: 'battle', by: 'alice', invite: 'join-link', inviteeId: 'bob' })
    store(h, NOW, {
      kind: 'battle-created',
      actorId: 'alice',
      recipientIds: ['bob'],
      battleToken: 'battle-token',
      sealedEvent: false,
      invite: 'join-link',
    })
    const join = (userId: string) =>
      module.seatBattlePlayer(h.procedure(h.operator), {
        payload: JSON.stringify({ battleId: 'battle', userId, side: 1, by: userId, invite: 'join-link', now: NOW }),
      })
    for (const joiner of joiners) join(joiner)
    const bobsReadAt = () => h.call(h.operator, (ctx) => Array.from(ctx.db.notices.userId.filter('bob'))[0]?.readAt)
    return { h, join, bobsReadAt }
  }

  it('keeps the join link of a battle invitation', () => {
    const { h } = invited()
    expect(listed(h, 'bob', NOW)[0]).toMatchObject({ invite: 'join-link' })
  })

  it('marks a battle invitation read once the friend joins', () => {
    const { join, bobsReadAt } = invited()
    join('bob')
    expect(bobsReadAt()).not.toBeUndefined()
  })

  it('marks a battle invitation read once the creator removes a player and so retires its link', () => {
    const { h, bobsReadAt } = invited('carol')
    module.removeBattlePlayer(h.procedure(h.operator), { battleId: 'battle', by: 'alice', userId: 'carol' })
    expect(bobsReadAt()).not.toBeUndefined()
  })

  it('marks a battle invitation read once its draft is deleted', () => {
    const { h, bobsReadAt } = invited()
    module.removeBattle(h.procedure(h.operator), { battleId: 'battle', userId: 'alice' })
    expect(bobsReadAt()).not.toBeUndefined()
  })

  it('deletes a player’s notices with their account', () => {
    const h = harness()
    store(h, 1, friendRequest('alice', ['bob']))
    h.call(h.operator, (ctx) => module.deleteUserData(ctx, { userId: 'bob' }))
    expect(listed(h, 'bob', 1)).toEqual([])
  })
})

describe('roster points notices', () => {
  function setup() {
    const h = harness()
    const save = (id: string, userId: string) =>
      module.saveRoster(h.procedure(h.operator), {
        payload: JSON.stringify({
          id,
          userId,
          name: id,
          automaticName: false,
          catalogueId: 'catalogue-proof',
          detachmentId: '[]',
          disposition: null,
          limit: 1_000,
          picks: '[]',
          prep: null,
          tags: '[]',
          waivedRules: '[]',
          optionalRules: '[]',
          borrowedDetachmentId: null,
          baseRosterId: null,
          visibility: 'private',
          source: 'editable',
          now: NOW,
        }),
      })
    const device = (userId: string) =>
      h.call(h.operator, (ctx) =>
        module.registerPushToken(ctx, { userId, token: `ExpoPushToken[${userId}]`, platform: 'ios', now: BigInt(NOW) }),
      )
    for (const userId of ['owner', 'muted', 'offline']) save(`${userId}-list`, userId)
    save('archived-list', 'owner')
    module.setRosterArchived(h.procedure(h.operator), { id: 'archived-list', userId: 'owner', archived: true, now: BigInt(NOW + 1) })
    device('owner')
    device('muted')
    module.setPushEnabled(h.procedure(h.operator), { userId: 'muted', enabled: false, now: BigInt(NOW) })
    return h
  }
  const marks = (h: ReturnType<typeof harness>, revision: string, points: number) =>
    JSON.parse(
      module.replaceRosterPointsMarks(h.procedure(h.operator), {
        revision,
        marks: JSON.stringify([{ rosterId: 'owner-list', userId: 'owner', updatedAt: NOW, points }]),
      }),
    ) as { revision: string; points: number }[]

  it('reads only the active lists of players a notice can reach', () => {
    const h = setup()
    const page = JSON.parse(module.pushRosters(h.procedure(h.operator), { after: '', limit: 100 })) as { rosters: { id: string }[] }
    expect(page.rosters.map((roster) => roster.id)).toEqual(['owner-list'])
  })

  it('hands back the total each revision replaced, so a second run on the same revision compares nothing new', () => {
    const h = setup()
    expect(marks(h, 'old', 1000)).toEqual([])
    expect(marks(h, 'new', 1015)).toMatchObject([{ revision: 'old', points: 1000 }])
    expect(marks(h, 'new', 1015)).toMatchObject([{ revision: 'new', points: 1015 }])
  })

  it('leaves the totals alone for a revision a later one replaced, so a rollback or an old server sends no notices', () => {
    const h = setup()
    marks(h, 'old', 1000)
    marks(h, 'new', 1015)
    marks(h, 'old', 1000)
    expect(marks(h, 'new', 1015)).toMatchObject([{ revision: 'new', points: 1015 }])
  })

  it('compares nothing for a list archived after the run read it', () => {
    const h = setup()
    marks(h, 'old', 1000)
    module.setRosterArchived(h.procedure(h.operator), { id: 'owner-list', userId: 'owner', archived: true, now: BigInt(NOW + 1) })
    expect(marks(h, 'new', 1015)).toEqual([])
  })

  it('forgets a list’s total with the list', () => {
    const h = setup()
    marks(h, 'old', 1000)
    h.call(h.operator, (ctx) => module.deleteRoster(ctx, { id: 'owner-list', userId: 'owner' }))
    expect(h.test.db.rosterPointsMarks.rosterId.find('owner-list')).toBeNull()
  })
})

describe('lists converted from a retired rules version', () => {
  function setup() {
    const h = harness()
    module.saveRoster(h.procedure(h.operator), {
      payload: JSON.stringify({
        id: 'list',
        userId: 'owner',
        name: 'list',
        automaticName: false,
        catalogueId: 'legacy-proof~catalogue-proof',
        detachmentId: '["old-detachment"]',
        disposition: 'take-and-hold',
        limit: 2_000,
        picks: '[{"entryId":"captain"}]',
        prep: null,
        tags: '[]',
        waivedRules: '[]',
        optionalRules: '[]',
        borrowedDetachmentId: null,
        baseRosterId: null,
        visibility: 'private',
        source: 'editable',
        now: NOW,
      }),
    })
    return h
  }
  const convert = (h: ReturnType<typeof harness>, updatedAt: number) =>
    JSON.parse(
      module.convertRetiredRosters(h.procedure(h.operator), {
        rows: JSON.stringify([
          {
            rosterId: 'list',
            userId: 'owner',
            updatedAt,
            catalogueId: 'catalogue-proof',
            detachmentIds: ['detachment'],
            borrowedDetachmentId: null,
            disposition: null,
            picks: '[{"entryId":"captain"}]',
            record: {
              pointsBefore: 1990,
              pointsAfter: 2005,
              dispositionBefore: 'take-and-hold',
              dispositionAfter: null,
              repick: { units: [], enhancements: [], wargear: [], detachments: [], warlord: null },
              points: [{ pick: 0, name: 'Captain', models: 1, before: 80, after: 95 }],
              carried: [],
            },
          },
        ]),
      }),
    ) as { converted: number; skipped: number }
  const stored = (h: ReturnType<typeof harness>) => h.test.db.rosters.id.find('list')!

  it('moves a list still as the script read it to the current rules', () => {
    const h = setup()
    convert(h, Number(stored(h).updatedAt))
    expect(stored(h).catalogueId).toBe('catalogue-proof')
  })

  it('records what the move changed beside the list', () => {
    const h = setup()
    convert(h, Number(stored(h).updatedAt))
    expect(h.test.db.rosterConversions.rosterId.find('list')).toMatchObject({ pointsBefore: 1990, pointsAfter: 2005 })
  })

  it('skips a list saved after the script read it', () => {
    const h = setup()
    expect(convert(h, Number(stored(h).updatedAt) - 1)).toEqual({ converted: 0, skipped: 1 })
  })

  it('never converts a list twice', () => {
    const h = setup()
    convert(h, Number(stored(h).updatedAt))
    expect(convert(h, Number(stored(h).updatedAt))).toEqual({ converted: 0, skipped: 1 })
  })

  it('forgets what the move changed with the list', () => {
    const h = setup()
    convert(h, Number(stored(h).updatedAt))
    h.call(h.operator, (ctx) => module.deleteRoster(ctx, { id: 'list', userId: 'owner' }))
    expect(h.test.db.rosterConversions.rosterId.find('list')).toBeNull()
  })

  it('shows what the move changed to the list owner', () => {
    const h = setup()
    convert(h, Number(stored(h).updatedAt))
    const read = JSON.parse(module.rosterConversionFor(h.procedure(h.operator), { rosterId: 'list', userId: 'owner' })) as unknown
    expect(read).toMatchObject({
      dispositionBefore: 'take-and-hold',
      dispositionAfter: null,
      repick: { warlord: null },
      points: [{ pick: 0, name: 'Captain', models: 1, before: 80, after: 95 }],
    })
  })

  it('shows nobody else what the move changed', () => {
    const h = setup()
    convert(h, Number(stored(h).updatedAt))
    expect(JSON.parse(module.rosterConversionFor(h.procedure(h.operator), { rosterId: 'list', userId: 'reader' }))).toBeNull()
  })
})

describe('whole-database copies', () => {
  const LOCAL_ISSUER = 'http://127.0.0.1:3000/api/auth'
  const exported = (h: ReturnType<typeof harness>, table: string) =>
    JSON.parse(module.exportProductRows(h.procedure(h.operator), { table, offset: 0 })) as { rows: object[]; next: number | null }
  const imported = (h: ReturnType<typeof harness>, table: string, rows: object[]) =>
    module.importProductRows(h.procedure(h.operator), { table, rows: JSON.stringify(rows), replace: true })

  it('carries 64-bit numbers and absent values into a local database exactly', () => {
    const source = harness()
    source.call(TestAuth.internal(), (ctx) => ctx.db.battles.insert({ id: 'b', token: 't', createdAt: 9_007_199_254_740_993n }))
    const { rows } = exported(source, 'battles')
    const target = harness()
    env.AUTH_ISSUER = LOCAL_ISSUER
    imported(target, 'battles', rows)
    expect([...target.test.db.battles.iter()]).toEqual([{ id: 'b', token: 't', createdAt: 9_007_199_254_740_993n }])
  })

  it('numbers auto-incremented rows afresh so new ones do not collide', () => {
    const source = harness()
    source.call(TestAuth.internal(), (ctx) => ctx.db.notices.insert({ id: 0n, userId: 'u', notice: '{}', at: 1n, readAt: undefined }))
    const { rows } = exported(source, 'notices')
    const target = harness()
    env.AUTH_ISSUER = LOCAL_ISSUER
    imported(target, 'notices', rows)
    target.call(TestAuth.internal(), (ctx) => ctx.db.notices.insert({ id: 0n, userId: 'u', notice: '{}', at: 2n, readAt: undefined }))
    expect(target.test.db.notices.count()).toBe(2n)
  })

  it('refuses copied rows on a deployed database', () => {
    const h = harness()
    expect(() => imported(h, 'battles', [])).toThrow('Only a local development database takes copied rows')
  })

  it('exports only to the operator', () => {
    const h = harness()
    expect(() => module.exportProductRows(h.procedure(stranger()), { table: 'battles', offset: 0 })).toThrow('Operator required')
  })
})
