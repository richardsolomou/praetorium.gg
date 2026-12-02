/**
 * PROTOTYPE, throwaway (richardsolomou/richardsolomou-hedge#9): where a wargear position label sits in the loadout.
 * Labels are hard-coded here for a few units; nothing reads VS Data for them. Three states, flipped from the floating
 * bar or `?labels=off|heading|beside`: today's captions, the label as the box heading in place of the caption, and
 * the label beside the caption. Never merge this file.
 */
import { createContext, useSyncExternalStore } from 'react'
import type { Datasheet } from '../../../../contracts/catalogue'
import { weaponProfileGroupName, weaponProfileGroups } from '../../../datasheet'
import { wargearKey } from '../../../../core/wargearNames'
import { WeaponProfiles } from '../../../components/DatasheetProfiles'

export type Placement = 'off' | 'heading' | 'beside'
const PLACEMENTS: Placement[] = ['off', 'heading', 'beside']
const NAMES: Record<Placement, string> = { off: 'Today', heading: 'Label as heading', beside: 'Label beside caption' }

/** Each unit's boxes by their `data-one-of` key, and each weapon by name, in the order View mode lists positions. */
const LABELS: Record<string, { boxes: Record<string, string>; weapons: Record<string, string[]> }> = {
  'Leman Russ Battle Tank': {
    boxes: {
      'astra-militarum.leman-russ-battle-tank.leman-russ-battle-tank-lascannon': 'Hull weapon',
      'astra-militarum.leman-russ-battle-tank.leman-russ-battle-tank-wargear-3': 'Sponsons',
      'astra-militarum.leman-russ-battle-tank.leman-russ-battle-tank-wargear-2': 'Pintle',
    },
    weapons: {
      'Leman Russ battle cannon': ['Turret'],
      Lascannon: ['Hull weapon'],
      'Heavy flamer': ['Hull weapon', 'Sponsons'],
      'Heavy bolter': ['Hull weapon', 'Sponsons'],
      'Plasma cannon': ['Sponsons'],
      'Multi-melta': ['Sponsons'],
      'Storm bolter': ['Pintle'],
      'Heavy stubber': ['Pintle'],
    },
  },
  Baneblade: {
    boxes: {
      'astra-militarum.baneblade.baneblade-2-twin-heavy-flamer': 'Sponsons',
      'astra-militarum.baneblade.baneblade-wargear': 'Extra sponsons',
    },
    weapons: {
      'Baneblade cannon': ['Turret'],
      'Coaxial autocannon': ['Turret'],
      'Demolisher cannon': ['Hull'],
      'Twin heavy bolter': ['Hull', 'Sponsons', 'Extra sponsons'],
      'Twin heavy flamer': ['Sponsons', 'Extra sponsons'],
      Lascannon: ['Sponsons', 'Extra sponsons'],
      'Heavy stubber': ['Pintle'],
    },
  },
  'Redemptor Dreadnought': {
    boxes: {
      'space-marines.redemptor-dreadnought.redemptor-dreadnought-heavy-onslaught-gatling-cannon': 'Gun arm',
      'space-marines.redemptor-dreadnought.redemptor-dreadnought-heavy-flamer': 'Fist arm',
      'space-marines.redemptor-dreadnought.redemptor-dreadnought-fragstorm-grenade-launchers': 'Hull',
      optional: 'Carapace',
    },
    weapons: {
      'Heavy Onslaught Gatling Cannon': ['Gun arm'],
      'Macro Plasma Incinerator': ['Gun arm'],
      'Heavy Flamer': ['Fist arm'],
      'Onslaught Gatling Cannon': ['Fist arm'],
      'Redemptor Fist': ['Fist arm'],
      'Fragstorm Grenade Launchers': ['Hull'],
      'Storm Bolters': ['Hull'],
      'Icarus Rocket Pod': ['Carapace'],
    },
  },
  'Knight Paladin': {
    boxes: {
      'imperial-knights.knight-paladin.knight-paladin-reaper-chainsword': 'Melee arm',
      'imperial-knights.knight-paladin.knight-paladin-meltagun': 'Hull',
      'imperial-knights.knight-paladin.knight-paladin-wargear': 'Carapace',
    },
    weapons: {
      'Rapid-fire battle cannon': ['Gun arm'],
      'Questoris heavy stubber': ['Gun arm', 'Hull'],
      Meltagun: ['Hull'],
      'Reaper chainsword': ['Melee arm'],
      'Thunderstrike gauntlet': ['Melee arm'],
      'Twin Icarus autocannon': ['Carapace'],
      'Ironstorm missile pod': ['Carapace'],
      'Stormspear rocket pod': ['Carapace'],
    },
  },
  'Cadian Shock Troops': {
    boxes: {
      'astra-militarum.cadian-shock-troops.shock-trooper-lasgun': 'Special weapons',
      'weapon:Laspistol': "Sergeant's pistol",
      'astra-militarum.cadian-shock-troops.shock-trooper-sergeant-laspistol-and-chainsword': "Sergeant's weapons",
    },
    weapons: {
      Flamer: ['Special weapons'],
      'Grenade launcher': ['Special weapons'],
      Meltagun: ['Special weapons'],
      'Plasma gun': ['Special weapons'],
      'Sniper rifle': ['Special weapons'],
      Laspistol: ["Sergeant's pistol"],
      'Bolt pistol': ["Sergeant's pistol"],
      'Plasma pistol': ["Sergeant's pistol"],
      Chainsword: ["Sergeant's weapons"],
      "Sergeant's autogun": ["Sergeant's weapons"],
    },
  },
  'Sternguard Veteran Squad': {
    boxes: {
      'space-marines.sternguard-veteran-squad.sternguard-veteran-artificer-firearm': 'Heavy weapon',
      'space-marines.sternguard-veteran-squad.sternguard-veteran-sergeant-chainsword': "Sergeant's melee weapon",
    },
    weapons: {
      'Heavy Bolter': ['Heavy weapon'],
      Pyrecannon: ['Heavy weapon'],
      Chainsword: ["Sergeant's melee weapon"],
      'Power Fist': ["Sergeant's melee weapon"],
      'Power Weapon': ["Sergeant's melee weapon"],
    },
  },
}

