import { useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CombatSimulator } from './CombatSimulator'

/** How long the matchup stands still before the router follows its address. */
const ROUTER_AFTER_MS = 300

const atSimulator = () => window.location.pathname === '/simulator'

/** The simulator at its address: `s` is a shared setup, and `from` is kept for telemetry, then dropped from the address. */
export function SimulatorRoute({ s, from }: { s?: string; from?: 'datasheet' }) {
  const [reference] = useState(from)
  const [initial] = useState(s)
  const navigate = useNavigate({ from: '/simulator' })
  const router = useRouter()
  // Read when sharing rather than passed down, so writing each change into the address never redraws the simulator.
  const shared = useRef(s)
  const address = useRef(s)
  useEffect(() => {
    if (from) void navigate({ search: ({ from: _from, ...rest }) => rest, replace: true, resetScroll: false })
  }, [from, navigate])
  const following = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(following.current), [])
  const share = useCallback(
    (next: string | undefined) => {
      shared.current = next
      window.clearTimeout(following.current)
      // A link tapped just before has moved the address on, while this page waits for the next to load.
      if (!atSimulator()) return
      const search = next ? { s: next } : {}
      // The router redraws what reads it, so it follows once a run of presses ends. Its history patches `replaceState` on the instance, and the prototype's keeps the address right meanwhile without telling it.
      History.prototype.replaceState.call(window.history, window.history.state, '', router.buildLocation({ to: '/simulator', search }).href)
      following.current = window.setTimeout(() => {
        if (atSimulator() && next !== address.current) void navigate({ search, replace: true, resetScroll: false })
      }, ROUTER_AFTER_MS)
    },
    [navigate, router],
  )
  // An address the simulator did not write gives way to the simulation on screen.
  useEffect(() => {
    address.current = s
    if (s !== shared.current) share(shared.current)
  }, [s, share])
  return <CombatSimulator shared={initial} onShare={share} reference={reference} />
}
