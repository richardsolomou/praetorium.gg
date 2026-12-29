import { bigint, boolean, doublePrecision, index, integer, pgTable, smallint, text, uniqueIndex } from 'drizzle-orm/pg-core'

// Product data, read and written by the procedures in `src/server/product/`. JSON documents stay text because every
// reader parses them through its zod schema, and bigint columns read as bigints.

export const userOnboarding = pgTable('user_onboarding', {
  userId: text('user_id').primaryKey(),
  welcomed: boolean('welcomed').notNull(),
})

export const userOnboardingTasks = pgTable(
  'user_onboarding_tasks',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    task: text('task').notNull(),
    state: text('state').notNull(),
  },
  (table) => [index('user_onboarding_tasks_user_id_idx').on(table.userId)],
)

export const battles = pgTable('battles', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
})

export const battleImports = pgTable('battle_imports', {
  battleId: text('battle_id').primaryKey(),
  key: text('key').notNull().unique(),
})

export const importedSeats = pgTable(
  'imported_seats',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    player: text('player').notNull(),
  },
  (table) => [index('imported_seats_battle_id_idx').on(table.battleId), index('imported_seats_player_idx').on(table.player)],
)

export const externalAccounts = pgTable(
  'external_accounts',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
  },
  (table) => [index('external_accounts_user_id_idx').on(table.userId)],
)

export const battleUsers = pgTable(
  'battle_users',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    userId: text('user_id').notNull(),
    side: smallint('side').notNull(),
    joinedAt: bigint('joined_at', { mode: 'bigint' }).notNull(),
    guestName: text('guest_name'),
    claimedSeat: text('claimed_seat'),
  },
  (table) => [index('battle_users_battle_id_idx').on(table.battleId), index('battle_users_user_id_idx').on(table.userId)],
)

export const guestSeats = pgTable(
  'guest_seats',
  {
    seatId: text('seat_id').primaryKey(),
    battleId: text('battle_id').notNull(),
    invite: text('invite').notNull().unique(),
    deviceHash: text('device_hash'),
    joinedAt: bigint('joined_at', { mode: 'bigint' }),
  },
  (table) => [index('guest_seats_battle_id_idx').on(table.battleId)],
)

export const battleDrafts = pgTable(
  'battle_drafts',
  {
    battleId: text('battle_id').primaryKey(),
    userId: text('user_id').notNull(),
    listed: boolean('listed').notNull().default(false),
  },
  (table) => [index('battle_drafts_user_id_idx').on(table.userId)],
)

export const scoringDrafts = pgTable(
  'scoring_drafts',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    playerId: text('player_id').notNull(),
    body: text('body').notNull(),
    updatedAt: bigint('updated_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('scoring_drafts_battle_id_idx').on(table.battleId)],
)

export const battleInvites = pgTable('battle_invites', {
  battleId: text('battle_id').primaryKey(),
  invite: text('invite').notNull().unique(),
  invitedIds: text('invited_ids').array().notNull(),
})

export const pushPreferences = pgTable('push_preferences', {
  userId: text('user_id').primaryKey(),
  enabled: boolean('enabled').notNull(),
  at: bigint('at', { mode: 'bigint' }).notNull(),
})

export const notices = pgTable(
  'notices',
  {
    id: bigint('id', { mode: 'bigint' }).generatedByDefaultAsIdentity().primaryKey(),
    userId: text('user_id').notNull(),
    notice: text('notice').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
    readAt: bigint('read_at', { mode: 'bigint' }),
  },
  (table) => [index('notices_user_id_idx').on(table.userId)],
)

export const listFilterPreferences = pgTable(
  'list_filter_preferences',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    scope: text('scope').notNull(),
    preferences: text('preferences').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('list_filter_preferences_user_id_idx').on(table.userId)],
)

export const battleChoices = pgTable(
  'battle_choices',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    scope: text('scope').notNull(),
    picks: text('picks').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('battle_choices_user_id_idx').on(table.userId)],
)

/** Folders saved before tags. A player's first tag read takes their tags from it; nothing writes it any more. */
export const rosterFolders = pgTable('roster_folders', {
  userId: text('user_id').primaryKey(),
  folders: text('folders').notNull(),
  at: bigint('at', { mode: 'bigint' }).notNull(),
})

/** A player's roster tags: `{ tagged }`, the names each variant group carries (`src/core/rosterTags.ts`). */
export const rosterTags = pgTable('roster_tags', {
  userId: text('user_id').primaryKey(),
  tags: text('tags').notNull(),
  at: bigint('at', { mode: 'bigint' }).notNull(),
})

