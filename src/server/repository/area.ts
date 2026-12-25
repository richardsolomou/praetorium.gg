import type { AccountRepository } from '../accountRepository'
import type { ProductOperator } from '../productOperator'

export class RepositoryArea {
  constructor(
    protected readonly accounts: AccountRepository,
    protected readonly product: ProductOperator,
  ) {}
}

/** A mixin's base must construct from any arguments; `ProductRepository` keeps the area's own constructor. */
export type RepositoryBase = new (...args: any[]) => RepositoryArea

export function forwarding<K extends keyof ProductOperator>(names: readonly K[]) {
  return <B extends RepositoryBase>(Base: B) => {
    const Forwarding = class extends Base {}
    for (const name of names)
      Object.defineProperty(Forwarding.prototype, name, {
        value(this: { product: ProductOperator }, ...args: unknown[]): unknown {
          return Reflect.apply(this.product[name], this.product, args)
        },
        writable: true,
        configurable: true,
      })
    return Forwarding as B & (new (...args: any[]) => Pick<ProductOperator, K>)
  }
}

export function profileOf<T>(profiles: ReadonlyMap<string, T>, id: string, role: string): T {
  const profile = profiles.get(id)
  if (!profile) throw new Error(`${role} ${id} is missing from auth database`)
  return profile
}
