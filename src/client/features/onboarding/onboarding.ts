import { z } from 'zod'
import { parseStored, readSessionValue } from '../../storedValue'
import { onboardingTaskIds, type OnboardingTaskId } from '../../../core/onboarding'
import type { OnboardingTarget } from '../../onboardingTargets'

export const ONBOARDING_FOCUS_EVENT = 'praetorium:onboarding-focus'
export const ONBOARDING_EVENT = 'praetorium:onboarding'
export const ONBOARDING_ADVANCE_EVENT = 'praetorium:onboarding-advance'

export function onboardingFocusStorageKey(userId: string) {
  return `praetorium:focused-onboarding-step:${userId}`
}

export const storedOnboardingFocus = (userId: string): OnboardingFocus | undefined =>
  parseStored(onboardingFocusSchema, readSessionValue(onboardingFocusStorageKey(userId))) ?? undefined

type OnboardingPage =
  | 'home'
  | 'rosters'
  | 'rosters-discover'
  | 'roster'
  | 'friends'
  | 'battles'
  | 'battle'
  | 'simulator'
  | 'tournaments'
  | 'tournament'
  | 'groups'
  | 'group'
  | 'collection'
  | 'data-updates'
  | 'leaderboard'

export const onboardingStepIds = [
  'simulator-attacker',
  'simulator-defender',
  'simulator-results',
  'simulator-loadout',
  'simulator-optimize',
  'tools-input',
  'tools-review',
  'tools-finished',
  'tools-import',
  'battle-setup-size',
  'battle-setup-mission',
  'battle-setup-battlefield',
  'battle-setup-defender',
  'battle-setup-secondaries',
  'battle-setup-reserves',
  'battle-setup-deploy',
  'battle-setup-first',
  'battle-setup-begin',
  'battle-live-score',
  'battle-live-turn',
  'battle-live-side',
  'battle-live-options',
  'battle-live-report',
  'roster-start',
  'roster-faction',
  'roster-size',
  'roster-detachment',
  'roster-optional-rules',
  'roster-create',
  'roster-picker',
  'roster-search',
  'roster-add',
  'roster-list',
  'roster-format-restrictions',
  'roster-unit-card',
  'roster-attach',
  'roster-loadout',
  'roster-enhancements',
  'roster-datasheet',
  'roster-actions',
  'grades-access',
  'grades-overall',
  'grades-categories',
  'grades-how',
  'discover-filters',
  'discover-sort',
  'discover-results',
  'discover-views',
  'updates-outcome',
  'updates-sections',
  'updates-list',
  'updates-nav',
  'replay-timeline',
  'replay-record',
  'replay-events',
  'replay-scoreboard',
  'league-start',
  'league-draft',
  'league-table',
  'league-fixtures',
  'league-section',
  'leaderboard-faction',
  'leaderboard-standings',
  'leaderboard-rules',
  'friend-start',
  'friend-requests',
  'friend-list',
  'friend-invite',
  'battle-start',
  'sealed-event-start',
  'sealed-event-format',
  'sealed-event-options',
  'sealed-event-create',
  'sealed-event-entrants',
  'sealed-event-rosters',
  'sealed-event-reveal',
  'sealed-event-status',
  'reference-search',
  'community-public',
  'group-start',
  'group-access',
  'group-create',
  'group-invite',
  'group-new-game',
  'group-tabs',
  'collection-add',
  'collection-counts',
  'collection-menu',
  'collection-wishlist',
  'collection-exchange',
] as const

export type OnboardingStepId = (typeof onboardingStepIds)[number]
export type OnboardingFocus = { task: OnboardingTaskId; step: OnboardingStepId }
export type OnboardingAdvanceEvent = { task: OnboardingTaskId; from: OnboardingStepId; to: OnboardingStepId }
export type OnboardingPlacement = 'top' | 'bottom' | 'bottom-end' | 'left' | 'right'

type OnboardingStep = {
  task: OnboardingTaskId
  target: OnboardingTarget
  page: OnboardingPage
  href: string
  title: string
  description: string
  placement: OnboardingPlacement
  next?: OnboardingStepId
  /** The copy on a button that takes the player to the next step's page, where `href` reaches it. */
  nextLabel?: string
  entry?: OnboardingStepId
  /** The data need not produce this control, so the guide steps over it rather than stranding on it. */
  optional?: true
  final?: true
}

export const FIRST_ONBOARDING_STEP: Record<OnboardingTaskId, OnboardingStepId> = {
  roster: 'roster-start',
  friend: 'friend-start',
  battle: 'battle-start',
  tournament: 'sealed-event-start',
  reference: 'reference-search',
  community: 'community-public',
  simulator: 'simulator-attacker',
  'roster-tools': 'tools-import',
  group: 'group-start',
  collection: 'collection-add',
  'roster-editor': 'roster-format-restrictions',
  'roster-grades': 'grades-access',
  'discover-lists': 'discover-filters',
  'data-updates': 'updates-outcome',
  'battle-replay': 'replay-timeline',
  league: 'league-start',
  leaderboard: 'leaderboard-faction',
}

