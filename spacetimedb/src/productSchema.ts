import { table, t } from 'spacetimedb/server'

const userOnboarding = table(
  { name: 'user_onboarding' },
  {
    userId: t.string().primaryKey(),
    welcomed: t.bool(),
  },
)

const userOnboardingTasks = table(
  { name: 'user_onboarding_tasks' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    task: t.string(),
    state: t.string(),
  },
)

const battles = table(
  { name: 'battles' },
  {
    id: t.string().primaryKey(),
    token: t.string().unique(),
    createdAt: t.u64(),
  },
)

/** A battle copied from another tracker, keyed by the source and its own battle id so it is copied once, whichever of its players brings it. */
const battleImports = table(
  { name: 'battle_imports' },
  {
    battleId: t.string().primaryKey(),
    key: t.string().unique(),
  },
)

/** Which source player sat in each seat of a copied battle, so the seat can find its player's account whenever they link one. */
const importedSeats = table(
  { name: 'imported_seats' },
  {
    key: t.string().primaryKey(),
    battleId: t.string().index('btree'),
    player: t.string().index('btree'),
  },
)

/** An account on another tracker that a player proved is theirs, keyed by `externalPlayerKey`. */
const externalAccounts = table(
  { name: 'external_accounts' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    name: t.string(),
  },
)

const battleUsers = table(
  { name: 'battle_users' },
  {
    key: t.string().primaryKey(),
    battleId: t.string().index('btree'),
    userId: t.string().index('btree'),
    side: t.u8(),
    joinedAt: t.u64(),
    /** Set only on a guest's seat: the name its host gave someone without an account. */
    guestName: t.option(t.string()).default(undefined),
    /** Set only on an account that claimed a guest seat: the seat its commands were logged as, which every read resolves to this account. */
    claimedSeat: t.option(t.string()).default(undefined),
  },
)

/**
 * The link a host shares so a guest can play their own seat, and the one device that took it.
 * Only a hash of the device's secret is kept, so reading this table never lets anyone act as the guest.
 */
const guestSeats = table(
  { name: 'guest_seats' },
  {
    seatId: t.string().primaryKey(),
    battleId: t.string().index('btree'),
    invite: t.string().unique(),
    deviceHash: t.option(t.string()),
    joinedAt: t.option(t.u64()),
  },
)

/**
 * A battle still being put together, which every list leaves out until each place is filled and each army chosen.
 * The row goes once that happens, and comes back if its creator reopens a place before the battle starts.
 */
const battleDrafts = table(
  { name: 'battle_drafts' },
  {
    battleId: t.string().primaryKey(),
    userId: t.string().index('btree'),
    /** Whether the battle was listed before it reopened, so filling it again does not count as a new battle. */
    listed: t.bool().default(false),
  },
)

/**
 * The unconfirmed answers to the scoring prompt open now for one player's side, shared by every seated phone so they
 * survive leaving the battle and any phone can carry on pressing. Not battle state: the row goes as soon as the battle
 * leaves the moment it was written for.
 */
const scoringDrafts = table(
  { name: 'scoring_drafts' },
  {
    key: t.string().primaryKey(),
    battleId: t.string().index('btree'),
    playerId: t.string(),
    body: t.string(),
    updatedAt: t.u64(),
  },
)

/** The link that lets an account join a battle's open places, and the friends invited with it. */
const battleInvites = table(
  { name: 'battle_invites' },
  {
    battleId: t.string().primaryKey(),
    invite: t.string().unique(),
    invitedIds: t.array(t.string()),
  },
)

const pushPreferences = table(
  { name: 'push_preferences' },
  {
    userId: t.string().primaryKey(),
    enabled: t.bool(),
    at: t.u64(),
  },
)

/** A notice kept for its recipient; `notice` is its subject and actor as JSON, named only when it is read. */
const notices = table(
  { name: 'notices' },
  {
    id: t.u64().primaryKey().autoInc(),
    userId: t.string().index('btree'),
    notice: t.string(),
    at: t.u64(),
    readAt: t.option(t.u64()),
  },
)

