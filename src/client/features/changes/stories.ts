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
  /** Written long after the feature shipped, so it is on the page without being announced as new. */
  addedLater?: true
}

/** Remove the oldest story and its screenshot to add one past this, so the page never grows back into a log. */
export const STORIES_MAX = 24

/** Newest first, and a day's biggest first. CONTRIBUTING.md says what earns a story. */
export const STORIES: readonly Story[] = [
  {
    slug: 'last-list-standing',
    date: '2026-12-28',
    area: 'events',
    title: 'Play last list standing in your group',
    summary: 'Everyone brings several lists. One that loses is gone, and the last player with a list wins.',
    doc: { slug: 'groups', section: 'last-list-standing' },
  },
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
  {
    slug: 'customise-units',
    date: '2026-12-23',
    area: 'rosters',
    title: 'Customise units for narrative games',
    summary: 'Change any figure on the datasheet, and add or take away abilities.',
    doc: { slug: 'set-up-a-unit', section: 'customise-a-unit' },
    addedLater: true,
  },
  {
    slug: 'plan-deployment',
    date: '2026-12-15',
    area: 'rosters',
    title: "Plan your deployment on the mission's terrain",
    summary: 'Place your units on the board before the game, and save the plan.',
    doc: { slug: 'set-up-the-table', section: 'plan-a-deployment' },
    addedLater: true,
  },
  {
    slug: 'threats',
    date: '2026-11-14',
    area: 'battles',
    title: 'See how far each enemy unit can reach',
    summary: 'Move plus longest range, for every unit your opponent has left.',
    doc: { slug: 'play-the-game', section: 'threats' },
    addedLater: true,
  },
  {
    slug: 'stream-overlay',
    date: '2026-11-14',
    area: 'battles',
    title: 'Show the score on your stream',
    summary: 'A live overlay with both scores, for your streaming software.',
    doc: { slug: 'after-the-game', section: 'show-the-score-on-a-stream' },
    addedLater: true,
  },
  {
    slug: 'achievements',
    date: '2026-10-29',
    area: 'app',
    title: 'Earn medals on your profile',
    summary: 'For battles, lists, painted models and time with your group.',
    doc: { slug: 'after-the-game', section: 'achievements' },
    addedLater: true,
  },
  {
    slug: 'import-battles',
    date: '2026-10-29',
    area: 'battles',
    title: 'Import your games from other apps',
    summary: 'Bring in finished games from BattleBase or Best Coast Pairings.',
    doc: { slug: 'import-battles', section: 'import-your-games' },
    addedLater: true,
  },
  {
    slug: 'leagues',
    date: '2026-10-27',
    area: 'events',
    title: 'Run a round robin in your group',
    summary: 'Everyone plays everyone once, with a table that follows the results.',
    doc: { slug: 'groups', section: 'round-robins' },
    addedLater: true,
  },
  {
    slug: 'swiss-tournaments',
    date: '2026-10-25',
    area: 'events',
    title: 'Run a Swiss tournament',
    summary: 'Players on the same score meet each round, and the standings follow.',
    doc: { slug: 'run-a-tournament', section: 'swiss-rounds' },
    addedLater: true,
  },
  {
    slug: 'compare-rosters',
    date: '2026-10-12',
    area: 'simulator',
    title: 'Test a whole roster against another',
    summary: 'See how every unit does against every target, in one table.',
    doc: { slug: 'compare-rosters', section: 'read-the-table' },
    addedLater: true,
  },
  {
    slug: 'collection',
    date: '2026-10-11',
    area: 'app',
    title: 'Keep track of your models',
    summary: 'Count what you own, what is built and what is painted.',
    doc: { slug: 'copy-and-share', section: 'your-collection' },
    addedLater: true,
  },
]