export const ONBOARDING_UI: Record<OnboardingStepId, OnboardingStep> = {
  'simulator-attacker': {
    task: 'simulator',
    target: 'simulator-attacker',
    page: 'simulator',
    href: '/simulator',
    title: 'Choose an attacker',
    description: 'Choose a unit from any faction. Its models and weapons decide the attacks to calculate. Select one to continue.',
    placement: 'bottom',
    next: 'simulator-defender',
  },
  'simulator-defender': {
    task: 'simulator',
    target: 'simulator-defender',
    page: 'simulator',
    href: '/simulator',
    title: 'Choose a defender',
    description: 'Select the target. Shooting and melee calculate automatically against its toughness, saves, and wounds.',
    placement: 'bottom',
    next: 'simulator-results',
  },
  'simulator-results': {
    task: 'simulator',
    target: 'simulator-results',
    page: 'simulator',
    href: '/simulator',
    title: 'Read the odds',
    description:
      'Chance to destroy means removing the whole target unit. Average wounds and models lost describe expected damage. Breakdown separates shooting, melee, and shooting followed by melee.',
    placement: 'top',
    next: 'simulator-loadout',
    nextLabel: 'Next',
  },
  'simulator-loadout': {
    task: 'simulator',
    target: 'simulator-loadout',
    page: 'simulator',
    href: '/simulator',
    title: 'Compare wargear',
    description: 'Open the attacker’s loadout to change its weapons and wargear. Each option shows its odds against this defender.',
    placement: 'bottom',
    next: 'simulator-optimize',
    nextLabel: 'Next',
  },
  'simulator-optimize': {
    task: 'simulator',
    target: 'simulator-optimize',
    page: 'simulator',
    href: '/simulator',
    title: 'Optimize the loadout',
    description:
      'The wand searches the whole unit’s legal wargear for the best chance to destroy this defender. Its arrow optimizes for ranged or melee only.',
    placement: 'bottom-end',
    final: true,
  },
  'tools-import': {
    task: 'roster-tools',
    target: 'roster-import',
    page: 'rosters',
    href: '/rosters',
    title: 'Bring an existing army',
    description:
      'Open Import roster to bring an existing army. Export your list as Games Workshop text from your army builder, or use a Praetorium exchange code.',
    placement: 'bottom',
    next: 'tools-input',
  },
  'battle-setup-size': {
    task: 'battle',
    target: 'battle-setup-size',
    page: 'battle',
    href: '/battles',
    title: 'Opponent and armies',
    description:
      'Choose your army on your card at the top, then bring your opponent in under Opponent: share a link, invite a friend or track on this device. The first list sets the battle size. Open Tracking below to switch to manual or add a chess clock.',
    placement: 'bottom',
    next: 'battle-setup-mission',
    nextLabel: 'Next',
  },
  'battle-setup-mission': {
    task: 'battle',
    target: 'battle-setup-mission',
    page: 'battle',
    href: '/battles',
    title: 'Read your primary mission',
    description:
      'Your army’s Force Disposition and its opponent determine the primary mission. Read each side’s card, settle any allied disposition choice, and change the twist if you play one.',
    placement: 'bottom',
    next: 'battle-setup-battlefield',
    nextLabel: 'Next',
  },
  'battle-setup-battlefield': {
    task: 'battle',
    target: 'battle-setup-battlefield',
    page: 'battle',
    href: '/battles',
    title: 'Set the battlefield',
    description:
      'Choose the deployment and terrain layout for this matchup, then arrange the table. A King of the Colosseum battle lists its own battlefields here.',
    placement: 'bottom',
    next: 'battle-setup-defender',
    nextLabel: 'Next',
  },
  'battle-setup-defender': {
    task: 'battle',
    target: 'battle-setup-defender',
    page: 'battle',
    href: '/battles',
    title: 'Record the defender',
    description: 'Resolve the roll-off at the table and record who defends. The defender deploys first.',
    placement: 'bottom',
    next: 'battle-setup-secondaries',
    nextLabel: 'Next',
  },
  'battle-setup-secondaries': {
    task: 'battle',
    target: 'battle-setup-secondaries',
    page: 'battle',
    href: '/battles',
    title: 'Choose secondary missions',
    description: 'Tactical cards drawn during play are the default. Change your side to fixed cards to choose two for the whole game.',
    placement: 'bottom',
    next: 'battle-setup-reserves',
    nextLabel: 'Next',
  },
  'battle-setup-reserves': {
    task: 'battle',
    target: 'battle-setup-reserves',
    page: 'battle',
    href: '/battles',
    title: 'Set reserves and transports',
    description:
      'Every unit starts on the battlefield unless your side changes it. Record units held in reserves or embarked in a transport; each transport takes only the passengers its rule allows.',
    placement: 'bottom',
    next: 'battle-setup-deploy',
    nextLabel: 'Next',
    optional: true,
  },
  'battle-setup-deploy': {
    task: 'battle',
    target: 'battle-setup-deploy',
    page: 'battle',
    href: '/battles',
    title: 'Deploy the armies',
    description: 'Alternate deploying units from the defender. Move the models on the table; Praetorium does not record their positions.',
    placement: 'bottom',
    next: 'battle-setup-first',
    nextLabel: 'Next',
    optional: true,
  },
  'battle-setup-first': {
    task: 'battle',
    target: 'battle-setup-first',
    page: 'battle',
    href: '/battles',
    title: 'Record the first turn',
    description: 'After deployment, resolve the roll-off and record which side takes the first turn.',
    placement: 'bottom',
    next: 'battle-setup-begin',
    nextLabel: 'Next',
  },
  'battle-setup-begin': {
    task: 'battle',
    target: 'battle-setup-begin',
    page: 'battle',
    href: '/battles',
    title: 'Resolve pre-battle rules',
    description:
      'Resolve Scouts and other pre-battle abilities at the table. Start battle is enabled once nothing is left, and opens the first Command phase.',
    placement: 'bottom',
    next: 'battle-live-score',
  },
  'battle-live-score': {
    task: 'battle',
    target: 'battle-live-score',
    page: 'battle',
    href: '/battles',
    title: 'Follow the score',
    description: 'The scoreboard shows both sides’ points and whose turn it is. Allies share their score, command points, and turn.',
    placement: 'bottom',
    next: 'battle-live-turn',
    nextLabel: 'Next',
  },
  'battle-live-turn': {
    task: 'battle',
    target: 'battle-live-turn',
    page: 'battle',
    href: '/battles',
    title: 'Advance phases and undo',
    description:
      'End each phase here. Required draws and scoring prompts appear as the game advances. Undo rewinds the latest action, including scoring and casualties; turn times are recorded as you play.',
    placement: 'top',
    next: 'battle-live-side',
    nextLabel: 'Next',
  },
  'battle-live-side': {
    task: 'battle',
    target: 'battle-live-side',
    page: 'battle',
    href: '/battles',
    title: 'Use your army and mission controls',
    description:
      'Your side holds mission scoring, CP, and stratagems. Open a unit to record wounds or lost models, or simulate an attack without changing the battle. On a phone, Your side and Opponent switch armies.',
    placement: 'bottom',
    next: 'battle-live-options',
    nextLabel: 'Next',
  },
  'battle-live-options': {
    task: 'battle',
    target: 'battle-live-options',
    page: 'battle',
    href: '/battles',
    title: 'Reminders and battle options',
    description:
      'Alerts you set on your roster’s abilities show up during the battle. Battle options turns action reminders on or off for this device, pauses the timer, records a missed action, and ends the battle.',
    placement: 'bottom-end',
    next: 'battle-live-report',
    nextLabel: 'Next',
  },
  'battle-live-report': {
    task: 'battle',
    target: 'battle-live-report',
    page: 'battle',
    href: '/battles',
    title: 'Read the battle back',
    description:
      'Battle events records what happened; Turn times shows how long each side took. A finished battle opens as a replay; use its timeline to revisit earlier rounds and actions.',
    placement: 'bottom',
    final: true,
  },
  'roster-start': {
    task: 'roster',
    target: 'create-roster',
    page: 'rosters',
    href: '/rosters',
    title: 'Start an army',
    description: 'Create a roster you can edit, price and field. Setup asks for its army and its rules first.',
    placement: 'bottom-end',
    next: 'roster-faction',
  },
  'roster-faction': {
    task: 'roster',
    target: 'setup-faction',
    page: 'rosters',
    href: '/rosters',
    title: 'Choose the army',
    description: 'The faction decides which units, detachments and enhancements the builder will offer you.',
    placement: 'right',
    next: 'roster-size',
  },
  'roster-size': {
    task: 'roster',
    target: 'setup-size',
    page: 'rosters',
    href: '/rosters',
    title: 'Set the battle size',
    description: 'Battle size sets the army’s points limit and detachment-point budget. The setup shows how many DP your choices use.',
    placement: 'right',
    next: 'roster-detachment',
  },
  'roster-detachment': {
    task: 'roster',
    target: 'setup-detachments',
    page: 'rosters',
    href: '/rosters',
    title: 'Pick a detachment',
    description:
      'Each detachment brings rules, enhancements, and stratagems. Take one at any DP cost, or combine detachments within your DP budget. Its icon opens the reference.',
    placement: 'right',
    next: 'roster-optional-rules',
  },
  'roster-optional-rules': {
    task: 'roster',
    target: 'setup-optional-rules',
    page: 'rosters',
    href: '/rosters',
    title: 'Optional rules',
    description:
      'At battle sizes that offer them, such as King of the Colosseum, this control turns on the optional rules for that format.',
    placement: 'right',
    next: 'roster-create',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-create': {
    task: 'roster',
    target: 'setup-create',
    page: 'rosters',
    href: '/rosters',
    title: 'Create the roster',
    description:
      'Creating opens the builder, where you add units and can rename the roster. You choose a Force disposition before each battle, or pick one here to have it chosen already.',
    placement: 'top',
    next: 'roster-picker',
  },
  'roster-picker': {
    task: 'roster',
    target: 'roster-picker',
    page: 'roster',
    href: '/rosters',
    title: 'The unit picker',
    description: 'Every unit this army can field is here. On a phone, Add units opens the picker over your roster.',
    placement: 'right',
    next: 'roster-search',
    nextLabel: 'Next',
  },
  'roster-search': {
    task: 'roster',
    target: 'picker-search',
    page: 'roster',
    href: '/rosters',
    title: 'Find a unit fast',
    description:
      'Search by name, keyword or ability. The filters beneath hide anything that will not fit the points left, or that the roster already holds its limit of.',
    placement: 'right',
    next: 'roster-add',
    nextLabel: 'Next',
  },
  'roster-add': {
    task: 'roster',
    target: 'picker-add',
    page: 'roster',
    href: '/rosters',
    title: 'Add it to the roster',
    description: 'Add puts the unit in your roster at its cheapest legal loadout. Add one to carry on.',
    placement: 'right',
    next: 'roster-list',
  },
  'roster-list': {
    task: 'roster',
    target: 'roster-list',
    page: 'roster',
    href: '/rosters',
    title: 'Your roster',
    description:
      'Your first unit is in the army. Keep adding units here; select one to change its equipment. Your edits are kept as you build.',
    placement: 'right',
    final: true,
  },
  'roster-format-restrictions': {
    task: 'roster-editor',
    target: 'picker-format-restrictions',
    page: 'roster',
    href: '/rosters',
    title: 'Format restrictions',
    description:
      'This menu lists the checks the battle size applies to the roster, such as King of the Colosseum’s. Untick one for a house-rules game; the roster says what it switched off.',
    placement: 'right',
    next: 'roster-unit-card',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-unit-card': {
    task: 'roster-editor',
    target: 'roster-unit-card',
    page: 'roster',
    href: '/rosters',
    title: 'Unit cards',
    description:
      'Each card shows a unit’s models, wargear, enhancements and points. Its menu can duplicate the unit, save its loadout or remove it. Select a card to open its loadout.',
    placement: 'bottom',
    next: 'roster-attach',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-attach': {
    task: 'roster-editor',
    target: 'roster-unit-attach',
    page: 'roster',
    href: '/rosters',
    title: 'Leaders and transports',
    description:
      'Attach a leader to a unit, or embark a unit in a transport, straight from its card. Pick a unit already in the roster or add a new one.',
    placement: 'bottom',
    next: 'roster-loadout',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-loadout': {
    task: 'roster-editor',
    target: 'roster-loadout',
    page: 'roster',
    href: '/rosters',
    title: 'Loadout',
    description: 'Set how many models the unit has, then choose its weapons and wargear, model by model or for the whole unit.',
    placement: 'left',
    next: 'roster-enhancements',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-enhancements': {
    task: 'roster-editor',
    target: 'roster-enhancements',
    page: 'roster',
    href: '/rosters',
    title: 'Enhancements and upgrades',
    description: 'Give the unit its enhancements and upgrades here.',
    placement: 'left',
    next: 'roster-datasheet',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-datasheet': {
    task: 'roster-editor',
    target: 'roster-datasheet',
    page: 'roster',
    href: '/rosters',
    title: 'Datasheet and alerts',
    description:
      'The unit’s abilities and keywords follow its loadout. On your own roster, the bell beside an ability sets an alert for it in your battles.',
    placement: 'left',
    next: 'roster-actions',
    nextLabel: 'Next',
    optional: true,
  },
  'roster-actions': {
    task: 'roster-editor',
    target: 'roster-actions',
    page: 'roster',
    href: '/rosters',
    title: 'Roster actions',
    description:
      'Open Roster actions to grade the roster, test targets in the simulator, plan deployment, share or export it, and change how it is shown.',
    placement: 'bottom-end',
    final: true,
  },
  'grades-access': {
    task: 'roster-grades',
    target: 'grades-access',
    page: 'roster',
    href: '/rosters',
    title: 'Which rosters get grades',
    description:
      'Built-in grades cover public and unlisted rosters and tournament examples. Make your roster public to grade it here, or use your own assistant on any roster you can open.',
    placement: 'bottom',
    next: 'grades-overall',
    nextLabel: 'Next',
    optional: true,
  },
  'grades-overall': {
    task: 'roster-grades',
    target: 'grades-overall',
    page: 'roster',
    href: '/rosters',
    title: 'Overall grade',
    description:
      'Overall grades the roster’s game plan, and each category gets its own score beside it. What to work on names the main thing to improve.',
    placement: 'bottom',
    next: 'grades-categories',
    nextLabel: 'Next',
    optional: true,
  },
  'grades-categories': {
    task: 'roster-grades',
    target: 'grades-categories',
    page: 'roster',
    href: '/rosters',
    title: 'Each category',
    description: 'Each category explains its score and lists the checks behind it.',
    placement: 'top',
    next: 'grades-how',
    nextLabel: 'Next',
    optional: true,
  },
  'grades-how': {
    task: 'roster-grades',
    target: 'grades-how',
    page: 'roster',
    href: '/rosters',
    title: 'How scores work',
    description: 'Open How scores work to read how each grade is worked out.',
    placement: 'top',
    final: true,
  },
  'discover-filters': {
    task: 'discover-lists',
    target: 'discover-filters',
    page: 'rosters-discover',
    href: '/rosters?view=discover',
    title: 'Filter lists',
    description: 'Search and filter community rosters, played armies and tournament lists by faction, detachment, unit and more.',
    placement: 'bottom',
    next: 'discover-sort',
    nextLabel: 'Next',
  },
  'discover-sort': {
    task: 'discover-lists',
    target: 'discover-sort',
    page: 'rosters-discover',
    href: '/rosters?view=discover',
    title: 'Trending or recent',
    description: 'Sort by Trending, ranked by recent opens and copies, or by Recent activity.',
    placement: 'bottom-end',
    next: 'discover-results',
    nextLabel: 'Next',
    optional: true,
  },
  'discover-results': {
    task: 'discover-lists',
    target: 'discover-results',
    page: 'rosters-discover',
    href: '/rosters?view=discover',
    title: 'Open, save or duplicate',
    description: 'Open a list to read its units and grades. Save keeps it under Saved, and Duplicate makes a copy you can edit.',
    placement: 'top',
    next: 'discover-views',
    nextLabel: 'Next',
    optional: true,
  },
  'discover-views': {
    task: 'discover-lists',
    target: 'discover-views',
    page: 'rosters-discover',
    href: '/rosters?view=discover',
    title: 'Roster views',
    description: 'Move between your own rosters, Discover, your friends’ public rosters and the lists you saved.',
    placement: 'bottom',
    final: true,
  },
  'updates-outcome': {
    task: 'data-updates',
    target: 'updates-outcome',
    page: 'data-updates',
    href: '/data-updates',
    title: 'Narrow by change',
    description: 'Show everything, only points changes, or only what was added or removed.',
    placement: 'bottom',
    next: 'updates-sections',
    nextLabel: 'Next',
    optional: true,
  },
  'updates-sections': {
    task: 'data-updates',
    target: 'updates-sections',
    page: 'data-updates',
    href: '/data-updates',
    title: 'Pick sections',
    description: 'Show only datasheets, detachments, enhancements or upgrades, or several of them.',
    placement: 'bottom',
    next: 'updates-list',
    nextLabel: 'Next',
    optional: true,
  },
  'updates-list': {
    task: 'data-updates',
    target: 'updates-list',
    page: 'data-updates',
    href: '/data-updates',
    title: 'Read each update',
    description: 'Each update says when it landed and which armies it changed. Open one to see every change, or use Expand all.',
    placement: 'top',
    next: 'updates-nav',
    nextLabel: 'Next',
    optional: true,
  },
  'updates-nav': {
    task: 'data-updates',
    target: 'updates-nav',
    page: 'data-updates',
    href: '/data-updates',
    title: 'Data and app updates',
    description: 'Data updates follows changes to army data. What’s new covers changes to Praetorium itself.',
    placement: 'bottom',
    final: true,
  },
  'replay-timeline': {
    task: 'battle-replay',
    target: 'replay-timeline',
    page: 'battle',
    href: '/battles',
    title: 'Scrub the timeline',
    description: 'Drag along the timeline to see the battle as it stood after any action. Taller marks show where each round starts.',
    placement: 'top',
    next: 'replay-record',
    nextLabel: 'Next',
    optional: true,
  },
  'replay-record': {
    task: 'battle-replay',
    target: 'replay-record',
    page: 'battle',
    href: '/battles',
    title: 'Your record and a rematch',
    description: 'After a battle you played, see your record against this opponent, add them as a friend or play again.',
    placement: 'bottom',
    next: 'replay-events',
    nextLabel: 'Next',
    optional: true,
  },
  'replay-events': {
    task: 'battle-replay',
    target: 'replay-events',
    page: 'battle',
    href: '/battles',
    title: 'Battle events and turn times',
    description: 'Every recorded action, newest first. Switch to Turn times to see how long each side took.',
    placement: 'top',
    next: 'replay-scoreboard',
    nextLabel: 'Next',
  },
  'replay-scoreboard': {
    task: 'battle-replay',
    target: 'replay-scoreboard',
    page: 'battle',
    href: '/battles',
    title: 'The battle at that moment',
    description: 'The scoreboard and both armies show the battle as it stood at the point you pick on the timeline.',
    placement: 'bottom',
    final: true,
  },
  'league-start': {
    task: 'league',
    target: 'league-start',
    page: 'group',
    href: '/groups',
    title: 'Start a league',
    description: 'An organizer starts a round robin here: every member who joins plays every other member once.',
    placement: 'bottom',
    next: 'league-draft',
    nextLabel: 'Next',
    optional: true,
  },
  'league-draft': {
    task: 'league',
    target: 'league-draft',
    page: 'group',
    href: '/groups',
    title: 'Join, draw and publish',
    description:
      'While the league is a draft, members join it, or seal a list when it asks for one. Organizers can draw the fixtures again, then publish once enough players are in.',
    placement: 'bottom',
    next: 'league-table',
    nextLabel: 'Next',
    optional: true,
  },
  'league-table': {
    task: 'league',
    target: 'league-table',
    page: 'group',
    href: '/groups',
    title: 'League table',
    description: 'Players rank by their league results. When lists are sealed, each player’s list shows under their name.',
    placement: 'bottom',
    next: 'league-fixtures',
    nextLabel: 'Next',
    optional: true,
  },
  'league-fixtures': {
    task: 'league',
    target: 'league-fixtures',
    page: 'group',
    href: '/groups',
    title: 'Fixtures',
    description:
      'Play the rounds in any order and start each battle from its fixture. Organizers set round deadlines and a chess clock from the menu.',
    placement: 'top',
    next: 'league-section',
    nextLabel: 'Next',
    optional: true,
  },
  'league-section': {
    task: 'league',
    target: 'league-section',
    page: 'group',
    href: '/groups',
    title: 'Part of your group',
    description: 'Tracked league games count on the group leaderboard too, and ended leagues stay readable under Past leagues.',
    placement: 'top',
    final: true,
  },
  'leaderboard-faction': {
    task: 'leaderboard',
    target: 'leaderboard-faction',
    page: 'leaderboard',
    href: '/leaderboard',
    title: 'Pick a faction',
    description: 'Show everyone, or only the players of one faction. The address follows, so you can share that table.',
    placement: 'bottom-end',
    next: 'leaderboard-standings',
    nextLabel: 'Next',
    optional: true,
  },
  'leaderboard-standings': {
    task: 'leaderboard',
    target: 'leaderboard-standings',
    page: 'leaderboard',
    href: '/leaderboard',
    title: 'The standings',
    description: 'Players rank by rating, beside their battles, win rate and average points. Open a name to see that player’s profile.',
    placement: 'top',
    next: 'leaderboard-rules',
    nextLabel: 'Next',
  },
  'leaderboard-rules': {
    task: 'leaderboard',
    target: 'leaderboard-rules',
    page: 'leaderboard',
    href: '/leaderboard',
    title: 'How ratings work',
    description: 'This note says how ratings move and which battles count.',
    placement: 'top',
    final: true,
  },
  'friend-start': {
    task: 'friend',
    target: 'friend-search',
    page: 'friends',
    href: '/friends',
    title: 'Find a player',
    description: 'Type at least two letters of the name on their account, then send them a request.',
    placement: 'top',
    next: 'friend-requests',
    nextLabel: 'Next',
  },
  'friend-requests': {
    task: 'friend',
    target: 'friend-requests',
    page: 'friends',
    href: '/friends',
    title: 'Requests waiting for you',
    description: 'Anyone who asked to play with you waits here. Accepting one makes the friendship mutual.',
    placement: 'top',
    optional: true,
    next: 'friend-list',
    nextLabel: 'Next',
  },
  'friend-list': {
    task: 'friend',
    target: 'friend-list',
    page: 'friends',
    href: '/friends',
    title: 'Who you can play',
    description: 'Confirmed friends are the players you can seat in a battle or bring into a tournament.',
    placement: 'top',
    next: 'friend-invite',
    nextLabel: 'Next',
  },
  'friend-invite': {
    task: 'friend',
    target: 'friend-invite',
    page: 'friends',
    href: '/friends',
    title: 'Invite someone without an account',
    description: 'One live link at a time, good for one person. Making a new one retires the old.',
    placement: 'top',
    final: true,
  },
  'battle-start': {
    task: 'battle',
    target: 'create-battle',
    page: 'battles',
    href: '/battles',
    title: 'Open a table',
    description: 'New battle opens setup straight away. Set up what you can, then bring your opponent in.',
    placement: 'bottom-end',
    next: 'battle-setup-size',
  },
  'sealed-event-start': {
    task: 'tournament',
    target: 'create-sealed-event',
    page: 'tournaments',
    href: '/tournaments',
    title: 'Run a tournament',
    description:
      'Everyone seals a roster in secret, the rosters open together, then you play each other and the results build up. A public tournament below can be joined instead.',
    placement: 'bottom-end',
    next: 'sealed-event-format',
  },
  'sealed-event-format': {
    task: 'tournament',
    target: 'sealed-event-format',
    page: 'tournaments',
    href: '/tournaments',
    title: 'Format and points',
    description: 'The tournament sets its table shape and the points every roster is built to. They lock once the first roster is sealed.',
    placement: 'right',
    next: 'sealed-event-options',
    nextLabel: 'Next',
  },
  'sealed-event-options': {
    task: 'tournament',
    target: 'sealed-event-options',
    page: 'tournaments',
    href: '/tournaments',
    title: 'Everything else can wait',
    description:
      'A private link anyone can join is the usual start. Open More options for details, a player limit, a public listing, or approving each player.',
    placement: 'right',
    next: 'sealed-event-create',
    nextLabel: 'Next',
  },
  'sealed-event-create': {
    task: 'tournament',
    target: 'sealed-event-create',
    page: 'tournaments',
    href: '/tournaments',
    title: 'Create it',
    description: 'It opens straight away, and you land on its page, where you run the tournament and play in it.',
    placement: 'top',
    next: 'sealed-event-entrants',
  },
  'sealed-event-entrants': {
    task: 'tournament',
    target: 'sealed-event-entrants',
    page: 'tournament',
    href: '/tournaments',
    title: 'Your entrants',
    description: 'Requests to join wait above this list. Accepted players appear here, grouped by side or team when the format has them.',
    placement: 'top',
    next: 'sealed-event-rosters',
    nextLabel: 'Next',
  },
  'sealed-event-rosters': {
    task: 'tournament',
    target: 'sealed-event-rosters',
    page: 'tournament',
    href: '/tournaments',
    title: 'Before the reveal',
    description:
      'Everyone sees whose roster is sealed, and rosters stay hidden, from you as well. Once every roster is in, you or anyone playing can reveal them.',
    placement: 'bottom',
    next: 'sealed-event-reveal',
    nextLabel: 'Next',
  },
  'sealed-event-reveal': {
    task: 'tournament',
    target: 'sealed-event-reveal',
    page: 'tournament',
    href: '/tournaments',
    title: 'Reveal together',
    description: 'One press opens every sealed roster at once, and entrants can start their battles from then on.',
    placement: 'bottom-end',
    next: 'sealed-event-status',
    nextLabel: 'Next',
    optional: true,
  },
  'sealed-event-status': {
    task: 'tournament',
    target: 'sealed-event-status',
    page: 'tournament',
    href: '/tournaments',
    title: 'Your own place',
    description: 'Players see this same page. This card is where you join, seal your roster, and start battles once the rosters are out.',
    placement: 'bottom',
    final: true,
  },
  'reference-search': {
    task: 'reference',
    target: 'global-search',
    page: 'home',
    href: '/',
    title: 'Search everything',
    description: 'Search for a unit, rule, faction, mission, or one of your armies. Open a result to read it.',
    placement: 'left',
    final: true,
  },
  'community-public': {
    task: 'community',
    target: 'home-public',
    page: 'home',
    href: '/',
    title: 'Anybody’s games',
    description: 'Battles shared with everyone. Watching one takes no seat and changes nothing in it.',
    placement: 'top',
    final: true,
  },
  'tools-input': {
    task: 'roster-tools',
    target: 'import-input',
    entry: 'tools-import',
    page: 'rosters',
    href: '/rosters',
    title: 'Paste your army',
    description:
      'Paste the exported text or exchange code, then choose Import pasted roster. A link to another army builder is not an army-text export.',
    placement: 'top',
    next: 'tools-review',
  },
  'tools-review': {
    task: 'roster-tools',
    target: 'import-review',
    entry: 'tools-import',
    page: 'rosters',
    href: '/rosters',
    title: 'Check what matched',
    description:
      'Review matched entries, points, and any warnings. Missing units are left out; unmatched equipment uses the defaults. Edit your text to try again, or accept the reviewed list to open it.',
    placement: 'top',
    next: 'tools-finished',
  },
  'tools-finished': {
    task: 'roster-tools',
    target: 'roster-points',
    page: 'roster',
    href: '/rosters',
    title: 'Your imported army',
    description:
      'Check the points and equipment before playing. Without an account, this device keeps the draft; Save roster takes you through signing in and returns you to your army.',
    placement: 'top',
    final: true,
  },
  'group-start': {
    task: 'group',
    target: 'create-group',
    page: 'groups',
    href: '/groups',
    title: 'Start a group',
    description: 'A group keeps one leaderboard for the people you play with, from a few friends to a shop’s open night.',
    placement: 'bottom-end',
    next: 'group-access',
  },
  'group-access': {
    task: 'group',
    target: 'group-access',
    page: 'groups',
    href: '/groups',
    title: 'Who finds it, who gets in',
    description:
      'A public group is listed on the Groups page; a private one is found only through its link. Choose You approve to check each request first. Both can change later.',
    placement: 'right',
    next: 'group-create',
    nextLabel: 'Next',
  },
  'group-create': {
    task: 'group',
    target: 'group-create',
    page: 'groups',
    href: '/groups',
    title: 'Create it',
    description: 'You land on the group’s own page, where you invite players and start games.',
    placement: 'top',
    next: 'group-invite',
  },
  'group-invite': {
    task: 'group',
    target: 'group-invite',
    page: 'group',
    href: '/groups',
    title: 'Invite your players',
    description:
      'The group’s link is its invite. Send it to the people you play with; requests to join wait on this page when you approve each player.',
    placement: 'bottom-end',
    next: 'group-new-game',
    nextLabel: 'Next',
  },
  'group-new-game': {
    task: 'group',
    target: 'group-new-game',
    page: 'group',
    href: '/groups',
    title: 'Play for the group',
    description:
      'New game seats other members, and the battle counts for the group. A battle started from Battles counts too when its players choose the group at setup.',
    placement: 'bottom-end',
    next: 'group-tabs',
    nextLabel: 'Next',
  },
  'group-tabs': {
    task: 'group',
    target: 'group-tabs',
    page: 'group',
    href: '/groups',
    title: 'Follow the standings',
    description:
      'The leaderboard ranks members by their finished group games. An organizer can also run a league, a round robin with its own fixtures, from the League tab.',
    placement: 'bottom',
    final: true,
  },
  'collection-add': {
    task: 'collection',
    target: 'collection-add',
    page: 'collection',
    href: '/collection',
    title: 'Add what you own',
    description: 'Search for a datasheet you have models for. A datasheet’s own page can add it too, from its Add menu.',
    placement: 'bottom',
    next: 'collection-counts',
    nextLabel: 'Next',
  },
  'collection-counts': {
    task: 'collection',
    target: 'collection-counts',
    page: 'collection',
    href: '/collection',
    title: 'Owned, built, painted',
    description:
      'Set how many models you own, then how many of those are built and painted. Each army, and the shelf at the top, totals them.',
    placement: 'bottom',
    optional: true,
    next: 'collection-menu',
    nextLabel: 'Next',
  },
  'collection-menu': {
    task: 'collection',
    target: 'collection-menu',
    page: 'collection',
    href: '/collection',
    title: 'One kit, several datasheets',
    description:
      'Can also be… in this menu lets the same models stand in for another datasheet, such as a magnetised kit’s other builds. Your rosters still count each model once.',
    placement: 'bottom-end',
    optional: true,
    next: 'collection-wishlist',
    nextLabel: 'Next',
  },
  'collection-wishlist': {
    task: 'collection',
    target: 'collection-wishlist',
    page: 'collection',
    href: '/collection',
    title: 'Plan what to buy',
    description:
      'Want a datasheet… adds models you mean to buy, and Want more on a datasheet you own adds more of it. Each army keeps them in its wishlist line, with suggestions from your battles, and Move to shelf puts them on your shelf when they arrive.',
    placement: 'bottom',
    next: 'collection-exchange',
    nextLabel: 'Next',
  },
  'collection-exchange': {
    task: 'collection',
    target: 'collection-exchange',
    page: 'collection',
    href: '/collection',
    title: 'Use a spreadsheet',
    description:
      'Export CSV saves your shelf and wishlist as a spreadsheet. Import CSV shows what a file will change before it adds anything.',
    placement: 'bottom-end',
    final: true,
  },
}

