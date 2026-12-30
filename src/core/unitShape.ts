/** Model counts live on the choice each row points at, so no second copy can disagree. */

import { sameWargear } from './wargearNames'

/** `path` is empty for a unit whose size no selection changes, as every VS Data pick's is. */
export type UnitSize = { min: number; max: number; models: number; path: string[]; options?: number[] }

/** Beyond this a list is a scroll rather than a choice, and some data states no upper bound at all. */
const LISTED_MODEL_COUNTS = 30

/** Empty when there is nothing to choose or too much to list. */
export function modelCountChoices({ min, max, options }: { min: number; max: number; options?: readonly number[] }): number[] {
  const span = max - min + 1
  const choices = options
    ? options.filter((count) => count >= min && count <= max)
    : span <= LISTED_MODEL_COUNTS
      ? Array.from({ length: span }, (_, offset) => min + offset)
      : []
  return choices.length > 1 ? choices : []
}

export type ModelRowSource = { choiceKey: string; optionId: string }

export type ModelRow = ModelRowSource & {
  name: string
  alternatives?: ModelRowSource[]
  pieces?: string[]
  /** The VS Data wargear it holds, each piece of a bundle apart, which finds its weapon profiles. */
  wargearIds?: string[]
  /** Set where one row holds more than one of a piece: a pair of sponsons holds two heavy flamers. */
  each?: Record<string, number>
  separatePieces?: boolean
}

export type ModelKind = {
  name: string
  /**
   * `count` is stated only where swaps took some away; `each` names the models that carry more than one, such as a
   * Sanctifier with two hand flamers.
   */
  fixed: { name: string; wargearIds?: string[]; count?: number; each?: Record<string, number> }[]
  /** `within` names the choice option a standing model came with, such as a two-model weapons team. */
  members: { id: string; choiceKey: string | null; baseCount: number; within?: ModelRowSource }[]
  rows: ModelRow[]
}

export const modelFixedCount = (
  kind: Pick<ModelKind, 'members'>,
  piece: ModelKind['fixed'][number],
  countOf: (source: ModelRowSource) => number,
) =>
  piece.count ??
  kind.members.reduce(
    (total, member) =>
      total +
      (member.choiceKey ? countOf({ choiceKey: member.choiceKey, optionId: member.id }) : member.baseCount) *
        (piece.each?.[member.id] ?? 1),
    0,
  )

export const modelRowSources = (row: ModelRow): readonly ModelRowSource[] => [row, ...(row.alternatives ?? [])]

export const modelRowPieceCount = (row: Pick<ModelRow, 'each'>, piece: string) => row.each?.[piece] ?? 1

export const modelRowCount = (row: ModelRow, countOf: (source: ModelRowSource) => number) =>
  modelRowSources(row).reduce((total, source) => total + countOf(source), 0)

/** Nested choices own their equipment; their container must not count it again. */
export const modelRowPieces = (row: ModelRow, rows: readonly ModelRow[]) =>
  (row.pieces ?? [row.name]).filter(
    (piece) =>
      !rows.some(
        (other) =>
          other !== row &&
          sameWargear(other.name, piece) &&
          modelRowSources(row).some((source) => other.choiceKey.startsWith(`${source.choiceKey}/${source.optionId}/`)),
      ),
  )
