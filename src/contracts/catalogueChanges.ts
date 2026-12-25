import type { CatalogueChange } from '../core/catalogueChanges'

/** By the slugs its address is built from. */
export type ReferenceLink = { kind: 'datasheet' | 'detachment'; faction: string; slug: string }

export type LinkedChange = CatalogueChange & { link: ReferenceLink | null }

/** Changes the same armies all recorded, as one block of an update's body. */
export type LinkedChangeGroup = {
  factions: { catalogueId: string; faction: string; slug: string | null }[]
  changes: LinkedChange[]
}

export type IndexedUpdate = {
  /** The fragment its row is addressed by. */
  anchor: string
  recordedAt: number
  /** A change several armies share counts once. */
  total: number
  /** Only a small update's row starts open. */
  open: boolean
  groups: LinkedChangeGroup[]
  /**
   * Changes past the change set's bound, counted so a reader knows the list is not the whole of it.
   */
  omitted: number
}
