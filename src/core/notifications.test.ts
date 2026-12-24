import { describe, expect, it } from 'vitest'
import { noticeMessage, noticeRecipients, pushTokenSchema, webPushSubscriptionSchema } from './notifications'

describe('notice recipients', () => {
  it('never includes the player who caused the notice', () => {
    expect(
      noticeRecipients({ kind: 'battle-created', actorId: 'alice', recipientIds: ['alice', 'bob'], battleToken: 't', sealedEvent: false }),
    ).toEqual(['bob'])
  })

  it('names each recipient once', () => {
    expect(
      noticeRecipients({ kind: 'sealed-event-revealed', actorId: 'alice', recipientIds: ['bob', 'bob', 'carol'], sealedEventToken: 'l' }),
    ).toEqual(['bob', 'carol'])
  })
})

describe('notice messages', () => {
  it('gives one repriced list its new total and opens it', () => {
    expect(
      noticeMessage(
        { kind: 'roster-points-changed', actorId: '', rosters: [{ id: 'a', name: 'Strike', from: 2000, to: 1985 }], count: 1 },
        {},
      ),
    ).toEqual({ title: 'Points update', body: 'Strike is now 1,985 pts (−15 pts).', path: '/rosters/a' })
  })

  it('counts the repriced lists past the ones it names and opens the library', () => {
    const roster = (id: string, from: number, to: number) => ({ id, name: id, from, to })
    expect(
      noticeMessage(
        {
          kind: 'roster-points-changed',
          actorId: '',
          rosters: [roster('A', 1000, 1010), roster('B', 500, 495)],
          count: 3,
        },
        {},
      ),
    ).toEqual({ title: 'Points update', body: '3 of your lists changed: A (+10 pts), B (−5 pts), and 1 more.', path: '/rosters' })
  })

  it('names the units one list keeps as last built and opens that list', () => {
    expect(
      noticeMessage(
        {
          kind: 'roster-units-to-reselect',
          actorId: '',
          rosters: [
            {
              id: 'a',
              name: 'Strike',
              units: [
                { name: 'Captain', count: 1 },
                { name: 'Hellblasters', count: 2 },
              ],
              count: 3,
            },
          ],
          count: 1,
        },
        {},
      ),
    ).toEqual({
      title: 'Units to reselect',
      body: 'Strike keeps 3 units as last built, at the same points: Captain and Hellblasters ×2. They’re marked to reselect their options.',
      path: '/rosters/a',
    })
  })

  it('counts the units and lists past the ones it names and opens the library', () => {
    const roster = (id: string, units: string[], count: number) => ({
      id,
      name: id,
      units: units.map((name) => ({ name, count: 1 })),
      count,
    })
    expect(
      noticeMessage(
        {
          kind: 'roster-units-to-reselect',
          actorId: '',
          rosters: [roster('A', ['Captain', 'Lieutenant', 'Librarian'], 5), roster('B', ['Chaplain'], 1)],
          count: 3,
        },
        {},
      ),
    ).toEqual({
      title: 'Units to reselect',
      body: '3 of your lists keep units as last built, at the same points: A (Captain, Lieutenant, Librarian and 2 more), B (Chaplain), and 1 more. They’re marked to reselect their options.',
      path: '/rosters',
    })
  })

  it('gives one list the reason it is no longer legal and opens it', () => {
    expect(
      noticeMessage(
        {
          kind: 'roster-not-legal',
          actorId: '',
          rosters: [{ id: 'a', name: 'Lions', reason: 'Lion El’Jonson: must be the warlord' }],
          count: 1,
        },
        {},
      ),
    ).toEqual({
      title: 'List no longer legal',
      body: 'Lions is no longer legal, at the same points. Lion El’Jonson: must be the warlord.',
      path: '/rosters/a',
    })
  })

  it('names each list’s reason, counts the lists past the ones it names and opens the library', () => {
    const roster = (id: string, reason: string) => ({ id, name: id, reason })
    expect(
      noticeMessage(
        {
          kind: 'roster-not-legal',
          actorId: '',
          rosters: [roster('A', 'Trajann Valoris: must be the warlord'), roster('B', 'Army: needs a Warlord')],
          count: 3,
        },
        {},
      ),
    ).toEqual({
      title: 'Lists no longer legal',
      body: '3 of your lists are no longer legal, at the same points: A (Trajann Valoris: must be the warlord), B (Army: needs a Warlord), and 1 more.',
      path: '/rosters',
    })
  })

  it('links a new battle to its page', () => {
    expect(noticeMessage({ kind: 'battle-created', actorId: 'alice', battleToken: 'abc', sealedEvent: false }, { actor: 'Alice' })).toEqual(
      { title: 'New battle', body: 'Alice started a battle with you.', path: '/battles/abc' },
    )
  })

  it('says a battle started from a sealed event is a sealed-roster battle', () => {
    expect(
      noticeMessage({ kind: 'battle-created', actorId: 'alice', battleToken: 'abc', sealedEvent: true }, { actor: 'Alice' })?.body,
    ).toBe('Alice started a sealed-roster battle with you.')
  })

  it('tells a player an organizer added them to seal a list in that event', () => {
    expect(
      noticeMessage(
        { kind: 'sealed-event-entry-added', actorId: 'alice', sealedEventToken: 'tournament', eventToken: 'event' },
        { actor: 'Alice', sealedEvent: 'Group night' },
      ),
    ).toEqual({ title: 'Group night', body: 'Alice added you as a player. Seal your list.', path: '/tournaments/tournament?event=event' })
  })

  it('names a deleted player generically rather than dropping the notice', () => {
    expect(noticeMessage({ kind: 'friend-requested', actorId: 'gone' }, {})?.body).toBe('A player wants to be friends.')
  })

  it('links a sealed event notice to the event it is about', () => {
    expect(
      noticeMessage(
        {
          kind: 'sealed-event-roster-unsealed',
          actorId: 'alice',
          sealedEventToken: 'tournament',
          eventToken: 'event',
        },
        { sealedEvent: 'Autumn tournament' },
      ),
    ).toEqual({
      title: 'Autumn tournament',
      body: 'The organizer unsealed your roster. Seal a replacement.',
      path: '/tournaments/tournament?event=event',
    })
  })

  it.each([
    ['sealed-event-entry-requested', 'Alice requested to join. Review their entry.'],
    ['sealed-event-entry-rejected', 'The organizer declined your entry.'],
    ['sealed-event-roster-reseal', 'Your sealed list was cleared after a size or team change. Seal a replacement.'],
  ] as const)('describes %s', (kind, body) => {
    expect(
      noticeMessage({ kind, actorId: 'alice', sealedEventToken: 'tournament' }, { actor: 'Alice', sealedEvent: 'Autumn tournament' })?.body,
    ).toBe(body)
  })

  it('names the round a pairing notice is for', () => {
    expect(
      noticeMessage(
        { kind: 'sealed-event-round-paired', actorId: 'alice', sealedEventToken: 'tournament', round: 2 },
        { sealedEvent: 'Autumn tournament' },
      )?.body,
    ).toBe('Round 2 is paired. See your table.')
  })

  it('tells a team its games have tables once the last pick is out', () => {
    expect(
      noticeMessage(
        { kind: 'sealed-event-team-picks', actorId: 'alice', sealedEventToken: 'tournament', round: 1, seated: true },
        { sealedEvent: 'Winter Team Clash' },
      )?.body,
    ).toBe('Round 1: your team’s games are paired. See your table.')
  })

  it('drops a sealed event notice whose sealed event no longer exists', () => {
    expect(noticeMessage({ kind: 'sealed-event-revealed', actorId: 'alice', sealedEventToken: 'tournament' }, {})).toBeNull()
  })
})

describe('push tokens', () => {
  it.each(['ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]', 'ExpoPushToken[abc-123_Z]'])('accepts %s', (token) => {
    expect(pushTokenSchema.safeParse(token).success).toBe(true)
  })

  it.each(['', 'ExponentPushToken[]', 'ExponentPushToken[a b]', 'apns-device-token', `ExponentPushToken[${'x'.repeat(300)}]`])(
    'refuses %s',
    (token) => {
      expect(pushTokenSchema.safeParse(token).success).toBe(false)
    },
  )
})

describe('web push subscriptions', () => {
  const keys = { p256dh: `B${'a'.repeat(86)}`, auth: 'b'.repeat(22) }

  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QGuQ',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('accepts %s', (endpoint) => {
    expect(webPushSubscriptionSchema.safeParse({ endpoint, ...keys }).success).toBe(true)
  })

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://user@fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com@example.com/send',
    'https://fcm.googleapis.com.example.com/send',
    'https://localhost/push',
    'https://169.254.169.254/latest',
    'not a url',
  ])('refuses an endpoint outside the browser push services: %s', (endpoint) => {
    expect(webPushSubscriptionSchema.safeParse({ endpoint, ...keys }).success).toBe(false)
  })
})