const listFilterPreferences = table(
  { name: 'list_filter_preferences' },
  {
    id: t.string().primaryKey(),
    userId: t.string().index('btree'),
    scope: t.string(),
    preferences: t.string(),
    at: t.u64(),
  },
)

/** A player's in-battle picks for one list or battle, as one `battleChoicePicksSchema` document. */
const battleChoices = table(
  { name: 'battle_choices' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    scope: t.string(),
    picks: t.string(),
    at: t.u64(),
  },
)

/** A player's roster folders and which list is filed in each, as one `rosterFoldersSchema` document. */
const rosterFolders = table(
  { name: 'roster_folders' },
  {
    userId: t.string().primaryKey(),
    folders: t.string(),
    at: t.u64(),
  },
)

const playerDefaults = table(
  { name: 'player_defaults' },
  {
    userId: t.string().primaryKey(),
    rosterVisibility: t.string(),
    battleSize: t.u32(),
    at: t.u64(),
  },
)

const pushTokens = table(
  { name: 'push_tokens' },
  {
    token: t.string().primaryKey(),
    userId: t.string().index('btree'),
    platform: t.string(),
    createdAt: t.u64(),
    lastSeenAt: t.u64(),
  },
)

const webPushSubscriptions = table(
  { name: 'web_push_subscriptions' },
  {
    endpoint: t.string().primaryKey(),
    userId: t.string().index('btree'),
    p256dh: t.string(),
    auth: t.string(),
    createdAt: t.u64(),
    lastSeenAt: t.u64(),
  },
)

const friendships = table(
  { name: 'friendships' },
  {
    key: t.string().primaryKey(),
    requesterId: t.string().index('btree'),
    addresseeId: t.string().index('btree'),
    requestedAt: t.u64(),
    acceptedAt: t.option(t.u64()),
  },
)

const friendInvites = table(
  { name: 'friend_invites' },
  {
    token: t.string().primaryKey(),
    inviterId: t.string().unique(),
    createdAt: t.u64(),
  },
)

/** A player's calendar feed address, at most one each; replacing it retires the old address. */
const calendarFeeds = table(
  { name: 'calendar_feeds' },
  {
    token: t.string().primaryKey(),
    userId: t.string().unique(),
    createdAt: t.u64(),
  },
)

const commands = table(
  { name: 'commands' },
  {
    key: t.string().primaryKey(),
    battleId: t.string().index('btree'),
    seq: t.u32(),
    userId: t.string().index('btree'),
    at: t.u64(),
    body: t.string(),
  },
)

const rosters = table(
  { name: 'rosters' },
  {
    id: t.string().primaryKey(),
    userId: t.string().index('btree'),
    name: t.string(),
    catalogueId: t.string(),
    detachmentId: t.option(t.string()),
    disposition: t.option(t.string()),
    limit: t.u32(),
    picks: t.string(),
    prep: t.option(t.string()),
    tags: t.string(),
    waivedRules: t.string(),
    optionalRules: t.string(),
    borrowedDetachmentId: t.option(t.string()),
    visibility: t.string().index('btree'),
    source: t.string(),
    createdAt: t.u64(),
    updatedAt: t.u64(),
    automaticName: t.option(t.bool()).default(undefined),
    baseRosterId: t.option(t.string()).default(undefined),
    locked: t.option(t.bool()).default(undefined),
    pointsBudget: t.option(t.u32()).default(undefined),
    copiedFromRosterId: t.option(t.string()).default(undefined),
    archived: t.option(t.bool()).default(undefined),
    /** The owner answered No thanks to sharing it, so no screen asks them to make it public again. */
    sharingDeclined: t.option(t.bool()).default(undefined),
    /** Saved by code that starts a choice on its printed default; `migrateStoredRoster` marks every older unit `floor`. */
    printedDefaults: t.option(t.bool()).default(undefined),
  },
)

/**
 * Each push recipient's list total as the army-data `revision` priced it, for the list as saved at `updatedAt`. The next
 * revision compares against it to tell the owner which totals its update changed, and replacing it records that it did.
 */
