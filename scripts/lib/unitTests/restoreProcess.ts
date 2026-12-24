import { afterAll, vi } from 'vitest'

/** Globals that packages set once as they load. A package loads once per worker, so removing one would break the next file. */
const setByPackage = /^(?:__|self$|nanostoresGlobal$)/

const environment = process.env
const variables = { ...environment }
const globals = new Set(Reflect.ownKeys(globalThis))
const browser =
  typeof document === 'undefined' ? [] : [document, navigator].map((target) => ({ target, own: new Set(Reflect.ownKeys(target)) }))
const address = typeof location === 'undefined' ? undefined : location.href

/** Puts back what a test file changed for its whole process, since the next file runs in the same one. */
afterAll(async () => {
  vi.useRealTimers()
  // A lazy import still loading would finish inside the next file, with this file's modules or past that file's mocks.
  await vi.dynamicImportSettled()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()

  // `vi.stubEnv` keeps the first object, so it stops working once a file, or a config it imports, assigns another.
  process.env = environment
  for (const name of Object.keys(environment)) if (!(name in variables)) delete environment[name]
  Object.assign(environment, variables)

  for (const key of Reflect.ownKeys(globalThis))
    if (typeof key === 'string' && !globals.has(key) && !setByPackage.test(key)) Reflect.deleteProperty(globalThis, key)

  // `globalSingleton` keeps its values here, out of reach of a module reset.
  Reflect.deleteProperty(globalThis, Symbol.for('praetorium.singletons'))

  if (!address) return
  for (const { target, own } of browser) for (const key of Reflect.ownKeys(target)) if (!own.has(key)) Reflect.deleteProperty(target, key)
  document.head.replaceChildren()
  document.body.replaceChildren()
  for (const element of [document.documentElement, document.body])
    for (const name of element.getAttributeNames()) element.removeAttribute(name)
  for (const cookie of document.cookie.split('; ')) document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '', address)
})
