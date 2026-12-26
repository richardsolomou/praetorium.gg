import type { ProductDoc } from '../../../contracts/productDocs'
import type { ReleaseArea } from '../../../core/releaseNotes'

export type Story = {
  /** Names the screenshot, and is how a browser remembers what it has seen, so it never changes. */
  slug: string
  /** The day it shipped. */
  date: string
  area: ReleaseArea
  title: string
  /** One line. How the feature works belongs in the docs, which are kept current when it changes. */
  summary: string
  /** The section of the docs that explains it. */
  doc: { slug: ProductDoc['slug']; section: string }
}

/** Remove the oldest story and its screenshot to add one past this, so the page never grows back into a log. */
export const STORIES_MAX = 24

/** Newest first. CONTRIBUTING.md says what earns a story. */
export const STORIES: readonly Story[] = [
  {
    slug: 'plan-reserves',
    date: '2026-12-26',
    area: 'rosters',
    title: 'Plan your reserves before the game',
    summary: 'Choose which units start embarked or in reserves, then place them all at once at the table.',
    doc: { slug: 'set-up-a-unit', section: 'plan-reserves-and-embarked-units' },
  },
  {
    slug: 'combat-patrol',
    date: '2026-12-25',
    area: 'rosters',
    title: 'Combat Patrol, from box to final score',
    summary: "Your faction's patrol opens filled in, ready to play.",
    doc: { slug: 'start-a-list', section: 'combat-patrol' },
  },
  {
    slug: 'tournament-lists',
    date: '2026-12-25',
    area: 'rosters',
    title: 'What tournament players bring',
    summary: "The most taken factions, Detachments and units, and each list's record.",
    doc: { slug: 'import-a-list', section: 'import-a-tournament-list' },
  },
  {
    slug: 'start-a-battle',
    date: '2026-12-24',
    area: 'battles',
    title: 'Start playing, set up later',
    summary: 'New battle opens the battle itself. Add the rest when you like.',
    doc: { slug: 'start-a-battle', section: 'start-before-everything-is-set-up' },
  },
  {
    slug: 'damage-breakdown',
    date: '2026-12-24',
    area: 'simulator',
    title: 'See where the damage goes',
    summary: 'Follow each weapon from attacks to damage.',
    doc: { slug: 'read-the-results', section: 'see-where-each-weapon-s-attacks-stop' },
  },
]
