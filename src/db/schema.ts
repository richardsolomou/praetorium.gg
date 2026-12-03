import { sql } from 'drizzle-orm'
import { bigint, boolean, doublePrecision, index, integer, pgSequence, pgTable, smallint, text, uniqueIndex } from 'drizzle-orm/pg-core'

// Product data, column for column the SpacetimeDB module's tables (`spacetimedb/src/productSchema.ts`), keys included,
// so the port reads the same rows. JSON documents stay text because every reader parses them through its zod schema.
// The module's lazily filled battle caches (`battle_activity`, `battle_starts`, `battle_finishes`, `battle_digests`,
// `battle_feed_order`, `battle_feed_state`) are one `battle_digests` row here, and its revision rows are realtime
// publications instead. The retired `collection_stock` and `sealed_event_roster_sharing` are applied by the import
// and not kept.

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
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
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
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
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
    joinedAt: bigint('joined_at', { mode: 'number' }),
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
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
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
  at: bigint('at', { mode: 'number' }).notNull(),
})

export const notices = pgTable(
  'notices',
  {
    id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
    userId: text('user_id').notNull(),
    notice: text('notice').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
    readAt: bigint('read_at', { mode: 'number' }),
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
    at: bigint('at', { mode: 'number' }).notNull(),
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
    at: bigint('at', { mode: 'number' }).notNull(),
  },
  (table) => [index('battle_choices_user_id_idx').on(table.userId)],
)

export const rosterFolders = pgTable('roster_folders', {
  userId: text('user_id').primaryKey(),
  folders: text('folders').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
})

export const playerDefaults = pgTable('player_defaults', {
  userId: text('user_id').primaryKey(),
  rosterVisibility: text('roster_visibility').notNull(),
  battleSize: integer('battle_size').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
})

