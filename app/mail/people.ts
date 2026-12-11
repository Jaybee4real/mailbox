import { senderName } from './mail-format'
import { parseAddress } from './recipients'

export type NameDisplay = { everywhere: boolean; folders?: Partial<Record<string, boolean>> }

export const namesShownIn = (setting: NameDisplay | undefined, folder: string): boolean =>
  setting?.folders?.[folder] ?? setting?.everywhere ?? false

export function personParts(raw: string, names: ReadonlyMap<string, string>, preferNames: boolean): { name: string | null; address: string } {
  const address = parseAddress(raw)
  const name = preferNames ? senderName(raw) || names.get(address.toLowerCase()) || null : null
  return { name: name && name.toLowerCase() !== address.toLowerCase() ? name : null, address }
}

export function personLabel(raw: string, names: ReadonlyMap<string, string>, preferNames: boolean): string {
  const { name, address } = personParts(raw, names, preferNames)
  return name ?? address
}

export function personShort(raw: string, names: ReadonlyMap<string, string>, preferNames: boolean): string {
  const address = parseAddress(raw)
  if (preferNames) {
    const name = senderName(raw) || names.get(address.toLowerCase())
    if (name) return name.split(/\s+/)[0]
  }
  return address.split('@')[0] || raw
}


export function peopleTitle(people: string[], names: ReadonlyMap<string, string>, preferNames: boolean): string {
  return people
    .map(raw => {
      const { name, address } = personParts(raw, names, preferNames)
      return name ? `${name} (${address})` : address
    })
    .join(', ')
}
