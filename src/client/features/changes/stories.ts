import type { ProductDoc } from '../../../contracts/productDocs'
import type { ReleaseArea } from '../../../core/releaseNotes'

export type Story = {
  /** Names the screenshot, and is how a browser remembers what it has seen, so it never changes. */
  slug: string
  /** The day it shipped, whose section of the page shows it. */
  date: string
  area: ReleaseArea
  /** The words its changeset opens with, whose line on the page it replaces. */
  title: string
  /** One line. How the feature works belongs in the docs, which are kept current when it changes. */
  summary: string
  /** The section of the docs that explains it. */
  doc: { slug: ProductDoc['slug']; section: string }
}

/** Remove the oldest story and its screenshot to add one past this, so the page never grows back into a log. */
export const STORIES_MAX = 24

/** Newest first, and a day's biggest first. CONTRIBUTING.md says what earns a story. */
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
    title: 'Play Combat Patrol',
    summary: 'Your patrol opens filled in, with its own mission.',
    doc: { slug: 'start-a-list', section: 'combat-patrol' },
  },
  {
    slug: 'start-a-battle',
    date: '2026-12-24',
    area: 'battles',
    title: 'Start a battle first, set it up later',
    summary: 'Add armies and missions as you play, or never.',
    doc: { slug: 'start-a-battle', section: 'start-before-everything-is-set-up' },
  },
  {
    slug: 'tournament-lists',
    date: '2026-12-24',
    area: 'rosters',
    title: 'See what tournament players take',
    summary: "The most taken factions, Detachments and units, and each list's record.",
    doc: { slug: 'import-a-list', section: 'import-a-tournament-list' },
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
