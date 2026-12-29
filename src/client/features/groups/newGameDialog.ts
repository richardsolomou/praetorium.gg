import { lazy } from 'react'

/** Many screens show a button for it on every visit, and few visits press one, so it loads with the press. */
export const loadNewGameDialog = () => import('./NewGame').then((module) => ({ default: module.NewGameDialog }))
export const NewGameDialog = lazy(loadNewGameDialog)
