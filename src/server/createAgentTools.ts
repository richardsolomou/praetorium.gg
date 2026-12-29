import { AgentTools } from './agentTools'
import { registerAccountMcpTools } from './accountMcp'
import { registerBattleTools } from './battleTools'
import { registerSkillTools } from './agentSkills'
import { registerChangeTools } from './changeTools'
import { registerCombatTools } from './combatTools'
import { registerCompareUnitsTools } from './compareUnitsTools'
import { registerFocusFireTools } from './focusFireTools'
import { registerOrganisedPlayTools } from './organisedPlayTools'
import { registerPublicPlayTools } from './publicPlayTools'
import { registerReferenceTools } from './referenceTools'
import { registerRosterComparisonTools } from './rosterComparison'
import { registerRosterTools } from './rosterTools'
import { NO_PRIVATE_READER, type PrivateRosterReader } from './rosterSources'
import { registerRosterAccountTools } from './rosterAccountTools'
import { registerRosterFileTools } from './rosterFileTools'
import { registerWinningListTools } from './winningListTools'
import { registerAdditionalAccountTools } from './additionalAccountTools'

/**
 * `reader` lets the roster tools read the caller's own private rosters by id; without it they read public and unlisted ones
 * only. `agent` names the calling client, so its saves within the idle window join one version of a list.
 */
export function createAgentTools(userId: string | null, reader: PrivateRosterReader = NO_PRIVATE_READER, agent = 'browser-agent') {
  const tools = new AgentTools()
  tools.section('account', () => registerAccountMcpTools(tools, userId, agent))
  tools.section('battles', () => registerBattleTools(tools, userId))
  tools.section('community', () => registerPublicPlayTools(tools))
  tools.section('reference', () => registerReferenceTools(tools))
  tools.section('combat', () => {
    registerCombatTools(tools, reader)
    registerFocusFireTools(tools, reader)
    registerCompareUnitsTools(tools, reader)
  })
  tools.section('reference', () => registerChangeTools(tools))
  tools.section('rosters', () => {
    registerRosterTools(tools, reader)
    registerRosterComparisonTools(tools, reader)
    registerRosterFileTools(tools)
    registerWinningListTools(tools)
    registerRosterAccountTools(tools, userId)
  })
  tools.section('events', () => registerOrganisedPlayTools(tools, userId))
  tools.section('account', () => registerAdditionalAccountTools(tools, userId))
  tools.section('skills', () => registerSkillTools(tools))
  return tools
}
