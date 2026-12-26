import type { LinkProps } from '@tanstack/react-router'
import type { ReleaseArea } from '../../../core/releaseNotes'

export type Story = {
  /** Names the screenshot and the `#` address, and is how a browser remembers what it has seen, so it never changes. */
  slug: string
  /** The day it shipped. */
  date: string
  area: ReleaseArea
  title: string
  text: string
  /** What the screenshot shows, for players who can't see it. */
  alt: string
  link: Pick<LinkProps, 'to' | 'search'> & { label: string }
}

/** Remove the oldest story and its screenshot to add one past this, so the page never grows back into a log. */
export const STORIES_MAX = 24

/** Newest first. CONTRIBUTING.md says what earns a story. */
export const STORIES: readonly Story[] = [
  {
    slug: 'combat-patrol',
    date: '2026-12-25',
    area: 'rosters',
    title: 'Combat Patrol, from box to final score',
    text: "Pick Combat Patrol as the battle size and choose your faction's patrol: the list opens filled in, with only the Enhancement left to choose. Start a battle from it and your patrol's own mission is ready to score.",
    alt: 'A Combat Patrol list, with every unit of the box already in it',
    link: { to: '/rosters/new', search: { limit: 0 }, label: 'Build a Combat Patrol' },
  },
  {
    slug: 'tournament-lists',
    date: '2026-12-25',
    area: 'rosters',
    title: 'What tournament players bring',
    text: 'Discover shows which factions, Detachments and units tournament players take most. Each list carries its record, such as 5–1, and you can filter down to the undefeated ones.',
    alt: 'The most taken factions, Detachments and units across tournament lists',
    link: { to: '/rosters', search: { view: 'discover', source: 'tournament' }, label: 'Browse tournament lists' },
  },
  {
    slug: 'start-a-battle',
    date: '2026-12-24',
    area: 'battles',
    title: 'Start playing, set up later',
    text: 'New battle opens the battle itself. Add armies, missions and the battlefield before the first turn, during the game, or never.',
    alt: 'A new battle, with its setup listed as steps you can fill in or skip',
    link: { to: '/battles', label: 'Open Battles' },
  },
  {
    slug: 'damage-breakdown',
    date: '2026-12-24',
    area: 'simulator',
    title: 'See where the damage goes',
    text: 'Open Breakdown under a result to follow each weapon from attacks to hits, wounds, unsaved wounds and damage. You can also send up to six units at one target and see what each one adds.',
    alt: 'A simulator result with each weapon followed from attacks to damage',
    link: { to: '/simulator', label: 'Open the simulator' },
  },
]
