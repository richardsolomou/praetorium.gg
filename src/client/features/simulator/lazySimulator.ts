import type { ComponentType } from 'react'
import { lazyDialog } from '../../components/lazyDialog'

export const lazySimulator = <Props extends { onClose: () => void }>(
  load: () => Promise<ComponentType<Props>>,
  title: (props: Props) => string = () => 'Combat simulator',
) => lazyDialog(load, { title, loading: 'Loading the simulator…', failed: 'The simulator could not load. Check your connection.' })
