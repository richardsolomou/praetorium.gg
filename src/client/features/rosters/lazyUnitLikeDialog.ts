import { lazyDialog } from '../../components/lazyDialog'

export const { preload: preloadUnitLikeDialog, LazyDialog: UnitLikeDialog } = lazyDialog(
  () => import('./UnitLikeDialog').then((module) => module.UnitLikeDialog),
  {
    title: () => 'Loadout',
    loading: 'Loading the loadout…',
    failed: 'The loadout could not load. Check your connection.',
    shown: ({ open }) => open,
  },
)