export const playerDefaults = pgTable('player_defaults', {
  userId: text('user_id').primaryKey(),
  rosterVisibility: text('roster_visibility').notNull(),
  battleSize: integer('battle_size').notNull(),
  at: bigint('at', { mode: 'bigint' }).notNull(),
})

export const pushTokens = pgTable(
  'push_tokens',
  {
    token: text('token').primaryKey(),
    userId: text('user_id').notNull(),
    platform: text('platform').notNull(),
    /**
     * The sign-in session that registered the device: once it ends or expires, the device gets nothing more for the
     * account. Rows from before sessions were recorded have none and keep sending until the device registers again.
     */
    sessionId: text('session_id'),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    lastSeenAt: bigint('last_seen_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('push_tokens_user_id_idx').on(table.userId), index('push_tokens_session_id_idx').on(table.sessionId)],
)

export const webPushSubscriptions = pgTable(
  'web_push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    userId: text('user_id').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    lastSeenAt: bigint('last_seen_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('web_push_subscriptions_user_id_idx').on(table.userId)],
)

export const friendships = pgTable(
  'friendships',
  {
    key: text('key').primaryKey(),
    requesterId: text('requester_id').notNull(),
    addresseeId: text('addressee_id').notNull(),
    requestedAt: bigint('requested_at', { mode: 'bigint' }).notNull(),
    acceptedAt: bigint('accepted_at', { mode: 'bigint' }),
  },
  (table) => [index('friendships_requester_id_idx').on(table.requesterId), index('friendships_addressee_id_idx').on(table.addresseeId)],
)

export const friendInvites = pgTable('friend_invites', {
  token: text('token').primaryKey(),
  inviterId: text('inviter_id').notNull().unique(),
  createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
})

export const calendarFeeds = pgTable('calendar_feeds', {
  token: text('token').primaryKey(),
  userId: text('user_id').notNull().unique(),
  createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
})

export const commands = pgTable(
  'commands',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    seq: integer('seq').notNull(),
    userId: text('user_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
    body: text('body').notNull(),
  },
  (table) => [uniqueIndex('commands_battle_id_seq_idx').on(table.battleId, table.seq), index('commands_user_id_idx').on(table.userId)],
)

export const rosters = pgTable(
  'rosters',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    catalogueId: text('catalogue_id').notNull(),
    detachmentId: text('detachment_id'),
    disposition: text('disposition'),
    limit: integer('limit').notNull(),
    picks: text('picks').notNull(),
    prep: text('prep'),
    tags: text('tags').notNull(),
    waivedRules: text('waived_rules').notNull(),
    optionalRules: text('optional_rules').notNull(),
    borrowedDetachmentId: text('borrowed_detachment_id'),
    visibility: text('visibility').notNull(),
    source: text('source').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'bigint' }).notNull(),
    automaticName: boolean('automatic_name'),
    baseRosterId: text('base_roster_id'),
    locked: boolean('locked'),
    pointsBudget: integer('points_budget'),
    copiedFromRosterId: text('copied_from_roster_id'),
    archived: boolean('archived'),
    sharingDeclined: boolean('sharing_declined'),
    printedDefaults: boolean('printed_defaults'),
    /** Derived from `picks` on every write, so lists read without parsing them. */
    unitCount: integer('unit_count').notNull(),
    /** Derived from `picks` on every write: true when the list holds a custom unit (`isCustomPick`), else null. Discover leaves these out. */
    hasCustomUnits: boolean('has_custom_units'),
    /** Whether anyone who can open the list sees where its units start (`embarkedIn`, `startsIn`); absent means its owner alone. */
    startingPlanShown: boolean('starting_plan_shown'),
  },
  (table) => [index('rosters_user_id_idx').on(table.userId), index('rosters_visibility_idx').on(table.visibility)],
)

/**
 * A list's authored content (`rosterRevisionContent`) at the end of each edit session, read only by its owner. The highest
 * `position` is the list as it is now, which a save in the same open session rewrites; a list saved only before this table
 * existed has none until its first content save, which keeps the stored content first (`kind` `baseline`). No price or
 * legality is stored: a read works them out from the content.
 */
