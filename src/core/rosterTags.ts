import { z } from 'zod'
import { uniqueBy } from './collections'

export const ROSTER_TAG_NAME_MAX_LENGTH = 40
export const ROSTER_TAGS_PER_LIST_MAX = 20
/** How many different tags a player may use across their lists. */
export const ROSTER_TAGS_MAX = 200
const TAGGED_ROSTERS_MAX = 2_000
const id = z.string().min(1).max(64)

/**
 * What a tag is known by whatever its case, so "Tournament" and "tournament" are one tag. It ignores the reader's locale,
 * so a server and a browser in different languages agree on which names are one.
 */
export const tagKey = (name: string) => name.trim().toLowerCase()
export const sameTagName = (left: string, right: string) => tagKey(left) === tagKey(right)

/** What the library calls the lists with no tag, so no tag may take the name, whatever its case. */
export const UNTAGGED_NAME = 'Untagged'
export const isReservedTagName = (name: string) => sameTagName(name, UNTAGGED_NAME)

/** Any name a player typed, such as an old folder's or the tag a change names. */
const nameText = z.string().trim().min(1).max(ROSTER_TAG_NAME_MAX_LENGTH)
/** A name a list may carry. */
const tagName = nameText.refine((name) => !isReservedTagName(name), `${UNTAGGED_NAME} is kept for rosters with no tags`)

/**
 * A player's tags: the names each list carries. A tag is only a name in use, so it lasts while a list carries it, and every
 * list spells it the same way. A variant carries its base's tags, so only bases are tagged, and a list with no tags has no
 * entry.
 */
export const rosterTagsSchema = z
  .strictObject({
    tagged: z
      .record(id, z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX))
      .refine((tagged) => Object.keys(tagged).length <= TAGGED_ROSTERS_MAX, 'too many tagged rosters'),
  })
  .refine(({ tagged }) => {
    const spellings = new Map<string, string>()
    for (const names of Object.values(tagged)) {
      if (new Set(names.map(tagKey)).size !== names.length) return false
      for (const name of names) {
        if ((spellings.get(tagKey(name)) ?? name) !== name) return false
        spellings.set(tagKey(name), name)
      }
    }
    return spellings.size <= ROSTER_TAGS_MAX
  }, 'a list carries a tag twice, a tag is spelled two ways, or there are too many tags')

export type RosterTags = z.infer<typeof rosterTagsSchema>

export const NO_ROSTER_TAGS: RosterTags = { tagged: {} }

/** The tags on a list, read as the list's own entry only, so an id such as `constructor` never reads an inherited one. */
export const tagsOn = (tags: RosterTags, rosterId: string): readonly string[] =>
  Object.hasOwn(tags.tagged, rosterId) ? tags.tagged[rosterId]! : []

/** Every tag in use, as its lists spell it. */
export const rosterTagNames = (tags: RosterTags) => uniqueBy(Object.values(tags.tagged).flat(), tagKey)

const rosterIdsSchema = z.array(id).min(1).max(100)
const tagNames = z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX)

/**
 * One change a player makes to their tags, saved on its own so it applies to whatever the server holds by then. Names
 * match whatever their case, and a name already in use keeps the spelling it has. Renaming and deleting reach every list
 * that carries the tag. Renaming a tag to another's name merges the two only when `merge` says so, so a rename queued
 * offline never merges into a tag another device made meanwhile.
 */
export const rosterTagChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), rosterIds: rosterIdsSchema, names: tagNames }),
  z.strictObject({ kind: z.literal('remove'), rosterIds: rosterIdsSchema, names: z.array(nameText).min(1).max(ROSTER_TAGS_PER_LIST_MAX) }),
  z.strictObject({ kind: z.literal('rename'), from: nameText, to: tagName, merge: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('delete'), name: nameText }),
])

export type RosterTagChange = z.infer<typeof rosterTagChangeSchema>

// Before tags, lists were filed in nested folders, saved as a document in `roster_folders`. A player's first read takes
// their tags from it once; nothing writes it again, so an earlier app version still reads it as it left it.

/** Folders as the app before tags saved them, which a tab opened before tags still reads. */
export const rosterFolderDocumentSchema = z.object({
  folders: z.array(z.object({ id, name: nameText, parentId: id.nullable() })),
  filed: z.record(id, id),
})

/** A folder's name as a tag: one named like the lists with no tag says it was a folder, as no tag may take that name. */
const folderTagName = (name: string) => (isReservedTagName(name) ? `${name.trim()} folder` : name.trim())