const onboardingFocusSchema = z
  .object({ task: z.enum(onboardingTaskIds), step: z.enum(onboardingStepIds) })
  .refine(({ task, step }) => ONBOARDING_UI[step].task === task)

export function openOnboarding(task: OnboardingTaskId, step?: OnboardingStepId) {
  window.dispatchEvent(new CustomEvent<OnboardingFocus>(ONBOARDING_EVENT, { detail: { task, step: step ?? FIRST_ONBOARDING_STEP[task] } }))
}

/** Moves the guide on within one page, where a dialog or a selection is the whole transition. */
export function advanceOnboarding(task: OnboardingTaskId, from: OnboardingStepId, to: OnboardingStepId) {
  window.dispatchEvent(new CustomEvent<OnboardingAdvanceEvent>(ONBOARDING_ADVANCE_EVENT, { detail: { task, from, to } }))
}

export function nextOnboardingFocus(focus: OnboardingFocus | undefined, advance: OnboardingAdvanceEvent) {
  if (!focus || focus.task !== advance.task || focus.step !== advance.from) return focus
  return { task: advance.task, step: advance.to } satisfies OnboardingFocus
}

/** The step a player reaches by arriving on the next step's own page, rather than by pressing anything. */
export function focusAfterOnboardingNavigation(focus: OnboardingFocus | undefined, page: OnboardingPage | undefined) {
  if (!focus || !page) return focus
  const step = ONBOARDING_UI[focus.step]
  const next = step.next ? ONBOARDING_UI[step.next] : undefined
  if (!step.next || !next || next.page === step.page || next.page !== page) return focus
  return { task: focus.task, step: step.next } satisfies OnboardingFocus
}