const rosterPointsMarks = table(
  { name: 'roster_points_marks' },
  {
    rosterId: t.string().primaryKey(),
    userId: t.string().index('btree'),
    revision: t.string(),
    updatedAt: t.u64(),
    points: t.u32(),
  },
)

/**
 * What a list's one move from a retired rules version to the current one changed, written with the move and never
 * edited, so its notice can still name what the retired rules held after they are gone. `repick`, `points` and
 * `carried` are the JSON of `rosterConversionRecordSchema`'s fields of those names.
 */
const rosterConversions = table(
  { name: 'roster_conversions' },
  {
    rosterId: t.string().primaryKey(),
    userId: t.string().index('btree'),
    convertedAt: t.u64(),
    pointsBefore: t.u32(),
    pointsAfter: t.u32(),
    dispositionBefore: t.option(t.string()),
    dispositionAfter: t.option(t.string()),
    repick: t.string(),
    points: t.string(),
    carried: t.string(),
  },
)

/** Each army-data revision that priced lists, in the order they first did; only the newest may replace a total. */
const rosterPointsRevisions = table(
  { name: 'roster_points_revisions' },
  {
    revision: t.string().primaryKey(),
    order: t.u32(),
  },
)

const rosterLoans = table(
  { name: 'roster_loans' },
  {
    key: t.string().primaryKey(),
    rosterId: t.string().index('btree'),
    ownerId: t.string(),
    borrowerId: t.string().index('btree'),
    lentAt: t.u64(),
  },
)

/**
 * One sealed-roster event, which either a tournament or a hidden-list game hosts; its entries, picks, pairings and battles
 * are keyed by its id.
 */
const sealedEvents = table(
  { name: 'sealed_events' },
  {
    id: t.string().primaryKey(),
    token: t.string().unique(),
    format: t.option(t.string()),
    rosterLimit: t.option(t.u32()),
    /** JSON `SealedEventAllowance[]`; absent on events created before organizers chose them, which accept any waiver. */
    allowances: t.option(t.string()),
    /** How many Swiss rounds the organizer pairs; absent for open play, where entrants choose their own opponents. */
    rounds: t.option(t.u32()),
    /** A duel's points total when it differs from its battle size's, as a roster's own budget would set it. */
    pointsBudget: t.option(t.u32()),
    /** When the event is played, as the organizer announced it. */
    playsAt: t.option(t.u64()),
    /** The roster deadline: after it nobody seals, and entrants without a sealed list drop out. */
    sealBy: t.option(t.u64()),
    createdAt: t.u64(),
    revealedAt: t.option(t.u64()),
    revealedBy: t.option(t.string()),
    /** What a 2v1's solo player may spend; absent spends the battle size. */
    soloPoints: t.option(t.u32()).default(undefined),
    /** What each ally in a 2v1, or each doubles player, may spend; absent spends half the battle size. */
    allyPoints: t.option(t.u32()).default(undefined),
    /** When an organizer last reminded the entrants without a sealed list, which spaces out the next reminder. */
    remindedAt: t.option(t.u64()).default(undefined),
    /** Allies spend their pair's points between them in any split; absent spends each ally's own. */
    sharedPoints: t.option(t.bool()).default(undefined),
    /** When the round's clock runs out, while an organizer has one running. */
    roundEndsAt: t.option(t.u64()).default(undefined),
    /** Swiss ties break on strength of schedule before victory points; absent breaks them the other way. */
    scheduleFirst: t.option(t.bool()).default(undefined),
    /** Each side's chess clock time for the event's battles, which their players can't change; absent leaves it to each table. */
    clockLimitMinutes: t.option(t.u32()).default(undefined),
    /** Players per team at a team tournament, whose Swiss rounds pair teams; absent pairs players. */
    teamSize: t.option(t.u32()).default(undefined),
    /** How a team match is won, a `SquadScoring`; read only beside `teamSize`. */
    teamScoring: t.option(t.string()).default(undefined),
    /** The side each player of a group's team game is held to, as JSON by user id, having sat beside a sealed list there. */
    sideLocks: t.option(t.string()).default(undefined),
  },
)

