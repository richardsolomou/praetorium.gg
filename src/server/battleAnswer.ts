import { createHash, type Hash } from 'node:crypto'
import type { BattleWorkspace } from '../contracts/battleWorkspace'
import type { LoggedCommand } from '../core/battle'
import {
  BATTLE_PARTS_VERSION,
  type BattleChanges,
  type BattleMarks,
  type BattleSince,
  type LogChanges,
  type LogMark,
  type PartedScreen,
  screenChanges,
} from '../core/battleParts'

/** The device's copy of a battle beside its log. */
type DeviceCopy = Omit<BattleWorkspace, 'log'>

/** What a page that sent `since` is answered: the parts it lacks, or the screen in full with the marks to send next time. */
type AnswerSince<Screen> =
  | { changes: BattleChanges<DeviceCopy>; screen?: undefined; marks?: undefined; workspace?: undefined }
  | { changes?: undefined; screen: Screen; marks: BattleMarks; workspace?: BattleWorkspace }
/** The same, or today's answer for a page that sent no `since`: the screen, and its workspace where it asked. */
export type ScreenAnswer<Screen> =
  | AnswerSince<Screen>
  | { changes?: undefined; screen: Screen; marks?: undefined; workspace?: BattleWorkspace }

const digest = (hash: Hash) => hash.digest('base64url').slice(0, 22)

/**
 * What a reader's log (`visibleBattleLog`) adds to the one a page holds, and the mark of where it now ends. The entries
 * follow the page's last one only while the log up to there is still, entry for entry, what this reader would be sent; an
 * army rewritten in place or a removed command changes that, and then the whole log comes, as for a page that holds none.
 */
export function logChanges(log: readonly LoggedCommand[], since: true | LogMark): { mark: LogMark; changes: LogChanges } {
  const hash = createHash('sha256')
  let held = false
  for (const entry of log) {
    hash.update(JSON.stringify(entry)).update('\n')
    if (since !== true && entry.seq === since.seq) held = digest(hash.copy()) === since.digest
  }
  const mark = { seq: log.at(-1)?.seq ?? 0, digest: digest(hash) }
  const from = since !== true && held ? since.seq : 0
  return { mark, changes: { ...mark, from, entries: log.filter((entry) => entry.seq > from), count: log.length } }
}

/**
 * `screen`, the finished answer for its reader, as a page holding what `since` marks is sent it, with the log where the
 * page asked for one and `workspace`, the reader's own copy of the history, has it.
 */
export function answerSince<Screen extends PartedScreen>(
  since: BattleSince,
  screen: Screen,
  workspace: BattleWorkspace | undefined,
): AnswerSince<Screen> {
  const log = since.log && workspace ? logChanges(workspace.log, since.log) : undefined
  const { marks, changes } = screenChanges(screen, since.parts)
  if (!changes) {
    const held: BattleMarks = { v: BATTLE_PARTS_VERSION, parts: marks, ...(log ? { log: log.mark } : {}) }
    return { screen, marks: held, ...(log ? { workspace } : {}) }
  }
  if (!log || !workspace) return { changes }
  const { log: _entries, ...copy } = workspace
  return { changes: { ...changes, log: log.changes, copy } }
}