export const rosterRevisions = pgTable(
  'roster_revisions',
  {
    id: text('id').primaryKey(),
    // Deleted with the list by the database itself, so a server that predates versions can't leave a deleted list's
    // versions for whoever saves a list under its id next.
    rosterId: text('roster_id')
      .notNull()
      .references(() => rosters.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    position: integer('position').notNull(),
    /** `edit`, `baseline` or `restore`. */
    kind: text('kind').notNull(),
    content: text('content').notNull(),
    /** The edit session that wrote it; none for a baseline, a restore, or a save from a client that sends none. */
    sessionId: text('session_id'),
    startedAt: bigint('started_at', { mode: 'bigint' }).notNull(),
    endedAt: bigint('ended_at', { mode: 'bigint' }).notNull(),
    name: text('name'),
    /** Named or restored since, so the next save starts a new revision whatever session it is in. */
    closed: boolean('closed').notNull(),
  },
  (table) => [
    uniqueIndex('roster_revisions_roster_id_position_idx').on(table.rosterId, table.position),
    index('roster_revisions_user_id_idx').on(table.userId),
  ],
)

export const rosterPointsMarks = pgTable(
  'roster_points_marks',
  {
    rosterId: text('roster_id').primaryKey(),
    userId: text('user_id').notNull(),
    revision: text('revision').notNull(),
    updatedAt: bigint('updated_at', { mode: 'bigint' }).notNull(),
    points: integer('points').notNull(),
  },
  (table) => [index('roster_points_marks_user_id_idx').on(table.userId)],
)

/**
 * What the simulator reads of a fielded army whose fielding command holds no freeze (`frozenCombatIn`), written after the
 * command is appended, off the player's click. A derived cache beside the log for the simulator's battle read alone
 * (`fieldedCombat`): no fold reads it, it holds no score, phase, round or mission, and the command's own `frozenCombat`
 * always wins over it. The append writes a `pending` row in its own transaction; the background freeze turns it
 * `stored`, with its body, or `refused` for good. The database deletes a row with its battle or its command, whichever
 * code deletes them, so no cached army outlives either.
 */
export const battleCombatFreezes = pgTable(
  'battle_combat_freezes',
  {
    /** The fielding command's key, `[battleId, rosterSeq]`. */
    key: text('key')
      .primaryKey()
      .references(() => commands.key, { onDelete: 'cascade' }),
    battleId: text('battle_id')
      .notNull()
      .references(() => battles.id, { onDelete: 'cascade' }),
    rosterSeq: integer('roster_seq').notNull(),
    /** `pending` until the background freeze stores it or refuses it for good. */
    status: text('status', { enum: ['pending', 'stored', 'refused'] }).notNull(),
    /** The `FrozenCombat`, serialized, once `stored`. */
    body: text('body'),
    /** How often a worker put it off because the catalogue it serves isn't the one the list was fielded on. */
    attempts: integer('attempts').notNull().default(0),
    /** When a worker first put it off so; refused for good a day later (`deferCombatFreeze`). */
    deferredSince: bigint('deferred_since', { mode: 'number' }),
  },
  (table) => [
    index('battle_combat_freezes_battle_id_idx').on(table.battleId),
    index('battle_combat_freezes_status_key_idx').on(table.status, table.key),
  ],
)

/**
 * Each saved roster's points and legality as last priced (`src/server/storedRosterPrices.ts`), so a display reads them
 * rather than pricing the list. A row answers only while `updatedAt` is the roster's version and `revision` what its
 * rules version prices from now (`priceRevisionFor`); any other row counts as unpriced.
 */
export const rosterPrices = pgTable(
  'roster_prices',
  {
    rosterId: text('roster_id').primaryKey(),
    userId: text('user_id').notNull(),
    updatedAt: bigint('updated_at', { mode: 'bigint' }).notNull(),
    /** The catalogue it priced on: the saved list's own. */
    catalogueId: text('catalogue_id').notNull(),
    /** `pricingFingerprint` of what it priced, since keeping a list's translations rewrites its picks at the same version. */
    input: text('input').notNull(),
    revision: text('revision').notNull(),
    points: integer('points'),
    problem: text('problem'),
  },
  (table) => [index('roster_prices_user_id_idx').on(table.userId)],
)

/** What Discover and the Played tab show of a public list or a finished battle's army (`src/core/armySummaries.ts`). */
export const armySummaries = pgTable(
  'army_summaries',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    /** Set for a battle's army, so deleting the battle deletes every seat's summary. */
    battleId: text('battle_id'),
    /** The `pricingFingerprint` of the input it was priced from; a summary answers only for that input. */
    fingerprint: text('fingerprint').notNull(),
    catalogueId: text('catalogue_id').notNull(),
    points: integer('points'),
    problem: text('problem'),
    fielded: text('fielded').notNull(),
  },
  (table) => [index('army_summaries_user_id_idx').on(table.userId), index('army_summaries_battle_id_idx').on(table.battleId)],
)