/** An organized one-off event: its name, who may find and enter it, and who runs it. */
const tournaments = table(
  { name: 'tournaments' },
  {
    id: t.string().primaryKey(),
    token: t.string().unique(),
    eventId: t.string().unique(),
    ownerId: t.string().index('btree'),
    name: t.string(),
    description: t.string(),
    visibility: t.string(),
    admission: t.string(),
    playerLimit: t.option(t.u32()),
    createdAt: t.u64(),
  },
)

/** Players the owner trusts to run a tournament beside them; the owner alone deletes it or changes who these are. */
const tournamentAdmins = table(
  { name: 'tournament_admins' },
  {
    key: t.string().primaryKey(),
    tournamentId: t.string().index('btree'),
    userId: t.string().index('btree'),
    addedAt: t.u64(),
  },
)

/** A group's casual hidden-list game: the group's organizers run it and only its members play. Its address is its event's token. */
const hiddenListGames = table(
  { name: 'hidden_list_games' },
  {
    eventId: t.string().primaryKey(),
    groupId: t.string().index('btree'),
    creatorId: t.string(),
    createdAt: t.u64(),
    timeZone: t.option(t.string()).default(undefined),
    supersededAt: t.option(t.u64()).default(undefined),
    /** The league whose lists this game seals: never listed on its own, revealed by publishing the league, played through its fixtures. */
    leagueId: t.option(t.string()).default(undefined),
  },
)

/**
 * One table of one Swiss round or one group league fixture, keyed by event or league, round and table. `bId` is absent
 * for a bye.
 */
const roundPairings = table(
  { name: 'round_pairings' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    round: t.u32(),
    table: t.u32(),
    aId: t.string(),
    bId: t.option(t.string()),
    battleId: t.option(t.string()),
  },
)

/**
 * The battlefield an organizer set for one table ahead of its battle. A Swiss table is named by its round and table; a
 * hidden-list duel, which has one table, is round 0, table 0.
 */
const eventBattlefields = table(
  { name: 'event_battlefields' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    round: t.u32(),
    table: t.u32(),
    patternId: t.string(),
    terrainLayoutId: t.string(),
  },
)

/** A group's ended league. Its fixtures and battles stay in `round_pairings` and `event_battles` under its id, so its table still folds from them. */
const pastGroupLeagues = table(
  { name: 'past_group_leagues' },
  {
    id: t.string().primaryKey(),
    groupId: t.string().index('btree'),
    publishedAt: t.u64(),
    endedAt: t.u64(),
    /** JSON `{ userId, withdrawn }[]`. */
    players: t.string(),
  },
)

const sealedEventEntries = table(
  { name: 'sealed_event_entries' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    userId: t.string().index('btree'),
    status: t.string(),
    joinedAt: t.u64(),
    rosterId: t.option(t.string()),
    rosterName: t.option(t.string()),
    rosterSnapshot: t.option(t.string()),
    submittedAt: t.option(t.u64()),
    requiredLimit: t.option(t.u32()),
    teamId: t.option(t.string()),
    /** When a revealed Swiss entrant withdrew or was dropped: they are never paired again and can't rejoin. */
    droppedAt: t.option(t.u64()).default(undefined),
    /** When the entrant arrived at a Swiss event, before its first round. */
    checkedInAt: t.option(t.u64()).default(undefined),
    /** The team the entrant plays for at a team tournament. */
    squadId: t.option(t.string()).default(undefined),
    /** When an organizer unsealed this revealed list, which lets its player seal a corrected one. */
    unsealedAt: t.option(t.u64()).default(undefined),
  },
)

/** A team at a team tournament, which its players form and join themselves before the reveal; it goes once its last player leaves. */
const eventSquads = table(
  { name: 'event_squads' },
  {
    id: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    name: t.string(),
    createdAt: t.u64(),
  },
)

/**
 * One meeting of two teams in one Swiss round, keyed by event, round and table. `bId` is absent for a bye. Its games
 * become `round_pairings` once its pairing process ends, numbered after the meeting's table.
 */
