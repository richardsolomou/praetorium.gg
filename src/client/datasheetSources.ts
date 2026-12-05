import { useMemo } from 'react'
import { z } from 'zod'
import { sameSet } from '../core/collections'
import { NON_MATCHED_PLAY_KINDS, type NonMatchedPlayKind } from '../core/name'
import { parseStored, useStoredValue, writeStoredValue } from './storedValue'

export type DatasheetSource = 'matched' | NonMatchedPlayKind

export const DEFAULT_HIDDEN_SOURCES: ReadonlySet<DatasheetSource> = new Set(NON_MATCHED_PLAY_KINDS)

const HIDDEN_SOURCES_KEY = 'praetorium:hidden-datasheet-sources'
const hiddenSourcesSchema = z.array(z.enum(['matched', ...NON_MATCHED_PLAY_KINDS]))

export function useHiddenDatasheetSources() {
  const stored = useStoredValue(HIDDEN_SOURCES_KEY)
  return useMemo(() => {
    const hidden = parseStored(hiddenSourcesSchema, stored)
    return hidden ? new Set(hidden) : DEFAULT_HIDDEN_SOURCES
  }, [stored])
}

export function keepHiddenDatasheetSources(hidden: ReadonlySet<DatasheetSource>) {
  writeStoredValue(HIDDEN_SOURCES_KEY, sameSet([...hidden], [...DEFAULT_HIDDEN_SOURCES]) ? null : JSON.stringify([...hidden]))
}