/** Optional controls can be absent without the guide losing its place. */
export function onboardingStepPastAbsentTarget(step: OnboardingStepId): OnboardingStepId | undefined {
  const current = ONBOARDING_UI[step]
  return current.optional ? current.next : undefined
}

/**
 * Whether the compact prompt would rather sit at the top of the screen.
 *
 * A phone puts the card at the foot of the window, which is exactly where the roster
 * keeps its points and its Add units button — so a card describing one of those would
 * cover it. It moves out of the way rather than the control moving.
 */
export function onboardingPromptAtTop(targetBottom: number | undefined, viewportHeight: number) {
  return targetBottom !== undefined && targetBottom > viewportHeight * 0.6
}

/** A stretch of the screen from top to bottom, in pixels from the top of the window. */
export type OnboardingSpan = { top: number; bottom: number }

/**
 * Where a prompt goes so it stays on screen without covering the control it describes,
 * and how far that control first scrolls (negative moves it down the screen).
 *
 * `screen` is where the prompt may sit, below the header. An `attached` prompt sits `gap`
 * above or below its control, as a popover does; a card sits at the top or the foot of `screen`.
 * A side the prompt would leave the screen or cover the control on gives way to the other. A control
 * too tall for either, such as a list longer than the screen, scrolls as far as `slack` lets it (the
 * distance its page can still scroll up and down) and the prompt takes the side that covers the least of it,
 * above first: a list that moves down until the prompt fits above it is read from its start.
 */
