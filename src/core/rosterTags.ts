import { z } from 'zod'
import { byId, uniqueBy } from './collections'

export const ROSTER_TAG_NAME_MAX_LENGTH = 40
export const ROSTER_TAGS_PER_LIST_MAX = 20
export const ROSTER_TAGS_MAX = 200
export const TAGGED_ROSTERS_MAX = 2_000
const id = z.string().min(1).max(64)

/** Case-insensitive, and ignores the reader's locale so a server and a browser in different languages agree. */
export const tagKey = (name: string) => name.trim().toLowerCase()
export const sameTagName = (left: string, right: string) => tagKey(left) === tagKey(right)

/** No tag may take this name, whatever its case. */
export const UNTAGGED_NAME = 'Untagged'
export const isReservedTagName = (name: string) => sameTagName(name, UNTAGGED_NAME)

/** Half of a character, which a link cannot carry, so a tag's address could not name it. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
/** Any name a player typed, such as an old folder's or the tag a change names. */
const nameText = z.string().trim().min(1).max(ROSTER_TAG_NAME_MAX_LENGTH)
const tagName = nameText
  .refine((name) => !isReservedTagName(name), `${UNTAGGED_NAME} is kept for rosters with no tags`)
  .refine((name) => !LONE_SURROGATE.test(name), 'a tag name holds half a character')

/**
 * A tag is only a name in use, so it lasts while a list carries it, spelled one way everywhere; variants carry their base's
 * tags, so only bases have entries.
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

/** Own entries only, so an id such as `constructor` never reads an inherited one. */
export const tagsOn = (tags: RosterTags, rosterId: string): readonly string[] =>
  Object.hasOwn(tags.tagged, rosterId) ? tags.tagged[rosterId]! : []

export const rosterTagNames = (tags: RosterTags) => uniqueBy(Object.values(tags.tagged).flat(), tagKey)

const rosterIdsSchema = z.array(id).min(1).max(100)
const tagNames = z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX)

/**
 * Saved on its own so it applies to whatever the server holds by then; a rename merges into an existing tag only when
 * `merge` says so, so one queued offline never merges into a tag another device made meanwhile.
 */
export const rosterTagChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), rosterIds: rosterIdsSchema, names: tagNames }),
  z.strictObject({ kind: z.literal('remove'), rosterIds: rosterIdsSchema, names: z.array(nameText).min(1).max(ROSTER_TAGS_PER_LIST_MAX) }),
  z.strictObject({ kind: z.literal('rename'), from: nameText, to: tagName, merge: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('delete'), name: nameText }),
])

export type RosterTagChange = z.infer<typeof rosterTagChangeSchema>

// A player's first read takes their tags from their old folders once; nothing writes `roster_folders` again, so an earlier
// app version still reads it.

/** A tab opened before tags still reads this. */
export const rosterFolderDocumentSchema = z.object({
  folders: z.array(z.object({ id, name: nameText, parentId: id.nullable() })),
  filed: z.record(id, id),
})

/**
 * One named like the lists with no tag says it was a folder, and half a character, which a folder name could hold, is
 * dropped.
 */
const folderTagName = (name: string) => {
  const whole = name.replaceAll(new RegExp(LONE_SURROGATE, 'g'), '').trim() || 'Folder'
  return isReservedTagName(whole) ? `${whole} folder` : whole
}

/**
 * A list also carries every folder above its own, so a parent's tag shows what its folder showed; folders sharing a name
 * are one tag, spelled as the first is.
 */
export function tagsFromFolders(saved: unknown): RosterTags {
  const { folders, filed } = rosterFolderDocumentSchema.parse(saved)
  const folderById = byId(folders)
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

/** `groups` holds the variant groups the player still has. */
export const liveRosterTags = (tags: RosterTags, groups: ReadonlySet<string>): RosterTags => ({
  tagged: Object.fromEntries(Object.entries(tags.tagged).filter(([group]) => groups.has(group))),
})

/** Built anew, so no id can reach the object's prototype. */
function withNames(current: RosterTags, rosterIds: readonly string[], names: (existing: readonly string[]) => string[]): RosterTags {
  const tagged = new Map(Object.entries(current.tagged))
  for (const rosterId of rosterIds) {
    const next = uniqueBy(names(tagged.get(rosterId) ?? []), tagKey)
    if (next.length) tagged.set(rosterId, next)
    else tagged.delete(rosterId)
  }
  return { tagged: Object.fromEntries(tagged) }
}

/** Null when it cannot apply, such as a rename into a tag in use that does not ask to merge. */
function applyOne(current: RosterTags, change: RosterTagChange): RosterTags | null {
  switch (change.kind) {
    case 'add': {
      // A tag in use keeps the spelling the player's lists carry.
      const used = rosterTagNames(current)
      const names = change.names.map((name) => used.find((spelling) => sameTagName(spelling, name)) ?? name.trim())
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

/** Null when a list or the player would pass their tag limits, or a rename would merge unasked. */
export function changedRosterTags(current: RosterTags, change: RosterTagChange): RosterTags | null {
  const next = applyOne(current, change)
  return next && rosterTagsSchema.safeParse(next).success ? next : null
}

/** As a device does until the server answers. */
export const applyRosterTagChange = (current: RosterTags, change: RosterTagChange) => changedRosterTags(current, change) ?? current