export const boxPosition = (unit: string | undefined, key: string) => (unit ? LABELS[unit]?.boxes[key] : undefined)

/** Every position a weapon can sit in on this unit; several where the same weapon is offered in more than one. */
export const weaponPositions = (unit: string | undefined, name: string) => {
  const weapons = unit ? LABELS[unit]?.weapons : undefined
  if (!weapons) return undefined
  const found = Object.entries(weapons).find(([candidate]) => wargearKey(candidate) === wargearKey(name))
  return found?.[1]
}

/** View mode's beside placement: the positions said before a weapon's name. */
export const WeaponPosition = createContext<((name: string) => string | undefined) | null>(null)

const listeners = new Set<() => void>()
const read = (): Placement => {
  if (typeof window === 'undefined') return 'off'
  const asked = window.localStorage.getItem('prototype-labels') ?? new URLSearchParams(window.location.search).get('labels')
  return PLACEMENTS.includes(asked as Placement) ? (asked as Placement) : 'off'
}
const choose = (next: Placement) => {
  // Kept on the device, not in the address: rewriting the address closes a phone's unit sheet.
  window.localStorage.setItem('prototype-labels', next)
  for (const listener of listeners) listener()
}

// The screenshot script switches here, since a press on the bar outside a phone's unit sheet closes it.
if (typeof window !== 'undefined') Object.assign(window, { prototypePlacement: choose })

export const usePlacement = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read,
    () => 'off' as Placement,
  )

/** View mode's heading placement: a type's weapons under a heading per position, the unplaced ones first. */
export function PositionedWeapons({
  unit,
  title,
  weapons,
  rules,
}: {
  unit: string
  title: string
  weapons: Datasheet['profiles']
  rules: Datasheet['keywordRules']
}) {
  const groups = new Map<string, Datasheet['profiles']>()
  for (const profiles of weaponProfileGroups(weapons)) {
    const heading = weaponPositions(unit, weaponProfileGroupName(profiles))?.join(' or ') ?? ''
    groups.set(heading, [...(groups.get(heading) ?? []), ...profiles])
  }
  // Unplaced weapons come first: listed after a heading, they would read as under it.
  const ordered = [...groups].toSorted(([one], [other]) => (one ? 1 : 0) - (other ? 1 : 0))
  return (
    <section>
      <p className="eyebrow text-faint">{title}</p>
      <div className="mt-2 space-y-3">
        {ordered.map(([heading, profiles]) => (
          <div key={heading}>
            {heading ? <p className="eyebrow mb-1.5 text-bone">{heading}</p> : null}
            <div className="border-t border-edge">
              <WeaponProfiles weapons={profiles} rules={rules} />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/** The floating bar that flips between the three states; development builds only. */
export function PlacementSwitcher() {
  const placement = usePlacement()
  if (import.meta.env.PROD) return null
  const step = (by: number) => choose(PLACEMENTS[(PLACEMENTS.indexOf(placement) + by + PLACEMENTS.length) % PLACEMENTS.length]!)
  return (
    <div className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#f0e030] px-3 py-1.5 text-sm font-semibold text-black shadow-lg">
      <button type="button" aria-label="Previous placement" onClick={() => step(-1)}>
        ←
      </button>
      <span data-placement={placement}>Prototype: {NAMES[placement]}</span>
      <button type="button" aria-label="Next placement" onClick={() => step(1)}>
        →
      </button>
    </div>
  )
}