export function onboardingPromptRoom({
  target,
  height,
  screen,
  gap,
  attached,
  above,
  slack,
}: {
  target: OnboardingSpan
  height: number
  screen: OnboardingSpan
  gap: number
  attached: boolean
  above: boolean
  slack: { up: number; down: number }
}): { above: boolean; scroll: number } {
  const spans = attached
    ? {
        above: { top: target.top - gap - height, bottom: target.top - gap },
        below: { top: target.bottom + gap, bottom: target.bottom + gap + height },
      }
    : { above: { top: screen.top, bottom: screen.top + height }, below: { top: screen.bottom - height, bottom: screen.bottom } }
  const fits = (span: OnboardingSpan) =>
    span.top >= screen.top && span.bottom <= screen.bottom && (span.bottom + gap <= target.top || span.top >= target.bottom + gap)
  if (fits(above ? spans.above : spans.below)) return { above, scroll: 0 }
  if (fits(above ? spans.below : spans.above)) return { above: !above, scroll: 0 }
  // Above, the control's top has to clear the prompt; below, its foot does, without its top leaving the screen.
  const lift = Math.min(Math.max(0, screen.top + height + gap - target.top), slack.up)
  const down = Math.max(0, Math.min(target.bottom - (screen.bottom - height - gap), slack.down, target.top - screen.top))
  const coveredAbove = Math.max(0, screen.top + height + gap - (target.top + lift))
  const coveredBelow = Math.max(0, target.bottom - down - (screen.bottom - height - gap))
  return coveredAbove <= coveredBelow ? { above: true, scroll: lift ? -lift : 0 } : { above: false, scroll: down }
}

