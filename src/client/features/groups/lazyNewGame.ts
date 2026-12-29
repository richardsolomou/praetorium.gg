import { lazyDialog } from '../../components/lazyDialog'

/** Many screens show a button for it on every visit, and few visits press one. */
export const {
  warm: warmNewGameDialog,
  preload: preloadNewGameDialog,
  LazyDialog: NewGameDialog,
} = lazyDialog(() => import('./NewGame').then((module) => module.NewGameDialog), {
  title: () => 'New battle',
  loading: 'Loading New battle…',
  failed: 'New battle could not load. Check your connection.',
  shown: ({ kind }) => kind !== null,
})