/**
 * Tags from saved folders. Each list carries its folder's name and the name of every folder above it, so a parent's tag
 * shows the lists its folder showed with everything inside it. Folders that share a name are one tag, spelled as the
 * first of them is, and a folder holding no list leaves no tag.
 */
export function tagsFromFolders(saved: unknown): RosterTags {
  const { folders, filed } = rosterFolderDocumentSchema.parse(saved)
  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const spelling = new Map<string, string>()
  for (const folder of folders) {
    const name = folderTagName(folder.name)
    if (!spelling.has(tagKey(name))) spelling.set(tagKey(name), name)
  }
  const pathOf = (folderId: string) => {
    const path: string[] = []
    const seen = new Set<string>()
    for (let at = folderById.get(folderId); at && !seen.has(at.id); at = at.parentId ? folderById.get(at.parentId) : undefined) {
      seen.add(at.id)
      path.push(spelling.get(tagKey(folderTagName(at.name)))!)
    }
    return uniqueBy(path, tagKey)
  }
  return {
    tagged: Object.fromEntries(
      Object.entries(filed).flatMap(([rosterId, folderId]) => {
        const names = pathOf(folderId)
        return names.length ? [[rosterId, names]] : []
      }),
    ),
  }
}

/** Reads a saved tags document, or, for a device copy kept before tags, the folders it held. */
export function readRosterTags(saved: unknown): RosterTags {
  const tags = rosterTagsSchema.safeParse(saved)
  return tags.success ? tags.data : tagsFromFolders(saved)
}

/** Only the lists in `groups`, the variant groups the player still has. */
export const liveRosterTags = (tags: RosterTags, groups: ReadonlySet<string>): RosterTags => ({
  tagged: Object.fromEntries(Object.entries(tags.tagged).filter(([group]) => groups.has(group))),
})

/** `name` as the player's lists already spell it, or as given when none carries it. */
const spelled = (current: RosterTags, name: string) => rosterTagNames(current).find((used) => sameTagName(used, name)) ?? name.trim()

/** The tags with `names` applied to each of `rosterIds`; built anew, so no id can reach the object's prototype. */
function withNames(current: RosterTags, rosterIds: readonly string[], names: (existing: readonly string[]) => string[]): RosterTags {
  const tagged = new Map(Object.entries(current.tagged))
  for (const rosterId of rosterIds) {
    const next = uniqueBy(names(tagged.get(rosterId) ?? []), tagKey)
    if (next.length) tagged.set(rosterId, next)
    else tagged.delete(rosterId)
  }
  return { tagged: Object.fromEntries(tagged) }
}

/** The change applied, or null when it cannot apply, such as a rename into a tag in use that does not ask to merge. */
function applyOne(current: RosterTags, change: RosterTagChange): RosterTags | null {
  switch (change.kind) {
    case 'add': {
      const names = change.names.map((name) => spelled(current, name))
      return withNames(current, change.rosterIds, (existing) => [...existing, ...names])
    }
    case 'remove':
      return withNames(current, change.rosterIds, (existing) =>
        existing.filter((name) => !change.names.some((gone) => sameTagName(gone, name))),
      )
    case 'rename': {
      const into = rosterTagNames(current).find((name) => !sameTagName(name, change.from) && sameTagName(name, change.to))
      if (into && !change.merge) return null
      // Renamed to its own name in another case, a tag is respelled.
      const to = into ?? change.to.trim()
      return withNames(current, Object.keys(current.tagged), (existing) =>
        existing.map((name) => (sameTagName(name, change.from) ? to : name)),
      )
    }
    case 'delete':
      return withNames(current, Object.keys(current.tagged), (existing) => existing.filter((name) => !sameTagName(name, change.name)))
  }
}

/**
 * Applies one change, or answers null when it cannot: a list would pass the number of tags it may carry, the player the
 * number of tags they may keep, or a rename would merge unasked. With `groups`, the variant groups the player still has,
 * tags on deleted lists are dropped as it goes.
 */
export function changedRosterTags(current: RosterTags, change: RosterTagChange, groups?: ReadonlySet<string>): RosterTags | null {
  const changed = applyOne(current, change)
  if (!changed) return null
  const next = groups ? liveRosterTags(changed, groups) : changed
  return rosterTagsSchema.safeParse(next).success ? next : null
}

/** Applies a change, or keeps the tags as they are when it cannot apply, as a device does until the server answers. */
export const applyRosterTagChange = (current: RosterTags, change: RosterTagChange) => changedRosterTags(current, change) ?? current