export const rosterConversions = pgTable(
  'roster_conversions',
  {
    rosterId: text('roster_id').primaryKey(),
    userId: text('user_id').notNull(),
    convertedAt: bigint('converted_at', { mode: 'bigint' }).notNull(),
    pointsBefore: integer('points_before').notNull(),
    pointsAfter: integer('points_after').notNull(),
    dispositionBefore: text('disposition_before'),
    dispositionAfter: text('disposition_after'),
    repick: text('repick').notNull(),
    points: text('points').notNull(),
    carried: text('carried').notNull(),
  },
  (table) => [index('roster_conversions_user_id_idx').on(table.userId)],
)

export const rosterPointsRevisions = pgTable('roster_points_revisions', {
  revision: text('revision').primaryKey(),
  order: integer('order').notNull(),
})

export const rosterLoans = pgTable(
  'roster_loans',
  {
    key: text('key').primaryKey(),
    rosterId: text('roster_id').notNull(),
    ownerId: text('owner_id').notNull(),
    borrowerId: text('borrower_id').notNull(),
    lentAt: bigint('lent_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('roster_loans_roster_id_idx').on(table.rosterId), index('roster_loans_borrower_id_idx').on(table.borrowerId)],
)

export const sealedEvents = pgTable('sealed_events', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  format: text('format'),
  rosterLimit: integer('roster_limit'),
  allowances: text('allowances'),
  rounds: integer('rounds'),
  pointsBudget: integer('points_budget'),
  playsAt: bigint('plays_at', { mode: 'bigint' }),
  sealBy: bigint('seal_by', { mode: 'bigint' }),
  createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
  revealedAt: bigint('revealed_at', { mode: 'bigint' }),
  revealedBy: text('revealed_by'),
  soloPoints: integer('solo_points'),
  allyPoints: integer('ally_points'),
  remindedAt: bigint('reminded_at', { mode: 'bigint' }),
  sharedPoints: boolean('shared_points'),
  roundEndsAt: bigint('round_ends_at', { mode: 'bigint' }),
  scheduleFirst: boolean('schedule_first'),
  clockLimitMinutes: integer('clock_limit_minutes'),
  teamSize: integer('team_size'),
  teamScoring: text('team_scoring'),
  sideLocks: text('side_locks'),
})

export const tournaments = pgTable(
  'tournaments',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    eventId: text('event_id').notNull().unique(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    visibility: text('visibility').notNull(),
    admission: text('admission').notNull(),
    playerLimit: integer('player_limit'),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('tournaments_owner_id_idx').on(table.ownerId)],
)

export const tournamentAdmins = pgTable(
  'tournament_admins',
  {
    key: text('key').primaryKey(),
    tournamentId: text('tournament_id').notNull(),
    userId: text('user_id').notNull(),
    addedAt: bigint('added_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('tournament_admins_tournament_id_idx').on(table.tournamentId), index('tournament_admins_user_id_idx').on(table.userId)],
)

export const hiddenListGames = pgTable(
  'hidden_list_games',
  {
    eventId: text('event_id').primaryKey(),
    groupId: text('group_id').notNull(),
    creatorId: text('creator_id').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    timeZone: text('time_zone'),
    supersededAt: bigint('superseded_at', { mode: 'bigint' }),
    leagueId: text('league_id'),
    /** Which of each player's lists, from 1, it holds in a list elimination league, which owns one per list. */
    leagueSlot: integer('league_slot'),
  },
  (table) => [index('hidden_list_games_group_id_idx').on(table.groupId)],
)

export const roundPairings = pgTable(
  'round_pairings',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    round: integer('round').notNull(),
    table: integer('table').notNull(),
    aId: text('a_id').notNull(),
    bId: text('b_id'),
    battleId: text('battle_id'),
    /** The list each player brings to a list elimination fixture, secret until both are chosen. */
    aList: integer('a_list'),
    bList: integer('b_list'),
  },
  (table) => [index('round_pairings_event_id_idx').on(table.eventId)],
)

export const eventBattlefields = pgTable(
  'event_battlefields',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    round: integer('round').notNull(),
    table: integer('table').notNull(),
    patternId: text('pattern_id').notNull(),
    terrainLayoutId: text('terrain_layout_id').notNull(),
  },
  (table) => [index('event_battlefields_event_id_idx').on(table.eventId)],
)

export const pastGroupLeagues = pgTable(
  'past_group_leagues',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').notNull(),
    publishedAt: bigint('published_at', { mode: 'bigint' }).notNull(),
    endedAt: bigint('ended_at', { mode: 'bigint' }).notNull(),
    players: text('players').notNull(),
    listsEach: integer('lists_each'),
  },
  (table) => [index('past_group_leagues_group_id_idx').on(table.groupId)],
)