export const pushTokens = pgTable(
  'push_tokens',
  {
    token: text('token').primaryKey(),
    userId: text('user_id').notNull(),
    platform: text('platform').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    lastSeenAt: bigint('last_seen_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('push_tokens_user_id_idx').on(table.userId)],
)

export const webPushSubscriptions = pgTable(
  'web_push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    userId: text('user_id').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    lastSeenAt: bigint('last_seen_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('web_push_subscriptions_user_id_idx').on(table.userId)],
)

export const friendships = pgTable(
  'friendships',
  {
    key: text('key').primaryKey(),
    requesterId: text('requester_id').notNull(),
    addresseeId: text('addressee_id').notNull(),
    requestedAt: bigint('requested_at', { mode: 'number' }).notNull(),
    acceptedAt: bigint('accepted_at', { mode: 'number' }),
  },
  (table) => [index('friendships_requester_id_idx').on(table.requesterId), index('friendships_addressee_id_idx').on(table.addresseeId)],
)

export const friendInvites = pgTable('friend_invites', {
  token: text('token').primaryKey(),
  inviterId: text('inviter_id').notNull().unique(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
})

export const calendarFeeds = pgTable('calendar_feeds', {
  token: text('token').primaryKey(),
  userId: text('user_id').notNull().unique(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
})

export const commands = pgTable(
  'commands',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    seq: integer('seq').notNull(),
    userId: text('user_id').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
    body: text('body').notNull(),
    /** The offline operation that appended this command, copied from the body's `$sync`, so a repeat finds it by index. */
    operationId: text('operation_id'),
  },
  (table) => [
    uniqueIndex('commands_battle_id_seq_idx').on(table.battleId, table.seq),
    uniqueIndex('commands_battle_id_operation_id_idx')
      .on(table.battleId, table.operationId)
      .where(sql`${table.operationId} is not null`),
    index('commands_user_id_idx').on(table.userId),
  ],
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
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    automaticName: boolean('automatic_name'),
    baseRosterId: text('base_roster_id'),
    locked: boolean('locked'),
    pointsBudget: integer('points_budget'),
    copiedFromRosterId: text('copied_from_roster_id'),
    archived: boolean('archived'),
    sharingDeclined: boolean('sharing_declined'),
    printedDefaults: boolean('printed_defaults'),
    /** How many units the picks hold, written on save so a list of summaries never parses picks. */
    unitCount: integer('unit_count'),
  },
  (table) => [
    index('rosters_user_id_created_at_idx').on(table.userId, table.createdAt.desc()),
    index('rosters_visibility_idx').on(table.visibility),
  ],
)

export const rosterPointsMarks = pgTable(
  'roster_points_marks',
  {
    rosterId: text('roster_id').primaryKey(),
    userId: text('user_id').notNull(),
    revision: text('revision').notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    points: integer('points').notNull(),
  },
  (table) => [index('roster_points_marks_user_id_idx').on(table.userId)],
)

export const rosterConversions = pgTable(
  'roster_conversions',
  {
    rosterId: text('roster_id').primaryKey(),
    userId: text('user_id').notNull(),
    convertedAt: bigint('converted_at', { mode: 'number' }).notNull(),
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
    lentAt: bigint('lent_at', { mode: 'number' }).notNull(),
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
  playsAt: bigint('plays_at', { mode: 'number' }),
  sealBy: bigint('seal_by', { mode: 'number' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  revealedAt: bigint('revealed_at', { mode: 'number' }),
  revealedBy: text('revealed_by'),
  soloPoints: integer('solo_points'),
  allyPoints: integer('ally_points'),
  remindedAt: bigint('reminded_at', { mode: 'number' }),
  sharedPoints: boolean('shared_points'),
  roundEndsAt: bigint('round_ends_at', { mode: 'number' }),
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
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('tournaments_owner_id_idx').on(table.ownerId)],
)

export const tournamentAdmins = pgTable(
  'tournament_admins',
  {
    key: text('key').primaryKey(),
    tournamentId: text('tournament_id').notNull(),
    userId: text('user_id').notNull(),
    addedAt: bigint('added_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('tournament_admins_tournament_id_idx').on(table.tournamentId), index('tournament_admins_user_id_idx').on(table.userId)],
)

export const hiddenListGames = pgTable(
  'hidden_list_games',
  {
    eventId: text('event_id').primaryKey(),
    groupId: text('group_id').notNull(),
    creatorId: text('creator_id').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    timeZone: text('time_zone'),
    supersededAt: bigint('superseded_at', { mode: 'number' }),
    leagueId: text('league_id'),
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
    publishedAt: bigint('published_at', { mode: 'number' }).notNull(),
    endedAt: bigint('ended_at', { mode: 'number' }).notNull(),
    players: text('players').notNull(),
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
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
    rosterId: text('roster_id'),
    rosterName: text('roster_name'),
    rosterSnapshot: text('roster_snapshot'),
    submittedAt: bigint('submitted_at', { mode: 'number' }),
    requiredLimit: integer('required_limit'),
    teamId: text('team_id'),
    droppedAt: bigint('dropped_at', { mode: 'number' }),
    checkedInAt: bigint('checked_in_at', { mode: 'number' }),
    squadId: text('squad_id'),
    unsealedAt: bigint('unsealed_at', { mode: 'number' }),
  },
  (table) => [index('sealed_event_entries_event_id_idx').on(table.eventId), index('sealed_event_entries_user_id_idx').on(table.userId)],
)

export const eventSquads = pgTable(
  'event_squads',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    name: text('name').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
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
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    visibility: text('visibility').notNull(),
    admission: text('admission').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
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
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('group_members_group_id_idx').on(table.groupId), index('group_members_user_id_idx').on(table.userId)],
)

export const groupLeagues = pgTable('group_leagues', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().unique(),
  seed: bigint('seed', { mode: 'number' }).notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  publishedAt: bigint('published_at', { mode: 'number' }),
  deadlines: text('deadlines'),
  remindedDeadlines: text('reminded_deadlines'),
  clockLimitMinutes: integer('clock_limit_minutes'),
})

export const groupLeaguePlayers = pgTable(
  'group_league_players',
  {
    key: text('key').primaryKey(),
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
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

/** Hands out `battle_changes.revision` without a shared counter row that every battle write would queue on. */
export const battleChangeRevision = pgSequence('battle_change_revision')

export const battleChanges = pgTable(
  'battle_changes',
  {
    battleId: text('battle_id').primaryKey(),
    revision: bigint('revision', { mode: 'number' }).notNull(),
  },
  (table) => [index('battle_changes_revision_idx').on(table.revision)],
)

export const battleResults = pgTable(
  'battle_results',
  {
    battleId: text('battle_id').primaryKey(),
    finishedAt: bigint('finished_at', { mode: 'number' }).notNull(),
    finishedDay: integer('finished_day').notNull(),
    result: text('result').notNull(),
  },
  (table) => [index('battle_results_finished_day_idx').on(table.finishedDay)],
)

export const ratingSteps = pgTable(
  'rating_steps',
  {
    key: text('key').primaryKey(),
    battleId: text('battle_id').notNull(),
    playerId: text('player_id').notNull(),
    holder: text('holder').notNull(),
    table: text('table').notNull(),
    finishedAt: bigint('finished_at', { mode: 'number' }).notNull(),
    finishedDay: integer('finished_day').notNull(),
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
    index('rating_steps_finished_day_idx').on(table.finishedDay),
  ],
)

export const standings = pgTable(
  'standings',
  {
    holder: text('holder').primaryKey(),
    table: text('table').notNull(),
    playerId: text('player_id').notNull(),
    battleId: text('battle_id').notNull(),
    finishedAt: bigint('finished_at', { mode: 'number' }).notNull(),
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
  cursor: bigint('cursor', { mode: 'number' }).notNull(),
  seen: bigint('seen', { mode: 'number' }).notNull(),
  version: text('version').notNull(),
  ratings: text('ratings').notNull(),
  versionsAt: bigint('versions_at', { mode: 'number' }).notNull(),
  ratingsFrom: bigint('ratings_from', { mode: 'number' }),
  replays: bigint('replays', { mode: 'number' }).notNull(),
  holder: text('holder').notNull(),
  heldUntil: bigint('held_until', { mode: 'number' }).notNull(),
})

export const achievementChecks = pgTable('achievement_checks', {
  userId: text('user_id').primaryKey(),
  revision: bigint('revision', { mode: 'number' }).notNull(),
  checked: bigint('checked', { mode: 'number' }).notNull(),
  quiet: boolean('quiet').notNull(),
})

export const earnedAchievements = pgTable(
  'earned_achievements',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    achievementId: text('achievement_id').notNull(),
    earnedAt: bigint('earned_at', { mode: 'number' }),
    held: boolean('held').notNull(),
    seen: boolean('seen').notNull(),
  },
  (table) => [index('earned_achievements_user_id_idx').on(table.userId)],
)

export const collection = pgTable(
  'collection',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    entryId: text('entry_id').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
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
    at: bigint('at', { mode: 'number' }).notNull(),
  },
  (table) => [index('collection_wish_user_id_idx').on(table.userId)],
)

export const collectionPhotoLikes = pgTable(
  'collection_photo_like',
  {
    key: text('key').primaryKey(),
    photoId: text('photo_id').notNull(),
    userId: text('user_id').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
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
    at: bigint('at', { mode: 'number' }).notNull(),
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
    at: bigint('at', { mode: 'number' }).notNull(),
  },
  (table) => [index('favourite_detachments_user_id_idx').on(table.userId)],
)

export const favouriteDatasheets = pgTable(
  'favourite_datasheets',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    entryId: text('entry_id').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
  },
  (table) => [index('favourite_datasheets_user_id_idx').on(table.userId)],
)

export const unitLoadouts = pgTable(
  'unit_loadouts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    catalogueId: text('catalogue_id').notNull(),
    pick: text('pick').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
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
    at: bigint('at', { mode: 'number' }).notNull(),
  },
  (table) => [index('recent_matchups_user_id_idx').on(table.userId)],
)

export const abilityReminders = pgTable(
  'ability_reminders',
  {
    key: text('key').primaryKey(),
    userId: text('user_id').notNull(),
    reminder: text('reminder').notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('ability_reminders_user_id_idx').on(table.userId)],
)

export const rosterSync = pgTable(
  'roster_sync',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    operationId: text('operation_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    version: bigint('version', { mode: 'number' }).notNull(),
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
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    result: text('result').notNull(),
    outcome: text('outcome').notNull(),
    message: text('message').notNull(),
  },
  (table) => [index('sync_receipts_owner_created_at_idx').on(table.owner, table.createdAt)],
)

export const rosterEngagement = pgTable(
  'roster_engagement',
  {
    key: text('key').primaryKey(),
    listKey: text('list_key').notNull(),
    reader: text('reader').notNull(),
    list: text('list').notNull(),
    kept: boolean('kept').notNull(),
    at: bigint('at', { mode: 'number' }).notNull(),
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
    at: bigint('at', { mode: 'number' }).notNull(),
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

/**
 * What every list outside a battle reads of it, written in the transaction that changes its log or seats and never on
 * read. `seq` is the log's length, since sequences have no gaps; `digest` is `src/core/battleDigest.ts`'s, valid while
 * `digestKey` matches the seats and `seq` it was folded from.
 */
export const battleDigests = pgTable(
  'battle_digests',
  {
    battleId: text('battle_id').primaryKey(),
    seq: integer('seq').notNull(),
    /** The last command's time, or the battle's creation before any; the feeds order by it. */
    at: bigint('at', { mode: 'number' }).notNull(),
    begun: boolean('begun').notNull(),
    finishedAt: bigint('finished_at', { mode: 'number' }),
    digestKey: text('digest_key').notNull(),
    digest: text('digest').notNull(),
  },
  (table) => [index('battle_digests_at_idx').on(table.at.desc(), table.battleId.desc())],
)