/** The address a step needs, which is nothing at all when the player is already reading its page. */
export function onboardingHrefFor(step: OnboardingStepId, page: OnboardingPage | undefined): string | undefined {
  return ONBOARDING_UI[step].page === page ? undefined : ONBOARDING_UI[step].href
}

/** Where a step whose control is nowhere sends the player: the last step of its task an address reaches. */
export function onboardingStepEntry(step: OnboardingStepId): OnboardingStepId {
  const currentStep = ONBOARDING_UI[step]
  if (currentStep.entry) return currentStep.entry
  const first = FIRST_ONBOARDING_STEP[currentStep.task]
  let entry = first
  for (let current: OnboardingStepId | undefined = first; current; current = ONBOARDING_UI[current].next) {
    if (onboardingPage(ONBOARDING_UI[current].href) === ONBOARDING_UI[current].page) entry = current
    if (current === step) break
  }
  return entry
}

/** The rosters views that read other players' lists, where the discovery guide runs; `winning` is the old name links still carry. */
const DISCOVERY_VIEWS = new Set(['discover', 'tournament-lists', 'winning'])

/** The guide's name for an address, its path and, on the rosters page, the view its search names. */
export function onboardingPage(href: string): OnboardingPage | undefined {
  const { pathname, searchParams } = new URL(href, 'https://praetorium.invalid')
  if (pathname === '/') return 'home'
  if (pathname === '/simulator' || pathname === '/simulator/') return 'simulator'
  if (/^\/battles\/[^/]+\/?$/.test(pathname)) return 'battle'
  if (pathname === '/friends') return 'friends'
  if (pathname === '/rosters' || pathname === '/rosters/')
    return DISCOVERY_VIEWS.has(searchParams.get('view') ?? '') ? 'rosters-discover' : 'rosters'
  if (/^\/rosters\/(?:winning\/)?[^/]+\/?$/.test(pathname)) return 'roster'
  if (pathname === '/battles' || pathname === '/battles/') return 'battles'
  if (pathname === '/tournaments' || pathname === '/tournaments/') return 'tournaments'
  // The sample is not a tournament the tour can run on.
  if (/^\/tournaments\/sample\/?$/.test(pathname)) return undefined
  if (/^\/tournaments\/[^/]+\/?$/.test(pathname)) return 'tournament'
  if (pathname === '/groups' || pathname === '/groups/') return 'groups'
  if (/^\/groups\/[^/]+\/?$/.test(pathname)) return 'group'
  if (pathname === '/collection' || pathname === '/collection/') return 'collection'
  if (/^\/data-updates(?:\/[^/]+)?\/?$/.test(pathname)) return 'data-updates'
  if (pathname === '/leaderboard' || pathname === '/leaderboard/') return 'leaderboard'
  return undefined
}
