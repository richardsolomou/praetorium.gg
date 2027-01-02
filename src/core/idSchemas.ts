import { z } from 'zod'
import { POINTS_BUDGET_MAX, ROSTER_NAME_MAX_LENGTH } from './battleFormat'

export const idSchema = z.string().min(1).max(64)
/** VS Data's IDs run past 64 characters. */
export const ruleIdSchema = z.string().min(1).max(128)
export const vsIdSchema = z.string().min(1).max(256)
/** A unit only VS Data defines is named `vs:` and its VS Data ID, which can run longer than a catalogue ID. */
export const entryIdSchema = vsIdSchema
/** A fielded unit's key holds its pick's place and its `entryId`. */
export const unitKeySchema = z.string().min(1).max(300)
export const rosterLimitSchema = z.number().int().min(0).max(POINTS_BUDGET_MAX)
export const nameSchema = z.string().min(1).max(ROSTER_NAME_MAX_LENGTH)
export const detachmentIdSchema = z.string().min(1).max(128)
