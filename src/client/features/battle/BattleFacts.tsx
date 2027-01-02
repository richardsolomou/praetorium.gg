import { useQuery } from '@tanstack/react-query'
import { battleSizeText } from '../../../core/battleFormat'
import { deploymentFor } from '../../battleSummary'
import { Fact } from '../../components/Fact'
import { deploymentsQuery } from '../../queries'
import { formatName } from '../../sides'
import { GuideHelp } from '../onboarding/GuideHelp'
import { BattlefieldFact } from './BattlefieldFact'
import { HAND_SCORING_FOR_NOW, MANUAL_TRACKING_LIMITS } from './manualTracking'
import { MapCard } from './MapCard'
import { primaryUnapplied, type Twist, TwistName } from './MissionTwist'
import type { BattleSetup } from './setup/useBattleSetup'

export function BattleFacts({ setup, mission, twist }: { setup: BattleSetup; mission?: string; twist?: Twist }) {
  const { view, table, settingUp } = setup
  const { data: deployments } = useQuery(deploymentsQuery())
  const deployment = deploymentFor(view.deploymentId, deployments)
  return (
    <div className="space-y-3">
      <MapCard view={view} />
      {settingUp ? null : (
        <div className="flex items-start gap-2">
          <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-2 text-xs">
            {view.settings.manual ? null : <Fact label="Mission" value={mission ?? 'Matched play'} />}
            <Fact label="Mission pack" value={setup.packName} />
            {view.settings.manual && !deployment ? null : <BattlefieldFact view={view} deployment={deployment} objectives />}
            {view.settings.manual && !view.attackerId ? null : (
              <Fact label="Attacker" value={view.players.find((player) => player.id === view.attackerId)?.name ?? 'Not chosen'} />
            )}
            <Fact label="Battle size" value={battleSizeText(view) ?? 'Not set'} />
            <Fact label="Format" value={formatName(table)} />
            {view.referee ? <Fact label="Referee" value={view.refereeing ? 'You' : view.referee.name} /> : null}
            {twist ? (
              <div className="min-w-0">
                <dt className="text-xs text-dim">Twist</dt>
                <dd>
                  <TwistName twist={twist} />
                  {primaryUnapplied(twist, view.settings.twistPrimaries === true) ? (
                    <p className="text-xs text-discarded">Not applied: score the primary this twist gives you.</p>
                  ) : null}
                </dd>
              </div>
            ) : null}
          </dl>
          <GuideHelp task="battle" step="battle-live-score">
            Playing guide
          </GuideHelp>
        </div>
      )}
      {view.settings.manual && !settingUp ? (
        <p className="text-xs text-dim">
          {setup.byHand && setup.standing.missionPack === 'in' ? HAND_SCORING_FOR_NOW : MANUAL_TRACKING_LIMITS}
        </p>
      ) : null}
    </div>
  )
}