const squadMatches = table(
  { name: 'squad_matches' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    round: t.u32(),
    table: t.u32(),
    aId: t.string(),
    bId: t.option(t.string()),
  },
)

/** One team's secret choice at one step of a meeting's pairing process; nobody else reads it until the other team has chosen too. */
const squadPicks = table(
  { name: 'squad_picks' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    round: t.u32(),
    table: t.u32(),
    squadId: t.string(),
    step: t.u32(),
    /** A JSON array of the chosen players. */
    userIds: t.string(),
  },
)

/** The Force Disposition a fixed pair chose before reveal, keyed by event and team; a pick its sealed lists no longer offer counts for nothing. */
const sealedEventTeams = table(
  { name: 'sealed_event_teams' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    teamId: t.string(),
    disposition: t.string(),
  },
)

/** Whose Warlord leads a fixed pair, chosen before reveal, keyed by event and team; a pick for an entrant no longer on the team counts for nothing. */
const sealedEventTeamWarlords = table(
  { name: 'sealed_event_team_warlords' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    teamId: t.string(),
    userId: t.string(),
  },
)

/** Answers to the sharing prompt from before they moved onto the roster; read only to carry them across, and emptied as events and accounts go. */
const sealedEventRosterSharing = table(
  { name: 'sealed_event_roster_sharing' },
  {
    key: t.string().primaryKey(),
    eventId: t.string().index('btree'),
    userId: t.string().index('btree'),
    rosterId: t.option(t.string()),
  },
)

/** The battles a sealed event or a group league started, keyed by battle. */
const eventBattles = table(
  { name: 'event_battles' },
  {
    battleId: t.string().primaryKey(),
    eventId: t.string().index('btree'),
  },
)

const groups = table(
  { name: 'groups' },
  {
    id: t.string().primaryKey(),
    token: t.string().unique(),
    ownerId: t.string().index('btree'),
    name: t.string(),
    description: t.string(),
    visibility: t.string(),
    admission: t.string(),
    createdAt: t.u64(),
  },
)

/** Keyed by group and user. The owner holds an accepted row too, so "every player is a member" is one check; an admin is always a member. */
const groupMembers = table(
  { name: 'group_members' },
  {
    key: t.string().primaryKey(),
    groupId: t.string().index('btree'),
    userId: t.string().index('btree'),
    status: t.string(),
    role: t.string(),
    joinedAt: t.u64(),
  },
)

/**
 * A group's round robin, at most one per group. Its draft draws from `seed` and whoever has joined; publishing writes the
 * fixtures to `round_pairings`. `deadlines` is a JSON array of each round's deadline or null.
 */
const groupLeagues = table(
  { name: 'group_leagues' },
  {
    id: t.string().primaryKey(),
    groupId: t.string().unique(),
    seed: t.u32(),
    createdAt: t.u64(),
    publishedAt: t.option(t.u64()),
    deadlines: t.option(t.string()),
    /** A JSON array, in step with `deadlines`, of the deadline each round's players were last reminded of, so each reminder goes out once. */
    remindedDeadlines: t.option(t.string()).default(undefined),
    /** Each side's chess clock time for the league's battles, which their players can't change; absent leaves it to each table. */
    clockLimitMinutes: t.option(t.u32()).default(undefined),
  },
)

/** Keyed by league and user. Withdrawing keeps the row, so played results stay on the table. */
const groupLeaguePlayers = table(
  { name: 'group_league_players' },
  {
    key: t.string().primaryKey(),
    leagueId: t.string().index('btree'),
    userId: t.string().index('btree'),
    joinedAt: t.u64(),
    withdrawn: t.bool(),
  },
)

/** Which battles count on which group's table: an index of each battle's folded `set-battle-group`, rewritten whenever one could change it. */
const groupBattles = table(
  { name: 'group_battles' },
  {
    battleId: t.string().primaryKey(),
    groupId: t.string().index('btree'),
  },
)