export const sealedEventEntries = pgTable(
  'sealed_event_entries',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    userId: text('user_id').notNull(),
    status: text('status').notNull(),
    joinedAt: bigint('joined_at', { mode: 'bigint' }).notNull(),
    rosterId: text('roster_id'),
    rosterName: text('roster_name'),
    rosterSnapshot: text('roster_snapshot'),
    submittedAt: bigint('submitted_at', { mode: 'bigint' }),
    requiredLimit: integer('required_limit'),
    teamId: text('team_id'),
    droppedAt: bigint('dropped_at', { mode: 'bigint' }),
    checkedInAt: bigint('checked_in_at', { mode: 'bigint' }),
    squadId: text('squad_id'),
    unsealedAt: bigint('unsealed_at', { mode: 'bigint' }),
    /** A whole plan by the snapshot's unit keys (`EntryPlan`), set after the reveal; absent keeps the one the list was sealed with. */
    startingPlan: text('starting_plan'),
  },
  (table) => [index('sealed_event_entries_event_id_idx').on(table.eventId), index('sealed_event_entries_user_id_idx').on(table.userId)],
)

export const eventSquads = pgTable(
  'event_squads',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    name: text('name').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('event_squads_event_id_idx').on(table.eventId)],
)

export const squadMatches = pgTable(
  'squad_matches',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    round: integer('round').notNull(),
    table: integer('table').notNull(),
    aId: text('a_id').notNull(),
    bId: text('b_id'),
  },
  (table) => [index('squad_matches_event_id_idx').on(table.eventId)],
)

export const squadPicks = pgTable(
  'squad_picks',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    round: integer('round').notNull(),
    table: integer('table').notNull(),
    squadId: text('squad_id').notNull(),
    step: integer('step').notNull(),
    userIds: text('user_ids').notNull(),
  },
  (table) => [index('squad_picks_event_id_idx').on(table.eventId)],
)

export const sealedEventTeams = pgTable(
  'sealed_event_teams',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    teamId: text('team_id').notNull(),
    disposition: text('disposition').notNull(),
  },
  (table) => [index('sealed_event_teams_event_id_idx').on(table.eventId)],
)

export const sealedEventTeamWarlords = pgTable(
  'sealed_event_team_warlords',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    teamId: text('team_id').notNull(),
    userId: text('user_id').notNull(),
  },
  (table) => [index('sealed_event_team_warlords_event_id_idx').on(table.eventId)],
)

export const sealedEventRosterSharing = pgTable(
  'sealed_event_roster_sharing',
  {
    key: text('key').primaryKey(),
    eventId: text('event_id').notNull(),
    userId: text('user_id').notNull(),
    rosterId: text('roster_id'),
  },
  (table) => [
    index('sealed_event_roster_sharing_event_id_idx').on(table.eventId),
    index('sealed_event_roster_sharing_user_id_idx').on(table.userId),
  ],
)

export const eventBattles = pgTable(
  'event_battles',
  {
    battleId: text('battle_id').primaryKey(),
    eventId: text('event_id').notNull(),
  },
  (table) => [index('event_battles_event_id_idx').on(table.eventId)],
)

export const groups = pgTable(
  'groups',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    /** The token its link had before it was replaced. It leads only its members to the group, and lets nobody join. */
    formerToken: text('former_token').unique(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    /** Always `private` and `automatic`: the trigger `groups_keep_private` sets both on every write. */
    visibility: text('visibility').notNull(),
    admission: text('admission').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('groups_owner_id_idx').on(table.ownerId)],
)

