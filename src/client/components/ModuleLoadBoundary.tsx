import { posthog } from 'posthog-js'
import { Component, type ReactNode } from 'react'
import { isModuleLoadFailure } from '../networkErrors'

type Props = {
  children: ReactNode
  /** What shows in place of `children`; `retry` renders them again. */
  renderFallback: (retry: () => void) => ReactNode
  /** Runs when the code fails, so the rest of the page can stop offering what the fallback hides. */
  onFailure?: () => void
}

type State = { failure: { error: unknown } | null }

/**
 * Keeps a part of the page whose code fails to download, as it does when the connection drops, from taking the whole
 * app down: `renderFallback` replaces just that part. Any other error goes on to the boundary above. React keeps a failed
 * `lazy` import's rejection for good, so a retry needs new `lazy` components before it renders `children` again.
 */
export class ModuleLoadBoundary extends Component<Props, State> {
  state: State = { failure: null }

  static getDerivedStateFromError(error: unknown): State {
    return { failure: { error } }
  }

  componentDidCatch(error: unknown) {
    if (!isModuleLoadFailure(error)) return
    posthog.captureException(error, { operation: 'lazy_part', failure_kind: 'module_load', $exception_fingerprint: 'lazy-part-load' })
    this.props.onFailure?.()
  }

  render() {
    const { failure } = this.state
    if (!failure) return this.props.children
    if (!isModuleLoadFailure(failure.error)) throw failure.error
    return this.props.renderFallback(() => this.setState({ failure: null }))
  }
}
