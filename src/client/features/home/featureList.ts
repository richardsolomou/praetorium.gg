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
  Users,
  UsersRound,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react'

type Feature = {
  id: string
  icon: LucideIcon
  title: string
  text: string
  /** The "Try it" link: a page a signed-out visitor can open. */
  tryIt: { label: string; link: object }
}

/** Every feature the signed-out home steps through, in its order: the essentials, then lists, then games. */
export const FEATURES = [
  {
    id: 'builder',
    icon: ScrollText,
    title: 'Roster builder',
    text: 'Build a list against the current points and checks, with attached leaders, transports and enhancements shown on each unit. No account needed.',
    tryIt: { label: 'Start a list', link: linkOptions({ to: '/rosters', search: { new: true } }) },
  },
  {
    id: 'simulator',
    icon: Calculator,
    title: 'Combat simulator',
    text: 'Pick two units and see the chance to destroy, the wounds and the models lost, shooting and melee together.',
    tryIt: { label: 'Open the simulator', link: linkOptions({ to: '/simulator' }) },
  },
  {
    id: 'tracker',
    icon: Swords,
    title: 'Battle tracker',
    text: 'Score, command points, phase and whose turn it is, on one strip every player reads across the table.',
    tryIt: { label: 'Watch a game', link: linkOptions({ to: '/battles' }) },
  },
  {
    id: 'rules',
    icon: UsersRound,
    title: 'Rules reference',
    text: 'Every datasheet’s profiles, weapons and keywords, readable offline once downloaded.',
    tryIt: { label: 'Browse the factions', link: linkOptions({ to: '/factions' }) },
  },
  {
    id: 'optimizer',
    icon: WandSparkles,
    title: 'Optimize your wargear',
    text: 'Find the loadout that does most against a target, or run one whole list against another.',
    tryIt: { label: 'Optimize a loadout', link: linkOptions({ to: '/simulator' }) },
  },
  {
    id: 'grades',
    icon: ClipboardCheck,
    title: 'Roster grades',
    text: 'Score a list out of 100 against tournament lists of the same size, centred on your faction’s, and see what it lacks.',
    tryIt: { label: 'Build a list to grade', link: linkOptions({ to: '/rosters', search: { new: true } }) },
  },
  {
    id: 'tournament-lists',
    icon: Trophy,
    title: 'Tournament lists',
    text: 'Browse tournament lists from recent events that are still legal today, and copy one to edit.',
    tryIt: { label: 'Browse tournament lists', link: linkOptions({ to: '/rosters', search: { view: 'tournament-lists' } }) },
  },
  {
    id: 'points-updates',
    icon: RefreshCw,
    title: 'Points updates',
    text: 'Saved lists a points or datasheet update changed are flagged, so nothing is out of date on game day.',
    tryIt: { label: 'See recent updates', link: linkOptions({ to: '/data-updates' }) },
  },
  {
    id: 'collection',
    icon: Boxes,
    title: 'Your collection',
    text: 'Mark the models you own and filter the builder to them.',
    tryIt: { label: 'Open your collection', link: linkOptions({ to: '/collection' }) },
  },
  {
    id: 'reminders',
    icon: Bell,
    title: 'Ability reminders',
    text: 'Your abilities come up in the phase they apply to, only on your screen.',
    tryIt: {
      label: 'How reminders work',
      link: linkOptions({ to: '/docs/$docId', params: { docId: 'play-the-game' }, hash: 'notes-timer-and-reminders' }),
    },
  },
  {
    id: 'replay',
    icon: RotateCcw,
    title: 'Replay and record',
    text: 'Every turn is kept, so a disagreement can be settled afterwards. Games against friends count in your record.',
    tryIt: { label: 'See the leaderboard', link: linkOptions({ to: '/leaderboard', search: { faction: undefined } }) },
  },
  {
    id: 'play-your-way',
    icon: Swords,
    title: 'Play your way',
    text: 'Play 1v1, 2v1 or 2v2 with friends, or a practice game on your own to learn the tracker.',
    tryIt: { label: 'Browse public games', link: linkOptions({ to: '/battles' }) },
  },
  {
    id: 'groups',
    icon: Users,
    title: 'Groups, leagues and tournaments',
    text: 'Keep a running table with your group, or run a tournament where everyone seals a list first.',
    tryIt: { label: 'Open a sample tournament', link: linkOptions({ to: '/tournaments/sample' }) },
  },
  {
    id: 'colosseum',
    icon: Crosshair,
    title: 'King of the Colosseum',
    text: 'The 600-point format, with its own limits in the builder and its own battlefield at the table. Pick it as the battle size when you start a list.',
    tryIt: { label: 'Start a list', link: linkOptions({ to: '/rosters', search: { new: true } }) },
  },
] as const satisfies readonly Feature[]

export type FeatureId = (typeof FEATURES)[number]['id']