export const groupMembers = pgTable(
  'group_members',
  {
    key: text('key').primaryKey(),
    groupId: text('group_id').notNull(),
    userId: text('user_id').notNull(),
    status: text('status').notNull(),
    role: text('role').notNull(),
    joinedAt: bigint('joined_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('group_members_group_id_idx').on(table.groupId), index('group_members_user_id_idx').on(table.userId)],
)

export const groupLeagues = pgTable('group_leagues', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().unique(),
  seed: bigint('seed', { mode: 'number' }).notNull(),
  createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
  publishedAt: bigint('published_at', { mode: 'bigint' }),
  deadlines: text('deadlines'),
  remindedDeadlines: text('reminded_deadlines'),
  clockLimitMinutes: integer('clock_limit_minutes'),
  /** `pending` until its completion is announced, then `sent`; absent on a league published before announcements, which is announced only if seen unfinished first. */
  completionNotice: text('completion_notice'),
  /** How many lists each player brings to a list elimination league; absent for a round robin. */
  listsEach: integer('lists_each'),
  listVariety: text('list_variety'),
  /** The latest finished round its organizers were told to follow with another. */
  roundNotice: integer('round_notice'),
})

export const groupLeaguePlayers = pgTable(
  'group_league_players',
  {
    key: text('key').primaryKey(),
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    joinedAt: bigint('joined_at', { mode: 'bigint' }).notNull(),
    withdrawn: boolean('withdrawn').notNull(),
  },
  (table) => [index('group_league_players_league_id_idx').on(table.leagueId), index('group_league_players_user_id_idx').on(table.userId)],
)

export const groupBattles = pgTable(
  'group_battles',
  {
    battleId: text('battle_id').primaryKey(),
    groupId: text('group_id').notNull(),
  },
  (table) => [index('group_battles_group_id_idx').on(table.groupId)],
)

export const battleSummaries = pgTable(
  'battle_summaries',
  {
    battleId: text('battle_id').primaryKey(),
    /** When the battle last had a command, or its creation before its first. */
    at: bigint('at', { mode: 'bigint' }).notNull(),
    begun: boolean('begun').notNull(),
    finishedAt: bigint('finished_at', { mode: 'bigint' }),
    /** The `BATTLE_DIGEST_VERSION` that folded `digest`. */
    version: integer('version').notNull(),
    digest: text('digest').notNull(),
  },
  (table) => [index('battle_summaries_at_idx').on(table.at, table.battleId)],
)

export const battleChanges = pgTable(
  'battle_changes',
  {
    battleId: text('battle_id').primaryKey(),
    revision: bigint('revision', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('battle_changes_revision_idx').on(table.revision)],
)

export const battleResults = pgTable(
  'battle_results',
  {
    battleId: text('battle_id').primaryKey(),
    finishedAt: bigint('finished_at', { mode: 'bigint' }).notNull(),
    result: text('result').notNull(),
    /** The most one side scored by hand before the battle dealt its missions; null where none did. Beside `result` as no rating reads it. */
    handPoints: integer('hand_points'),
    /** From the start of play to the last command; null for a score entered without a game tracked here. */
    playedMs: bigint('played_ms', { mode: 'bigint' }),
  },
  (table) => [index('battle_results_finished_at_idx').on(table.finishedAt)],
)

/**
 * The battles and players an administrator keeps off the leaderboard. A decision about the ranking rather than about the
 * battle, so it never enters a log; deleting the row puts the battle or player back.
 */
export const leaderboardExclusions = pgTable('leaderboard_exclusions', {
  /** `exclusionKey` of the kind and subject. */
  key: text('key').primaryKey(),
  kind: text('kind', { enum: ['battle', 'player'] }).notNull(),
  /** The battle's or player's ID. */
  subjectId: text('subject_id').notNull(),
  /** The administrator who decided it, for administrators only; null once their account is deleted. */
  excludedBy: text('excluded_by'),
  excludedAt: bigint('excluded_at', { mode: 'bigint' }).notNull(),
})

/** Battles an administrator judged fine, which leaves them out of the leaderboard check while no reason beyond `reasons` applies. */
export const leaderboardReviews = pgTable('leaderboard_reviews', {
  battleId: text('battle_id').primaryKey(),
  /** The `hintKey` of every reason the battle was listed for as it was judged. */
  reasons: text('reasons').array().notNull(),
  /** The administrator who judged it, for administrators only; null once their account is deleted. */
  reviewedBy: text('reviewed_by'),
  reviewedAt: bigint('reviewed_at', { mode: 'bigint' }).notNull(),
})

export const ratingSteps = pgTable(
  'rating_steps',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    playerId: text('player_id').notNull(),
    holder: text('holder').notNull(),
    table: text('table').notNull(),
    finishedAt: bigint('finished_at', { mode: 'bigint' }).notNull(),
    mu: doublePrecision('mu').notNull(),
    sigma: doublePrecision('sigma').notNull(),
    rating: integer('rating').notNull(),
    change: integer('change').notNull(),
    battles: integer('battles').notNull(),
    won: integer('won').notNull(),
    lost: integer('lost').notNull(),
    drawn: integer('drawn').notNull(),
    points: doublePrecision('points').notNull(),
  },
  (table) => [
    index('rating_steps_battle_id_idx').on(table.battleId),
    index('rating_steps_player_id_idx').on(table.playerId),
    index('rating_steps_holder_idx').on(table.holder),
    index('rating_steps_finished_at_idx').on(table.finishedAt),
  ],
)

export const standings = pgTable(
  'standings',
  {
    holder: text('holder').primaryKey(),
    table: text('table').notNull(),
    playerId: text('player_id').notNull(),
    battleId: text('battle_id').notNull(),
    finishedAt: bigint('finished_at', { mode: 'bigint' }).notNull(),
    mu: doublePrecision('mu').notNull(),
    sigma: doublePrecision('sigma').notNull(),
    rating: integer('rating').notNull(),
    battles: integer('battles').notNull(),
    won: integer('won').notNull(),
    lost: integer('lost').notNull(),
    drawn: integer('drawn').notNull(),
    points: doublePrecision('points').notNull(),
  },
  (table) => [index('standings_table_idx').on(table.table), index('standings_player_id_idx').on(table.playerId)],
)

export const derivedState = pgTable('derived_state', {
  name: text('name').primaryKey(),
  cursor: bigint('cursor', { mode: 'bigint' }).notNull(),
  seen: bigint('seen', { mode: 'bigint' }).notNull(),
  version: text('version').notNull(),
  ratings: text('ratings').notNull(),
  versionsAt: bigint('versions_at', { mode: 'bigint' }).notNull(),
  ratingsFrom: bigint('ratings_from', { mode: 'bigint' }),
  replays: bigint('replays', { mode: 'bigint' }).notNull(),
  holder: text('holder').notNull(),
  heldUntil: bigint('held_until', { mode: 'bigint' }).notNull(),
})

export const achievementChecks = pgTable('achievement_checks', {
  userId: text('user_id').primaryKey(),
  revision: bigint('revision', { mode: 'bigint' }).notNull(),
  checked: bigint('checked', { mode: 'bigint' }).notNull(),
  quiet: boolean('quiet').notNull(),
})

export const earnedAchievements = pgTable(
  'earned_achievements',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    achievementId: text('achievement_id').notNull(),
    earnedAt: bigint('earned_at', { mode: 'bigint' }),
    held: boolean('held').notNull(),
    seen: boolean('seen').notNull(),
  },
  (table) => [index('earned_achievements_user_id_idx').on(table.userId)],
)

