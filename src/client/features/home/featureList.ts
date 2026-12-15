import { linkOptions } from '@tanstack/react-router'
import {
  Bell,
  Boxes,
  Calculator,
  ClipboardCheck,
  Crosshair,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Swords,
  Trophy,
  UserPlus,
  Users,
  UsersRound,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react'

export const FEATURE_GROUPS = ['Essentials', 'Lists', 'Games'] as const

type Feature = {
  id: string
  icon: LucideIcon
  title: string
  group: (typeof FEATURE_GROUPS)[number]
  /** One line, short enough to sit beside the name on a wide screen. */
  text: string
  /** The "Try it" link: a page a signed-out visitor can open. */
  tryIt: { label: string; link: object }
}

/** Every feature the signed-out home steps through, in its order, which runs through `FEATURE_GROUPS` group by group. */
export const FEATURES = [
  {
    id: 'builder',
    icon: ScrollText,
    title: 'Roster builder',
    group: 'Essentials',
    text: 'Live points and checks, with leaders, transports and enhancements on each unit.',
    tryIt: { label: 'Start a list', link: linkOptions({ to: '/rosters', search: { new: true } }) },
  },
  {
    id: 'simulator',
    icon: Calculator,
    title: 'Combat simulator',
    group: 'Essentials',
    text: 'Pick two units and see the odds to destroy, shooting and melee together.',
    tryIt: { label: 'Open the simulator', link: linkOptions({ to: '/simulator' }) },
  },
  {
    id: 'tracker',
    icon: Swords,
    title: 'Battle tracker',
    group: 'Essentials',
    text: 'Score, command points, phase and turn on one strip both players read.',
    tryIt: { label: 'Watch a game', link: linkOptions({ to: '/battles' }) },
  },
  {
    id: 'rules',
    icon: UsersRound,
    title: 'Rules reference',
    group: 'Essentials',
    text: 'Every datasheet’s profiles, weapons and keywords, offline once downloaded.',
    tryIt: { label: 'Browse the factions', link: linkOptions({ to: '/factions' }) },
  },
  {
    id: 'optimizer',
    icon: WandSparkles,
    title: 'Optimize your wargear',
    group: 'Lists',
    text: 'Find the loadout that does most against a target.',
    tryIt: { label: 'Optimize a loadout', link: linkOptions({ to: '/simulator' }) },
  },
  {
    id: 'grades',
    icon: ClipboardCheck,
    title: 'Roster grades',
    group: 'Lists',
    text: 'A list scored out of 100 against tournament lists of its size.',
    tryIt: { label: 'Build a list to grade', link: linkOptions({ to: '/rosters', search: { new: true } }) },
  },
  {
    id: 'tournament-lists',
    icon: Trophy,
    title: 'Tournament lists',
    group: 'Lists',
    text: 'Recent tournament lists that are still legal today, ready to copy.',
    tryIt: { label: 'Browse tournament lists', link: linkOptions({ to: '/rosters', search: { view: 'tournament-lists' } }) },
  },
  {
    id: 'points-updates',
    icon: RefreshCw,
    title: 'Points updates',
    group: 'Lists',
    text: 'Saved lists a points or datasheet update changed are flagged.',
    tryIt: { label: 'See recent updates', link: linkOptions({ to: '/data-updates' }) },
  },
  {
    id: 'collection',
    icon: Boxes,
    title: 'Your collection',
    group: 'Lists',
    text: 'Mark the models you own and filter the builder to them.',
    tryIt: { label: 'Open your collection', link: linkOptions({ to: '/collection' }) },
  },
  {
    id: 'reminders',
    icon: Bell,
    title: 'Ability reminders',
    group: 'Games',
    text: 'Your abilities come up in the phase they apply to, on your screen only.',
    tryIt: {
      label: 'How reminders work',
      link: linkOptions({ to: '/docs/$docId', params: { docId: 'play-the-game' }, hash: 'notes-timer-and-reminders' }),
    },
  },
  {
    id: 'replay',
    icon: RotateCcw,
    title: 'Replay and record',
    group: 'Games',
    text: 'Every turn is kept, and games against friends count in your record.',
    tryIt: { label: 'See the leaderboard', link: linkOptions({ to: '/leaderboard', search: { faction: undefined } }) },
  },
  {
    id: 'play-your-way',
    // Not the tracker's swords: the names beside each other need icons that differ.
    icon: UserPlus,
    title: 'Play your way',
    group: 'Games',
    text: '1v1, 2v1 or 2v2 with friends, or a practice game on your own.',
    tryIt: { label: 'Browse public games', link: linkOptions({ to: '/battles' }) },
  },
  {
    id: 'groups',
    icon: Users,
    title: 'Groups, leagues and tournaments',
    group: 'Games',
    text: 'A running table for your group, or a tournament with sealed lists.',
    tryIt: { label: 'Open a sample tournament', link: linkOptions({ to: '/tournaments/sample' }) },
  },
  {
    id: 'colosseum',
    icon: Crosshair,
    title: 'King of the Colosseum',
    group: 'Games',
    text: 'The 600-point format, with its own limits and its own battlefield.',
    tryIt: { label: 'Start a list', link: linkOptions({ to: '/rosters', search: { new: true } }) },
  },
] as const satisfies readonly Feature[]

export type FeatureId = (typeof FEATURES)[number]['id']