/** When each battle last had a command, so a battle feed orders battles without reading every log; filled lazily by `lastActivity` and dropped by `touchBattle`. */
const battleActivity = table(
  { name: 'battle_activity' },
  {
    battleId: t.string().primaryKey(),
    at: t.u64(),
  },
)

/** When each battle finished, with no time while it is being played, so a list of battles needs no fold of each log; filled lazily by `finishedAt` and dropped by `touchBattle`. */
const battleFinishes = table(
  { name: 'battle_finishes' },
  {
    battleId: t.string().primaryKey(),
    at: t.option(t.u64()),
  },
)

/** Whether each battle has left setup, so the public and friends feeds need no fold of each log; filled lazily by `hasBegun` and dropped by `touchBattle`. */
const battleStarts = table(
  { name: 'battle_starts' },
  {
    battleId: t.string().primaryKey(),
    begun: t.bool(),
  },
)

/**
 * Each battle's digest (`src/core/battleDigest.ts`), so a list of battles reads one small row per battle rather than its log.
 * Filled lazily by `battleDigestOf`, and refolded whenever `key` no longer names the battle's seats and log.
 */
const battleDigests = table(
  { name: 'battle_digests' },
  {
    battleId: t.string().primaryKey(),
    key: t.string(),
    digest: t.string(),
  },
)

/**
 * Every battle filed under the UTC day of its last activity, so the public feed reads a page a day at a time from its
 * cursor rather than every battle. Caught up from `battle_changes` by each public feed read.
 */
const battleFeedOrder = table(
  { name: 'battle_feed_order' },
  {
    battleId: t.string().primaryKey(),
    at: t.u64(),
    day: t.u32().index('btree'),
  },
)

/** The `battles` revision `battle_feed_order` has caught up to, and the first and last days any of its rows was filed under. */
const battleFeedState = table(
  { name: 'battle_feed_state' },
  {
    scope: t.string().primaryKey(),
    revision: t.u64(),
    firstDay: t.u32(),
    lastDay: t.u32(),
  },
)

/**
 * The `battles` revision at which each battle's log or seats last changed, so a reader keeping its own copy of results
 * rereads only what changed since it last read. The row outlives its battle, which tells that reader it is gone.
 */
const battleChanges = table(
  { name: 'battle_changes' },
  {
    battleId: t.string().primaryKey(),
    revision: t.u64().index('btree'),
  },
)

/**
 * Each finished battle's result as the operator folded it from the log, so the leaderboard and achievements read one
 * row per battle rather than folding logs. The operator rewrites it whenever `battle_changes` names the battle.
 */
const battleResults = table(
  { name: 'battle_results' },
  {
    battleId: t.string().primaryKey(),
    finishedAt: t.u64(),
    /** The UTC day it finished on, so the battles since a time are found a day at a time. */
    finishedDay: t.u32().index('btree'),
    /** JSON: seats, sides, scores, concession, armies and whether it was tracked by hand. */
    result: t.string(),
  },
)

/**
 * One seat's rating and record in one table right after one counted battle: `table` is '' for the overall table and an
 * army's slug for its own. Written by the operator in the order battles finished; a change to an older battle rewrites
 * every step from it on.
 */
const ratingSteps = table(
  { name: 'rating_steps' },
  {
    key: t.string().primaryKey(),
    battleId: t.string().index('btree'),
    playerId: t.string().index('btree'),
    holder: t.string().index('btree'),
    table: t.string(),
    finishedAt: t.u64(),
    finishedDay: t.u32().index('btree'),
    mu: t.f64(),
    sigma: t.f64(),
    rating: t.i32(),
    change: t.i32(),
    battles: t.u32(),
    won: t.u32(),
    lost: t.u32(),
    drawn: t.u32(),
    points: t.f64(),
  },
)

/** Each player's latest step in each table they have played in, which is what the leaderboard lists. */
const standings = table(
  { name: 'standings' },
  {
    holder: t.string().primaryKey(),
    table: t.string().index('btree'),
    playerId: t.string().index('btree'),
    battleId: t.string(),
    finishedAt: t.u64(),
    mu: t.f64(),
    sigma: t.f64(),
    rating: t.i32(),
    battles: t.u32(),
    won: t.u32(),
    lost: t.u32(),
    drawn: t.u32(),
    points: t.f64(),
  },
)