export const collectionStock = pgTable(
  'collection_stock',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    lot: text('lot').notNull(),
  },
  (table) => [index('collection_stock_user_id_idx').on(table.userId)],
)

export const collection = pgTable(
  'collection',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    entryId: text('entry_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
    models: integer('models'),
    built: integer('built'),
    painted: integer('painted'),
    countsAs: text('counts_as').array(),
  },
  (table) => [index('collection_user_id_idx').on(table.userId)],
)

export const collectionWishes = pgTable(
  'collection_wish',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    entryId: text('entry_id').notNull(),
    wanted: integer('wanted').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('collection_wish_user_id_idx').on(table.userId)],
)

export const collectionPhotoLikes = pgTable(
  'collection_photo_like',
  {
    key: text('key').primaryKey(),
    photoId: text('photo_id').notNull(),
    userId: text('user_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('collection_photo_like_photo_id_idx').on(table.photoId), index('collection_photo_like_user_id_idx').on(table.userId)],
)

export const collectionPhotoDeletions = pgTable('collection_photo_deletion', {
  photoId: text('photo_id').primaryKey(),
})

export const favouriteFactions = pgTable(
  'favourite_factions',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    catalogueId: text('catalogue_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('favourite_factions_user_id_idx').on(table.userId)],
)

export const practiceOpponents = pgTable('practice_opponents', {
  userId: text('user_id').primaryKey(),
})

export const favouriteDetachments = pgTable(
  'favourite_detachments',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    catalogueId: text('catalogue_id').notNull(),
    detachmentId: text('detachment_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('favourite_detachments_user_id_idx').on(table.userId)],
)

export const favouriteDatasheets = pgTable(
  'favourite_datasheets',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    entryId: text('entry_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('favourite_datasheets_user_id_idx').on(table.userId)],
)

/**
 * Discover lists a player keeps to come back to: a bookmark of the list as its source shows it, never a copy. `key` is
 * the player and `listKey` (`discoverListKey`), so a list is saved once; `list` is the `DiscoverList` it reads.
 */
export const savedLists = pgTable(
  'saved_lists',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    listKey: text('list_key').notNull(),
    list: text('list').notNull(),
    savedAt: bigint('saved_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('saved_lists_user_id_idx').on(table.userId)],
)

/**
 * A player's deployment plans, each for one roster on one mission layout: where its models stand (`placements`, the
 * `deploymentPlacements` JSON) in one side's zone. `rosterUnits` fingerprints the roster's picks when it was saved, so a
 * plan reads as stale once its units change, and never for a lock, rename or visibility change. `layoutFingerprint`
 * fingerprints the battlefield its models were placed on (`battlefieldDigest`), so it reads as stale once the layout is
 * revised; null for a plan saved before it was stored, which reads against `LEGACY_PLAN_BATTLEFIELDS`.
 * Owner-only; a plan goes with its roster or its owner's account.
 */
export const deploymentPlans = pgTable(
  'deployment_plans',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    rosterId: text('roster_id').notNull(),
    rosterUnits: text('roster_units').notNull(),
    layoutId: text('layout_id').notNull(),
    layoutFingerprint: text('layout_fingerprint'),
    side: text('side').notNull(),
    name: text('name').notNull(),
    placements: text('placements').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    savedAt: bigint('saved_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('deployment_plans_user_id_idx').on(table.userId), index('deployment_plans_roster_id_idx').on(table.rosterId)],
)

export const unitLoadouts = pgTable(
  'unit_loadouts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    catalogueId: text('catalogue_id').notNull(),
    pick: text('pick').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    joined: text('joined'),
  },
  (table) => [index('unit_loadouts_user_id_idx').on(table.userId)],
)

export const recentMatchups = pgTable(
  'recent_matchups',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    shared: text('shared').notNull(),
    attacker: text('attacker').notNull(),
    defender: text('defender').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('recent_matchups_user_id_idx').on(table.userId)],
)

export const abilityReminders = pgTable(
  'ability_reminders',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    reminder: text('reminder').notNull(),
    updatedAt: bigint('updated_at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('ability_reminders_user_id_idx').on(table.userId)],
)

export const publicRevisions = pgTable('public_revisions', {
  scope: text('scope').primaryKey(),
  revision: bigint('revision', { mode: 'bigint' }).notNull(),
})

export const rosterSync = pgTable(
  'roster_sync',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    operationId: text('operation_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    version: bigint('version', { mode: 'bigint' }).notNull(),
    deleted: boolean('deleted').notNull(),
  },
  (table) => [index('roster_sync_user_id_idx').on(table.userId)],
)

export const syncReceipts = pgTable(
  'sync_receipts',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    fingerprint: text('fingerprint').notNull(),
    createdAt: bigint('created_at', { mode: 'bigint' }).notNull(),
    result: text('result').notNull(),
    outcome: text('outcome').notNull(),
    message: text('message').notNull(),
  },
  (table) => [index('sync_receipts_owner_idx').on(table.owner)],
)

export const rosterEngagement = pgTable(
  'roster_engagement',
  {
    key: text('key').primaryKey(),
    listKey: text('list_key').notNull(),
    reader: text('reader').notNull(),
    list: text('list').notNull(),
    kept: boolean('kept').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
  },
  (table) => [index('roster_engagement_list_key_idx').on(table.listKey), index('roster_engagement_reader_idx').on(table.reader)],
)

export const collectionPhotos = pgTable(
  'collection_photo',
  {
    photoId: text('photo_id').primaryKey(),
    key: text('key').notNull(),
    userId: text('user_id').notNull(),
    entryId: text('entry_id').notNull(),
    at: bigint('at', { mode: 'bigint' }).notNull(),
    /** How many `collection_photo_like` rows name this photo, kept in the same transactions. */
    likes: integer('likes'),
    /** `held` from a player's report until an administrator keeps it; a report on a `kept` photo makes it `flagged`, still shown, until kept again. */
    review: text('review'),
  },
  (table) => [
    index('collection_photo_row').on(table.key),
    index('collection_photo_user_id_idx').on(table.userId),
    index('collection_photo_entry_id_idx').on(table.entryId),
  ],
)
