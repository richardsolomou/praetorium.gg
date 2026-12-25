import { useNavigate } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useState } from 'react'
import type { TagTarget } from './RosterTags'
import type { RosterLibrarySearch } from './rosterSearch'

/** The library's tag dialogs and the tag its address opens, none of which outlives the account whose tags they are. */
export function useLibraryTagState(address: RosterLibrarySearch, owner: string | undefined) {
  const navigate = useNavigate()
  const [picking, setPicking] = useState<TagTarget | null>(null)
  const [managingTags, setManagingTags] = useState(false)
  const [namingTag, setNamingTag] = useState(false)
  // When another account signs in, in any tab, an open picker or Manage tags closes rather than acting on its tags.
  const [taggingFor, setTaggingFor] = useState(owner)
  const [droppedTag, setDroppedTag] = useState<RosterLibrarySearch['tag']>()
  const leaving = Boolean(taggingFor && taggingFor !== owner)
  if (taggingFor !== owner) {
    if (leaving) setDroppedTag(address.tag)
    setTaggingFor(owner)
    setPicking(null)
    setManagingTags(false)
    setNamingTag(false)
  } else if (droppedTag !== undefined && address.tag !== droppedTag) {
    setDroppedTag(undefined)
  }
  // Hide the previous account's tag before navigation updates the address. A tag link opened while signed out still works.
  const hideTag = leaving || (droppedTag !== undefined && address.tag === droppedTag)
  const dropTagFilter = useEffectEvent((tag: RosterLibrarySearch['tag']) => {
    if (address.tag === tag) void navigate({ to: '/rosters', search: { ...address, tag: undefined }, replace: true, resetScroll: false })
  })
  useEffect(() => {
    if (droppedTag !== undefined) dropTagFilter(droppedTag)
  }, [droppedTag])
  return {
    search: hideTag ? { ...address, tag: undefined } : address,
    picking,
    setPicking,
    managingTags,
    setManagingTags,
    namingTag,
    setNamingTag,
  }
}