/**
 * How far the operator's derived tables have caught up. The `standings` row holds the `battle_changes` revision read up
 * to, the `standings` signal revision it was current with, the results `version` and `ratings` version they were derived
 * with and when either last changed, the finish ratings must be replayed from and how often that was asked for, and which
 * server holds the refresh. The `achievements` row's `version` is the definitions every stored medal was checked against.
 */
const derivedState = table(
  { name: 'derived_state' },
  {
    name: t.string().primaryKey(),
    cursor: t.u64(),
    seen: t.u64(),
    version: t.string(),
    ratings: t.string(),
    versionsAt: t.u64(),
    ratingsFrom: t.option(t.u64()),
    replays: t.u64(),
    holder: t.string(),
    heldUntil: t.u64(),
  },
)

/**
 * Whether a player's medals need checking again: `revision` rises with every write that could change what they have
 * earned, and `checked` is the revision their medals were last checked at. A quiet check stores new medals as seen.
 */
const achievementChecks = table(
  { name: 'achievement_checks' },
  {
    userId: t.string().primaryKey(),
    revision: t.u64(),
    checked: t.u64(),
    quiet: t.bool(),
  },
)

/**
 * The medals a player has earned, when, and whether they have been told. A medal they lose stays, no longer `held`, so
 * earning it again is not announced again.
 */
const earnedAchievements = table(
  { name: 'earned_achievements' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    achievementId: t.string(),
    earnedAt: t.option(t.u64()),
    held: t.bool(),
    seen: t.bool(),
  },
)

/** Retired roster-tied stock. SpacetimeDB refuses to drop a table that still holds rows, so it stays until it is emptied. */
const collectionStock = table(
  { name: 'collection_stock' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    lot: t.string(),
  },
)

const collection = table(
  { name: 'collection' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    entryId: t.string(),
    at: t.u64(),
    models: t.option(t.u32()).default(undefined),
    built: t.option(t.u32()).default(undefined),
    painted: t.option(t.u32()).default(undefined),
    /** Other datasheets the player says these models also count as, such as a magnetised hull's variants. */
    countsAs: t.option(t.array(t.string())).default(undefined),
  },
)

/** Models a player wants beyond those they own, kept apart so a wish never counts as ownership. */
const collectionWishes = table(
  { name: 'collection_wish' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    entryId: t.string(),
    wanted: t.u32(),
    at: t.u64(),
  },
)

/**
 * A collection row's photos, each naming its row by `key`; `photoId` names the private object.
 *
 * The row index is named because `key` was once unique, and a migration keeps a column index of the same name unique.
 */
const collectionPhotos = table(
  { name: 'collection_photo', indexes: [{ accessor: 'row', name: 'collection_photo_row', algorithm: 'btree', columns: ['key'] }] },
  {
    photoId: t.string().primaryKey(),
    key: t.string(),
    userId: t.string().index('btree'),
    entryId: t.string().index('btree'),
    at: t.u64(),
    /** How many `collection_photo_like` rows name this photo, kept in the same transactions. */
    likes: t.option(t.u32()).default(undefined),
    /** `held` from a player's report until an administrator keeps it; a report on a `kept` photo makes it `flagged`, still shown, until kept again. */
    review: t.option(t.string()).default(undefined),
  },
)

const collectionPhotoLikes = table(
  { name: 'collection_photo_like' },
  {
    key: t.string().primaryKey(),
    photoId: t.string().index('btree'),
    userId: t.string().index('btree'),
    at: t.u64(),
  },
)

/** Photos whose rows are gone and whose stored objects the web server has still to delete. */
const collectionPhotoDeletions = table({ name: 'collection_photo_deletion' }, { photoId: t.string().primaryKey() })

const favouriteFactions = table(
  { name: 'favourite_factions' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    catalogueId: t.string(),
    at: t.u64(),
  },
)

const practiceOpponents = table(
  { name: 'practice_opponents' },
  {
    userId: t.string().primaryKey(),
  },
)

const favouriteDetachments = table(
  { name: 'favourite_detachments' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    catalogueId: t.string(),
    detachmentId: t.string(),
    at: t.u64(),
  },
)

const favouriteDatasheets = table(
  { name: 'favourite_datasheets' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    entryId: t.string(),
    at: t.u64(),
  },
)

const unitLoadouts = table(
  { name: 'unit_loadouts' },
  {
    id: t.string().primaryKey(),
    userId: t.string().index('btree'),
    name: t.string(),
    catalogueId: t.string(),
    pick: t.string(),
    createdAt: t.u64(),
    joined: t.option(t.string()).default(undefined),
  },
)

const recentMatchups = table(
  { name: 'recent_matchups' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    shared: t.string(),
    attacker: t.string(),
    defender: t.string(),
    at: t.u64(),
  },
)

const abilityReminders = table(
  { name: 'ability_reminders' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    reminder: t.string(),
    updatedAt: t.u64(),
  },
)

const productRevisions = table(
  { name: 'product_revisions' },
  {
    key: t.string().primaryKey(),
    userId: t.string().index('btree'),
    scope: t.string(),
    revision: t.u64(),
  },
)

const publicRevisions = table(
  { name: 'public_revisions' },
  {
    scope: t.string().primaryKey(),
    revision: t.u64(),
  },
)

const rosterSync = table(
  { name: 'roster_sync' },
  {
    id: t.string().primaryKey(),
    userId: t.string().index('btree'),
    operationId: t.string(),
    fingerprint: t.string(),
    version: t.u64(),
    deleted: t.bool(),
  },
)

const syncReceipts = table(
  { name: 'sync_receipts' },
  {
    id: t.string().primaryKey(),
    owner: t.string().index('btree'),
    fingerprint: t.string(),
    createdAt: t.u64(),
    result: t.string(),
    outcome: t.string(),
    message: t.string(),
  },
)

const rosterEngagement = table(
  { name: 'roster_engagement' },
  {
    key: t.string().primaryKey(),
    listKey: t.string().index('btree'),
    reader: t.string().index('btree'),
    list: t.string(),
    kept: t.bool(),
    at: t.u64(),
  },
)

export const productTables = {
  rosterEngagement,
  syncReceipts,
  rosterSync,
  userOnboarding,
  userOnboardingTasks,
  battles,
  battleUsers,
  guestSeats,
  pushPreferences,
  notices,
  listFilterPreferences,
  battleChoices,
  playerDefaults,
  rosterFolders,
  pushTokens,
  webPushSubscriptions,
  friendships,
  friendInvites,
  calendarFeeds,
  commands,
  rosters,
  rosterLoans,
  rosterPointsMarks,
  rosterConversions,
  rosterPointsRevisions,
  sealedEvents,
  tournaments,
  tournamentAdmins,
  hiddenListGames,
  sealedEventEntries,
  eventSquads,
  squadMatches,
  squadPicks,
  sealedEventTeams,
  sealedEventTeamWarlords,
  sealedEventRosterSharing,
  eventBattles,
  roundPairings,
  eventBattlefields,
  pastGroupLeagues,
  groups,
  groupMembers,
  groupBattles,
  battleActivity,
  battleFinishes,
  battleStarts,
  battleDrafts,
  scoringDrafts,
  battleInvites,
  battleDigests,
  battleFeedOrder,
  battleFeedState,
  battleChanges,
  battleResults,
  ratingSteps,
  standings,
  derivedState,
  achievementChecks,
  earnedAchievements,
  groupLeagues,
  groupLeaguePlayers,
  collection,
  collectionWishes,
  collectionStock,
  collectionPhotos,
  collectionPhotoDeletions,
  collectionPhotoLikes,
  favouriteFactions,
  practiceOpponents,
  battleImports,
  importedSeats,
  externalAccounts,
  favouriteDetachments,
  favouriteDatasheets,
  unitLoadouts,
  recentMatchups,
  abilityReminders,
  productRevisions,
  publicRevisions,
}
